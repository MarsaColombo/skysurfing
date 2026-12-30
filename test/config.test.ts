import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CONFIG_URL = new URL("../src/core/config.ts", import.meta.url).href;

function loadConfig(cwd: string, home: string, overrides: NodeJS.ProcessEnv) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("SKY_")) delete env[key];
  Object.assign(env, overrides, {
    HOME: home,
    USERPROFILE: home,
    ANTHROPIC_API_KEY: "test-key", // keep the test independent of macOS Keychain
  });
  const script = `const c = await import(${JSON.stringify(CONFIG_URL)}); console.log(JSON.stringify({
    config: c.readConfig(), mode: process.env.SKY_MODE, fromEnv: process.env.FROM_ENV,
    fromDotenv: process.env.FROM_DOTENV
  }));`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    config: Record<string, string>; mode?: string; fromEnv?: string; fromDotenv?: string;
  };
}

test("app mode skips CWD .env and reads its own config without overriding real env", (t) => {
  const temp = mkdtempSync(path.join(tmpdir(), "skysurfing-config-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = path.join(temp, "home");
  const writable = path.join(temp, "writable");
  const cwd = path.join(temp, "cwd");
  mkdirSync(writable);
  mkdirSync(cwd);
  writeFileSync(path.join(writable, "config.json"), JSON.stringify({
    SKY_MODE: "wake", FROM_ENV: "config", FROM_DOTENV: "config",
  }));
  writeFileSync(path.join(cwd, ".env"), "SKY_MODE=always\nFROM_ENV=dotenv\nFROM_DOTENV=dotenv\n");

  const app = loadConfig(cwd, home, {
    SKY_APP: "1", SKY_HOME: writable, FROM_ENV: "environment",
  });
  assert.deepEqual(app.config, { SKY_MODE: "wake", FROM_ENV: "config", FROM_DOTENV: "config" });
  assert.equal(app.mode, "wake");
  assert.equal(app.fromEnv, "environment");
  assert.equal(app.fromDotenv, "config");

  writeFileSync(path.join(writable, "config.json"), JSON.stringify({ SKY_MODE: "ptt", NEW_ONLY: "new" }));
  const primary = loadConfig(cwd, home, { SKY_APP: "1", SKY_HOME: writable });
  assert.deepEqual(primary.config, { SKY_MODE: "ptt", NEW_ONLY: "new" });
  assert.equal(primary.mode, "ptt");
  assert.equal(primary.fromDotenv, undefined);

  // A checkout reads only the .env next to package.json, never one in the folder SkySurfing runs from (another project's
  // .env may hold its own keys): the folder's .env here is ignored, and the config file applies.
  const dev = loadConfig(cwd, home, { SKY_HOME: writable, FROM_ENV: "environment" });
  assert.equal(dev.mode, "ptt");
  assert.equal(dev.fromEnv, "environment");
  assert.equal(dev.fromDotenv, undefined);
});
