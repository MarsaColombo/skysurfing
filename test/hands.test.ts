// The native eyes and hands (screen map, waits, drags, stops, "show me"), in a window of their own: see test/hands.swift.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("eyes and hands: map, waits, drag, stop, pause and show me", { skip: process.platform !== "darwin", timeout: 180_000 }, (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-hands-")), bin = path.join(dir, "hands");
  try {
    const main = path.join(dir, "main.swift"); // top-level code may only live in a file of that name
    copyFileSync("test/hands.swift", main);
    execFileSync("swiftc", ["-swift-version", "5", "-D", "SKY_TEST", main, ...readdirSync("native/engine").map((f) => path.join("native/engine", f)), "-o", bin], { stdio: "pipe" });
    const out = execFileSync(bin, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 90_000 });
    assert.match(out, /eyes and hands checks passed/, out);
    for (const l of out.split("\n")) if (/skipped|seen finished/.test(l)) t.diagnostic(l);
  } catch (err) { throw new Error(String((err as { stdout?: unknown }).stdout ?? "") + String((err as { stderr?: unknown }).stderr ?? err)); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
