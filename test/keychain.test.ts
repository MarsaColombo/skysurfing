// The Mac's password asked again and again: Claude's key goes through Apple's `security`, and the app keeps one signature.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const mac = { skip: process.platform !== "darwin", timeout: 120_000 };
const real = () => execFileSync("security", ["list-keychains"], { encoding: "utf8" });

test("Claude's key is kept, replaced and forgotten without the app owning it", mac, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-keys-")), before = real();
  const env = { ...process.env, HOME: dir, CFFIXED_USER_HOME: dir }, chain = path.join(dir, "test.keychain-db");
  try {
    mkdirSync(path.join(dir, "Library/Preferences"), { recursive: true });
    for (const args of [["create-keychain", "-p", "x", chain], ["unlock-keychain", "-p", "x", chain], ["list-keychains", "-d", "user", "-s", chain], ["default-keychain", "-d", "user", "-s", chain]]) execFileSync("security", args, { env, stdio: "pipe" });
    copyFileSync("test/keychain.swift", path.join(dir, "main.swift"));
    execFileSync("swiftc", ["-swift-version", "5", "-D", "APP_SHELL", "native/app/Keychain.swift", path.join(dir, "main.swift"), "-o", path.join(dir, "check")], { stdio: "pipe" });
    assert.match(execFileSync(path.join(dir, "check"), { env, encoding: "utf8", stdio: "pipe" }), /checks passed/);
    assert.equal(real(), before, "the real keychains are untouched");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("two versions signed on one Mac are the same app to macOS", mac, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-sign-")), before = real();
  const lines = readFileSync("scripts/install-app.sh", "utf8"), part = lines.slice(lines.indexOf("signing() {"), lines.indexOf("sign() {"));
  const sh = (script: string) => execFileSync("bash", ["-euo", "pipefail", "-c", script], { env: { ...process.env, HOME: dir }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  try {
    const rules = [1, 2].map((n) => {
      sh(`echo 'print("v${n}")' > "$HOME/v${n}.swift"; swiftc "$HOME/v${n}.swift" -o "$HOME/v${n}"`);
      return sh(`${part}\nid="$(own_identity)"; signing codesign --force --timestamp=none --options runtime --identifier dev.skysurfing.app --sign "$id" "$HOME/v${n}" 2>/dev/null; codesign --verify --strict "$HOME/v${n}"; [ "$("$HOME/v${n}")" = v${n} ]; codesign -d -r- "$HOME/v${n}" 2>/dev/null`);
    });
    assert.match(rules[0]!, /certificate leaf = H"/);
    assert.equal(rules[0], rules[1]);
    assert.equal(real(), before, "the real keychains are untouched");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
