// Focused account release checks. Every suite gets a fresh API rate limiter.
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const database = new URL(
  process.env.TEST_DATABASE_URL ||
    "postgres://sunhub:sunhub_local@localhost:5438/sunhub_community_test",
);
if (
  !database.pathname.endsWith("_test") ||
  !["localhost", "127.0.0.1"].includes(database.hostname)
)
  throw new Error("Use an isolated local test database.");
const uploadDir = await mkdtemp(join(tmpdir(), "colabb-team-tests-"));
const env = {
  ...process.env,
  DATABASE_URL: database.href,
  PORT: "4224",
  APP_ORIGIN: "http://localhost:4224",
  API_TEST_URL: "http://localhost:4224",
  UPLOAD_DIR: uploadDir,
  NODE_ENV: "test",
  REQUIRE_EMAIL_VERIFICATION: "true",
  AUTH_TOKEN_SECRET: "colabb-onboarding-isolated-test-secret-2026",
  SMTP_HOST: "",
  SUNHUB_SSO_ISSUER: "",
  CONNECT_WEB_UI: "colabb",
  STORAGE_BACKEND: "local",
  PUSH_WORKER_DISABLED: "true",
};
const run = (args) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, args, { env, stdio: "inherit" });
    p.on("error", reject);
    p.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(args.join(" ") + " failed: " + code)),
    );
  });
let server;
async function stop() {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  await exited;
}
try {
  const suites = process.argv.includes("--browser-only")
    ? []
    : process.argv.includes("--team-only")
      ? ["tests/team-onboarding.test.mjs"]
      : process.argv.includes("--accounts-only")
        ? ["tests/accounts.test.mjs"]
        : [
            "tests/team-onboarding.test.mjs",
            "tests/team-invitations.test.mjs",
            "tests/accounts.test.mjs",
            "tests/team-mail.test.mjs",
          ];
  for (const suite of [
    ...suites,
    ...(process.argv.includes("--browser") ||
    process.argv.includes("--browser-only")
      ? ["browser"]
      : []),
  ]) {
    server = spawn(process.execPath, ["apps/api/dist/server.js"], {
      env,
      stdio: "inherit",
    });
    let ready = false;
    for (let n = 0; n < 60; n++) {
      try {
        if (
          (
            await fetch(env.API_TEST_URL + "/api/health", {
              signal: AbortSignal.timeout(1000),
            })
          ).ok
        ) {
          ready = true;
          break;
        }
      } catch {}
      await wait(200);
    }
    if (!ready) throw new Error("Local test API did not start.");
    await run(
      suite === "browser"
        ? [
            "node_modules/@playwright/test/cli.js",
            "test",
            "tests/browser/colabb-team-onboarding.spec.ts",
          ]
        : ["--test", suite],
    );
    await stop();
  }
} finally {
  await stop();
  await rm(uploadDir, { recursive: true, force: true });
}
