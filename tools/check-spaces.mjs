// Run against a fresh isolated database and a real LiveKit server. Never production.
import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { pilotIds } from "../tests/spaces-fixtures.mjs";
const env = {
  ...process.env,
  DATABASE_URL:
    process.env.SPACES_TEST_DATABASE_URL ||
    "postgres://spaces_test:spaces_isolated_test@127.0.0.1:5439/colabb_spaces_test",
  PORT: "4101",
  API_BIND_ADDRESS: "127.0.0.1",
  APP_ORIGIN: "http://localhost:4101",
  APP_LEGACY_ORIGIN: "http://127.0.0.1:4101",
  API_TEST_URL: "http://localhost:4101",
  NODE_ENV: "test",
  CONNECT_WEB_UI: "colabb",
  REQUIRE_EMAIL_VERIFICATION: "false",
  AUTH_TOKEN_SECRET: "spaces-isolated-tests-only-2026",
  SMTP_HOST: "",
  PUSH_WORKER_DISABLED: "true",
  WEB_PUSH_PUBLIC_KEY: "",
  WEB_PUSH_PRIVATE_KEY: "",
  FIREBASE_SERVICE_ACCOUNT_FILE: "",
  UPLOAD_DIR: ".research/spaces-pilot/uploads",
  STORAGE_BACKEND: "local",
  SPACES_ENABLED: "true",
  SPACES_PILOT_COMPANY_IDS: pilotIds.join(","),
  LIVEKIT_INTERNAL_URL:
    process.env.SPACES_TEST_LIVEKIT_URL || "http://127.0.0.1:7890",
  LIVEKIT_API_KEY: "spaces-isolated-tests",
  LIVEKIT_API_SECRET: "isolated-test-secret-never-use-in-production-2026",
  // Exercise a distinct signaling origin as used by the production pilot.
  LIVEKIT_PUBLIC_URL: "http://127.0.0.1:4101/api/spaces-rtc",
  JOBS_SERVICE_URL: "http://127.0.0.1:4208",
  JOBS_BIND: "127.0.0.1:4208",
  JOBS_UPLOAD_DIR: ".research/spaces-pilot/uploads",
};
if (!/^[a-z0-9_]+_test$/.test(new URL(env.DATABASE_URL).pathname.slice(1)))
  throw Error("Spaces checks require an isolated database ending in _test.");
const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env, stdio: "inherit" });
    p.on("error", reject);
    p.on("exit", (code) =>
      code ? reject(Error(cmd + " failed " + code)) : resolve(),
    );
  });
await run(process.execPath, ["apps/api/dist/migrate.js"]);
if (!process.env.SPACES_TEST_JOBS_BINARY)
  await run("cargo", ["build", "--locked", "-p", "connect-jobs"]);
const children = [];
try {
  children.push(
    spawn(
      process.env.SPACES_TEST_JOBS_BINARY || "./target/debug/connect-jobs",
      [],
      { env, stdio: "inherit" },
    ),
  );
  children.push(
    spawn(process.execPath, ["apps/api/dist/server.js"], {
      env,
      stdio: "inherit",
    }),
  );
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(env.API_TEST_URL + "/api/health")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await wait(250);
  }
  if (!ready) throw Error("Test server did not start");
  if (process.argv.includes("--serve")) {
    console.log(
      "Spaces isolated preview: http://localhost:4101/network/spaces",
    );
    await new Promise((resolve) => {
      process.on("SIGTERM", resolve);
      process.on("SIGINT", resolve);
    });
  } else {
    await run(process.execPath, ["--test", "tests/spaces-api.test.mjs"]);
    await run("npx", [
      "playwright",
      "test",
      "tests/browser/colabb-spaces.spec.ts",
    ]);
  }
} finally {
  for (const p of children) p.kill("SIGTERM");
}
