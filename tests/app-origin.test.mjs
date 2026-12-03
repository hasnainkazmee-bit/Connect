import test from "node:test";
import assert from "node:assert/strict";

process.env.APP_ORIGIN = "https://colabb.sunhub.com";
process.env.APP_LEGACY_ORIGIN = "https://connect.sunhubapp.com";
const { allowedAppOrigins, requestAppOrigin } = await import(
  "../apps/api/dist/app-origin.js"
);

const request = (host, protocol = "https") => ({
  protocol,
  get: (name) => (name === "host" ? host : undefined),
});

test("canonical and legacy app origins are exact allowlist entries", () => {
  assert.deepEqual([...allowedAppOrigins], [
    "https://colabb.sunhub.com",
    "https://connect.sunhubapp.com",
  ]);
  assert.equal(requestAppOrigin(request("colabb.sunhub.com")), "https://colabb.sunhub.com");
  assert.equal(requestAppOrigin(request("connect.sunhubapp.com")), "https://connect.sunhubapp.com");
});

test("lookalike and malformed hosts cannot select an SSO callback", () => {
  for (const [host, protocol] of [
    ["colabb.sunhub.com.evil.test", "https"],
    ["connect.sunhubapp.com.evil.test", "https"],
    ["colabb.sunhub.com:444", "https"],
    ["user@colabb.sunhub.com", "https"],
    ["", "https"],
  ]) {
    assert.throws(() => requestAppOrigin(request(host, protocol)));
  }
});
