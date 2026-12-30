// First launch: the welcome remembers its step, and secrets are recognised by name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("the welcome remembers where it stopped, and key names count as secrets", { skip: process.platform !== "darwin", timeout: 120_000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-first-"));
  try {
    copyFileSync("test/first-run.swift", path.join(dir, "main.swift"));
    execFileSync("swiftc", ["-swift-version", "5", "-D", "APP_SHELL", "native/app/FirstRun.swift", path.join(dir, "main.swift"), "-o", path.join(dir, "check")], { stdio: "pipe" });
    assert.match(execFileSync(path.join(dir, "check"), [path.join(dir, "home")], { encoding: "utf8", stdio: "pipe" }), /checks passed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
