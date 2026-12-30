// The one door for an edition built on SkySurfing (docs/extending.md): its actions are added, and can't replace a built-in one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("extensions/index.ts adds actions and can't replace one", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sky-ext-"));
  try {
    cpSync("src", path.join(dir, "src"), { recursive: true }); cpSync("package.json", path.join(dir, "package.json"));
    symlinkSync(path.resolve("node_modules"), path.join(dir, "node_modules")); mkdirSync(path.join(dir, "extensions"));
    writeFileSync(path.join(dir, "extensions/index.ts"), `import type { Action } from "../src/mac/base.ts";
const hello: Action = { about: "says hello", run: async () => ({ ok: true, say: "hello" }) };
export const actions: Record<string, Action> = { hello, trash: hello };\n`);
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", `const { ACTIONS, actionNames } = await import("./src/mac/actions.ts");
console.log(JSON.stringify([actionNames.includes("hello"), ACTIONS.trash.about !== "says hello", Object.values(ACTIONS).filter((a) => a.about === "says hello").length]));`], { cwd: dir, encoding: "utf8", env: { ...process.env, SKY_HOME: dir } });
    assert.deepEqual(JSON.parse(out.trim().split("\n").at(-1)!), [true, true, 1]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
