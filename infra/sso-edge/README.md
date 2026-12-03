# Sunhub SSO delivery repair

On 2026-12-03, `accounts.sunhubapp.com` used the shared **Sunhub App** Cloudflare Tunnel (`a8354bac-dbf0-4f85-a403-83dd7e5353ca.cfargotunnel.com`). The SSO application and local proxy answered in under a millisecond, but public requests from the affected connection timed out after TLS handshake. A US/production-host request through Cloudflare answered in about 0.06 seconds. The dedicated Colabb tunnel diagnostic also timed out from the affected connection; Colabb and Market's Cloudflare-proxied direct edge routes responded normally.

The deployed repair routes only `accounts.sunhubapp.com` through the existing Caddy edge to the unchanged local SSO proxy at `127.0.0.1:14101`. It keeps Cloudflare proxying and adds a hostname-specific Full (strict) configuration rule. Cloudflare issued the Origin CA certificate from a CSR whose private key stayed on the server. The certificate and key live in `/opt/sunhub/colabb-edge/letsencrypt/sso-origin/` and are not stored in this repository. The deployment script validates the certificate against Cloudflare's RSA Origin CA root, checks its hostname and expiry, and compares its public key to the server-held private key.

Current DNS: proxied A `accounts` -> `40.160.24.71`, TTL Auto. Rollback DNS: proxied CNAME `accounts` -> `a8354bac-dbf0-4f85-a403-83dd7e5353ca.cfargotunnel.com`, TTL Auto. Preserve the existing SSO client registration, issuer, database, and containers. No other DNS names were changed.

Cutover performed:

1. Create only the `accounts.sunhubapp.com` Origin CA certificate with the server-held CSR; verify its hostname, key match, chain, validity, and file permissions.
2. Run `deploy-sso-edge.sh` on the approved server as `sunhub`. It verifies hashes of the active Colabb and Market edge configuration, stages a new revision, validates Caddy, reloads atomically, and checks the local SSO, Colabb, and Market routes. It prints the prior revision. DNS remains unchanged.
3. Create and deploy a configuration rule matching exactly `http.host eq "accounts.sunhubapp.com"` and setting SSL to **Full (strict)**. Do not alter the zone-wide Full setting.
4. Edited only the `accounts` DNS record from the proxied CNAME to the proxied A record. From the affected connection, `/` returned 303 in 0.81 seconds, `/login` returned 200 in 0.23 seconds, and `/.well-known/openid-configuration` returned 200 in 0.23 seconds. From the production host, `/login` returned 200 in 0.15 seconds and discovery returned 200 in 0.07 seconds. The Colabb SSO start redirect reached the Sunhub sign-in page in the integrated browser. Colabb and Market health checks returned 200. A full credential sign-in and callback still requires a user-driven test.

Rollback: restore the proxied CNAME and disable the SSO-specific strict rule if it interferes with the tunnel path. If required, restore the previous Caddy revision `revisions/20261125T155351Z-market-managed-1749654` through the atomic `config/active` symlink and reload Caddy. Keep the certificate for review until the route is stable, then review whether to use automatic public-certificate renewal.

Security: the Caddy route allows only loopback and Cloudflare IP ranges, retains the original Host and cookies, and replaces forwarded client-IP/protocol headers. The Cloudflare Origin CA certificate is valid only for proxied traffic; do not turn off proxying while it is active. Cloudflare does not send expiration alerts for Origin CA certificates, so track expiration in operations monitoring.
