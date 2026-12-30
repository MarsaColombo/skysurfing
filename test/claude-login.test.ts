// Signing in to Claude without a key, with a stand-in for Anthropic's `ant` command: no browser, no account, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(tmpdir(), "skysurfing-login-")), ant = path.join(root, "ant"), calls = path.join(root, "calls");
// Writes the same file as the real one; the first access it gives has already ended.
writeFileSync(ant, `#!/bin/sh
echo "$2 key=\${ANTHROPIC_API_KEY:-none}" >> "${calls}"
mkdir -p "$ANTHROPIC_CONFIG_DIR/credentials"
case "$2" in
  login) [ ! -e "${root}/closed" ] || exit 1; echo '{"access_token":"first","expires_at":1}' > "$ANTHROPIC_CONFIG_DIR/credentials/default.json" ;;
  print-credentials) [ ! -e "${root}/closed" ] || exit 1; echo '{"access_token":"renewed","expires_at":99999999999}' > "$ANTHROPIC_CONFIG_DIR/credentials/default.json"; echo renewed ;;
esac
`); chmodSync(ant, 0o755);
const seen: Record<string, unknown>[] = [];
let says: [number, string] = [200, ""];
const server = createServer((q, r) => { seen.push(q.headers); r.setHeader("content-type", "application/json");
  if (q.url!.includes("/messages")) { r.statusCode = says[0]; r.end(says[1]); } else r.end('{"data":[]}'); });
await new Promise<void>((go) => server.listen(0, "127.0.0.1", go));
Object.assign(process.env, { SKY_ANT: ant, SKY_HOME: path.join(root, "home"), SKY_KEYCHAIN: "off", SKY_TEST_NO_KEYCHAIN: "1", SKY_OLLAMA_URL: "http://127.0.0.1:9",
  SKY_ANTHROPIC_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "sk-ant-of-another-tool" });
const { answer } = await import("../src/desktop-api.ts");
const { AnthropicProvider } = await import("../src/brain/providers/anthropic.ts");
const { loadIntelligence } = await import("../src/brain/intelligence.ts");
const claude = async () => (await answer({ op: "state" }) as any).providers.find((p: any) => p.id === "anthropic");

test("signed in from the browser: no key is sent, the access renews once for everyone, signing out leaves nothing", async () => {
  assert.deepEqual([(await claude()).signedIn, (await claude()).key], [false, false]);
  assert.deepEqual(await answer({ op: "signIn" }), { ok: true });
  assert.deepEqual([(await claude()).signedIn, (await claude()).key], [true, true]);
  assert.deepEqual([seen.at(-1)!.authorization, seen.at(-1)!["x-api-key"]], ["Bearer renewed", undefined]);
  assert.match(readFileSync(calls, "utf8"), /^login key=none\nprint-credentials key=none\n$/, "another tool's key never reaches the sign-in");
  assert.equal((await loadIntelligence()).source, "claude-key");

  // A key being checked is the one that is tried, signed in or not.
  await new AnthropicProvider({ key: "sk-ant-being-checked" }).health();
  assert.deepEqual([seen.at(-1)!.authorization, seen.at(-1)!["x-api-key"]], [undefined, "sk-ant-being-checked"]);

  assert.equal((await answer({ op: "signOut" })).ok, true);
  assert.equal(existsSync(path.join(root, "home/claude")), false);
  assert.equal((await claude()).signedIn, false);
});

test("one real word tells an empty account from a refused, missing or busy one", async () => {
  const body = (message: string) => JSON.stringify({ type: "error", error: { type: "x", message } });
  for (const [status, message, error] of [[400, "Your credit balance is too low to access the Anthropic API.", "credit"], [401, "invalid x-api-key", "auth"], [404, "model: nope", "model"], [429, "slow down", "busy"], [529, "Overloaded", "busy"]] as const) {
    says = [status, body(message)];
    assert.equal((await answer({ op: "tryBrain", args: { provider: "anthropic" } }) as any).error, error, String(status));
  }
  says = [200, [{ type: "message_start", message: { usage: { input_tokens: 9 } } }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")];
  assert.equal((await answer({ op: "tryBrain", args: { provider: "anthropic" } }) as any).ok, true);
  const url = process.env.SKY_ANTHROPIC_URL; process.env.SKY_ANTHROPIC_URL = "http://127.0.0.1:9";
  assert.equal((await answer({ op: "tryBrain", args: { provider: "anthropic" } }) as any).error, "network");
  process.env.SKY_ANTHROPIC_URL = url;
  assert.equal((await answer({ op: "tryBrain", args: { provider: "evil" } })).ok, false);
});

test("a tab closed without approving, a missing tool, an ended sign-in: said, never a crash", async () => {
  writeFileSync(path.join(root, "closed"), "");
  assert.deepEqual(await answer({ op: "signIn" }), { ok: false, error: "unfinished" });
  process.env.SKY_ANT = path.join(root, "nowhere");
  assert.deepEqual(await answer({ op: "signIn" }), { ok: false, error: "missing" });
  process.env.SKY_ANT = ant;
  await import("node:fs").then((fs) => { fs.mkdirSync(path.join(root, "home/claude/credentials"), { recursive: true }); fs.writeFileSync(path.join(root, "home/claude/credentials/default.json"), '{"access_token":"old","expires_at":1}'); });
  const h = await new AnthropicProvider().health();
  assert.equal(h.ok, false); assert.match(h.reason!, /Sign in again/);
  server.close();
});
