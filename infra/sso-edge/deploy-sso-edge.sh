#!/usr/bin/env bash
# Add only accounts.sunhubapp.com to the existing, reviewed Caddy edge.
# This does not create certificates or change DNS, SSO, Colabb, or Market.
set -Eeuo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $(id -u) == 1001 && $(id -g) == 1001 ]] || fail 'Run as sunhub uid/gid 1001.'
[[ $(hostname -s) == SunhubOVHCloud ]] || fail 'Wrong server.'

base=/opt/sunhub/colabb-edge
name=colabb-edge
host=accounts.sunhubapp.com
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cert=$base/letsencrypt/sso-origin/fullchain.pem
key=$base/letsencrypt/sso-origin/privkey.pem
ca=$source_dir/cloudflare-origin-ca-rsa.pem

[[ -r $cert && -s $cert && -r $key && -s $key ]] || fail 'SSO origin certificate or private key missing.'
[[ $(stat -Lc %u:%g "$key") == 1001:1001 && $(stat -Lc %a "$key") == 600 ]] || fail 'SSO key ownership or permissions are unsafe.'
openssl x509 -in "$cert" -noout -checkhost "$host" >/dev/null
openssl x509 -in "$cert" -noout -checkend 604800 >/dev/null
openssl verify -CAfile "$ca" "$cert" >/dev/null
cert_pub=$(openssl x509 -in "$cert" -pubkey -noout | openssl pkey -pubin -outform DER | sha256sum)
key_pub=$(openssl pkey -in "$key" -pubout -outform DER | sha256sum)
[[ ${cert_pub%% *} == "${key_pub%% *}" ]] || fail 'SSO certificate and private key do not match.'
[[ -L $base/config/active ]] || fail 'Active config is not a symlink.'
exec 9>"$base/config/.sso-deploy.lock"
flock -n 9 || fail 'Another SSO edge deployment is running.'
old_link=$(readlink "$base/config/active")
[[ $old_link =~ ^revisions/[a-zA-Z0-9-]+$ ]] || fail 'Unexpected active revision.'
active=$base/config/$old_link
[[ -d $active && ! -L $active ]] || fail 'Active revision missing.'
[[ $(docker inspect "$name" --format '{{.State.Running}}') == true ]] || fail 'Edge container is not running.'
[[ $(docker inspect "$name" --format '{{.HostConfig.NetworkMode}}') == 'host' ]] || fail 'Edge networking changed.'

check_hash() {
  [[ -f $active/$1 && ! -L $active/$1 ]] || fail "Missing/unsafe $1"
  local actual
  actual=$(sha256sum "$active/$1"); actual=${actual%% *}
  [[ $actual == "$2" ]] || fail "Existing $1 changed; review before SSO deployment."
}
check_hash Caddyfile 727ace68d87343fc039c31eba8e791e66260c4e2926030a0fe996c2f89e5b37a
check_hash global.caddy fd97291dc1f07d4ff9352c9a4d222a775e10193e3722d44f8b5f3f48a848d19a
check_hash routing.caddy 085c71764fc664e20d39dfcf272465861a4a7f8007968f6f6d239f2763b13509
check_hash market.caddy 82f1f9b4033b1e1e424214cafaa9ca2117c34daf8eb00d026362f78dc1e2002f
check_hash market-phase 5b4bc29f140e30c01417d810e700ecc54a84a0107566d84215b42e5742ef8d96

curl --fail --silent --show-error --max-time 5 -H "Host: $host" http://127.0.0.1:14101/.well-known/openid-configuration >/dev/null
curl --fail --silent --show-error --max-time 5 --resolve connect.sunhubapp.com:443:127.0.0.1 https://connect.sunhubapp.com/api/health >/dev/null
curl --fail --silent --show-error --max-time 5 --resolve market.sunhubapp.com:443:127.0.0.1 https://market.sunhubapp.com/ >/dev/null

revision=$(date -u +%Y%m%dT%H%M%SZ)-sso-$$
revision_dir=$base/config/revisions/$revision
mkdir -m 700 "$revision_dir"
install -m 600 "$active/Caddyfile" "$active/global.caddy" "$active/routing.caddy" "$active/market.caddy" "$active/market-phase" "$revision_dir/"
install -m 600 "$source_dir/sso.caddy" "$revision_dir/sso.caddy"
printf '\nimport sso.caddy\n' >>"$revision_dir/Caddyfile"
docker exec "$name" caddy validate --config "/etc/caddy/revisions/$revision/Caddyfile" --adapter caddyfile
[[ $(readlink "$base/config/active") == "$old_link" ]] || fail 'Active revision changed during validation.'

activate() {
  ln -s "$1" "$base/config/.sso-active-$$"
  mv -Tf "$base/config/.sso-active-$$" "$base/config/active"
}
rollback() {
  local status=$?
  trap - ERR
  activate "$old_link"
  docker exec "$name" caddy reload --address 127.0.0.1:20243 --config /etc/caddy/active/Caddyfile --adapter caddyfile || true
  printf 'SSO edge validation failed; restored %s. DNS unchanged.\n' "$old_link" >&2
  exit "$status"
}
trap rollback ERR
activate "revisions/$revision"
docker exec "$name" caddy reload --address 127.0.0.1:20243 --config /etc/caddy/active/Caddyfile --adapter caddyfile
curl --fail --silent --show-error --max-time 5 --cacert "$ca" --resolve "$host:443:127.0.0.1" "https://$host/.well-known/openid-configuration" >/dev/null
code=$(curl --silent --show-error --max-time 5 --cacert "$ca" --resolve "$host:443:127.0.0.1" --output /dev/null --write-out '%{http_code}' "https://$host/")
[[ $code == 303 ]]
curl --fail --silent --show-error --max-time 5 --resolve connect.sunhubapp.com:443:127.0.0.1 https://connect.sunhubapp.com/api/health >/dev/null
curl --fail --silent --show-error --max-time 5 --resolve market.sunhubapp.com:443:127.0.0.1 https://market.sunhubapp.com/ >/dev/null
trap - ERR
printf 'SSO edge active: %s\nPrevious revision: %s\nDNS unchanged.\n' "$revision" "$old_link"
