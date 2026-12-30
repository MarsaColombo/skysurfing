// What the app window can ask, on temporary folders: no real settings, account or key is read or changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(tmpdir(), "skysurfing-api-"));
Object.assign(process.env, { HOME: path.join(root, "home"), CODEX_HOME: path.join(root, "codex"), SKY_HOME: path.join(root, "own"), SKY_LOG: path.join(root, "audit.jsonl"),
  SKY_KEYCHAIN: "off", SKY_TEST_NO_KEYCHAIN: "1", SKY_OLLAMA_URL: "http://127.0.0.1:9" });
const claude = path.join(root, "home/Library/Application Support/Claude/claude_desktop_config.json");
mkdirSync(path.dirname(claude), { recursive: true }); mkdirSync(path.join(root, "own"));
writeFileSync(claude, '{"mcpServers":{"other":{"command":"x"}}}');
const { answer } = await import("../src/desktop-api.ts");

test("the window's questions: state, history, accounts, refusals", async () => {
  const s = await answer({ op: "state" }) as any;
  assert.equal(s.ok, true, s.error);
  assert.ok(s.providers.every((p: any) => p.key === false));
  assert.deepEqual(s.claude.accounts.map(({ name, ...a }: any) => a), [{ profile: "Claude", connected: false, here: false }]); // the name comes from this Mac's launchers
  assert.equal(s.ollama.running, false);

  assert.equal((await answer({ op: "connect", args: { target: "claude", profile: "Claude" } })).ok, true);
  assert.ok(JSON.parse(readFileSync(claude, "utf8")).mcpServers.other, "other servers kept");
  assert.equal((await answer({ op: "state" }) as any).claude.accounts[0].here, true);
  assert.equal((await answer({ op: "connect", args: { target: "claude", profile: "Claude", remove: true } })).ok, true);
  assert.equal((await answer({ op: "connect", args: { target: "claude", profile: "../x" } })).ok, false);

  writeFileSync(process.env.SKY_LOG!, '{"text":"un"}\nnot json\n{"text":"deux"}\n');
  assert.deepEqual((await answer({ op: "history" }) as any).rows.map((r: any) => r.text), ["deux", "un"]);
  await answer({ op: "clearHistory" });
  assert.equal(readFileSync(process.env.SKY_LOG!, "utf8"), "");

  assert.deepEqual(await answer({ op: "setKey", args: { provider: "openai", key: "bad key" } }), { ok: false, error: "format" });
  for (const op of ["constructor", "toString", "", "nope"]) assert.equal((await answer({ op })).ok, false, op);
  assert.equal((await answer({ op: "deleteKey", args: { provider: "evil" } })).ok, false);
  assert.ok(!existsSync(path.join(root, "own", "config.json")), "nothing written among the settings");
});

test("what it keeps can be seen, added to and removed from the window", async () => {
  const kept = async () => await answer({ op: "kept" }) as any;
  assert.deepEqual(await kept(), { ok: true, phrases: {}, memory: "", workspaces: [], recipes: [] });
  assert.equal((await answer({ op: "teach", args: { said: "Bonne nuit", does: "coupe le son" } })).ok, true);
  assert.equal((await answer({ op: "teach", args: { said: "bonne nuit", does: "bonne nuit" } })).ok, false);
  assert.equal((await answer({ op: "teach", args: { said: "vide", does: " " } })).ok, false);
  await answer({ op: "saveMemory", args: { text: "- Utilise Arc\n" } });
  assert.equal((await answer({ op: "saveMemory", args: { text: "x".repeat(20_000) } })).ok, false);
  const k = await kept(); assert.deepEqual(k.phrases, { "bonne nuit": "coupe le son" }); assert.equal(k.memory, "- Utilise Arc");
  assert.equal((await answer({ op: "forget", args: { kind: "phrase", name: "bonne nuit" } })).ok, true);
  for (const kind of ["phrase", "workspace", "recipe", "constructor"]) assert.equal((await answer({ op: "forget", args: { kind, name: "rien" } })).ok, false, kind);
  await answer({ op: "saveMemory", args: { text: "" } }); assert.equal((await kept()).memory, "");
});
