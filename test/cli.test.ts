import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const home = mkdtempSync(path.join(tmpdir(), "skysurfing-cli-"));
process.env.SKY_HOME = home;
process.env.SKY_KEYCHAIN = "off";
process.env.CODEX_HOME = path.join(home, "codex");
const { checkSetting, writeSettings, readSettings } = await import("../src/core/settings.ts");
const { upsertCodex, codexBlock, connectChatGPT, codexConnected } = await import("../src/mac/connect.ts");

test("settings are validated, and keys can never be written to the config file", () => {
  assert.equal(checkSetting("SKY_INTELLIGENCE_MODE", "local"), null);
  assert.match(checkSetting("SKY_INTELLIGENCE_MODE", "turbo")!, /one of/);
  assert.match(checkSetting("OPENAI_API_KEY", "sk-x")!, /skysurfing keys set/);
  assert.match(checkSetting("SKY_CUSTOM_API_KEY", "x")!, /skysurfing keys set/);
  assert.equal(checkSetting("SKY_CUSTOM_SMART", "ollama:qwen3:4b,openai:gpt-6.1-terra"), null);
  assert.match(checkSetting("SKY_CUSTOM_SMART", "nobody:model")!, /provider:model/);
  assert.match(checkSetting("SKY_BUDGET_DAY_USD", "-1")!, /dollar/);
  assert.match(checkSetting("SKY_SOMETHING", "1")!, /unknown setting/);
  const file = path.join(home, "settings.json");
  writeSettings({ SKY_INTELLIGENCE_MODE: "local", GROQ_API_KEY: "gsk_secret" }, file);
  assert.deepEqual(readSettings(file), { SKY_INTELLIGENCE_MODE: "local" });
});

test("connecting ChatGPT keeps the rest of config.toml and can be undone", () => {
  const before = 'model = "gpt-6.1-terra"\n\n[mcp_servers.context7]\ncommand = "npx"\nargs = ["-y", "@upstash/context7-mcp"]\n';
  const added = upsertCodex(before, codexBlock("/opt/homebrew/bin/node", "/Users/me/skysurfing/src/mcp.ts"));
  assert.ok(added.startsWith(before.trimEnd()));
  assert.match(added, /\[mcp_servers\.skysurfing\]\ncommand = "\/opt\/homebrew\/bin\/node"\nargs = \["\/Users\/me\/skysurfing\/src\/mcp\.ts"\]/);
  assert.equal(upsertCodex(added, codexBlock("/n", "/m")).match(/\[mcp_servers\.skysurfing\]/g)!.length, 1, "replaced, not duplicated");
  const withSub = added + '\n[mcp_servers.skysurfing.tools.do]\napproval_mode = "prompt"\n\n[profiles.fast]\nmodel = "x"\n';
  const removed = upsertCodex(withSub, null);
  assert.doesNotMatch(removed, /mcp_servers\.skysurfing/);
  assert.match(removed, /\[profiles\.fast\]\nmodel = "x"/);
  assert.match(removed, /\[mcp_servers\.context7\]/);
  assert.equal(upsertCodex("", codexBlock("/n", "/m path/with \"quote\"")).includes('"/m path/with \\"quote\\""'), true, "paths are escaped");

  mkdirIfNeeded(process.env.CODEX_HOME!);
  writeFileSync(path.join(process.env.CODEX_HOME!, "config.toml"), before);
  connectChatGPT();
  assert.equal(codexConnected(), true);
  assert.ok(existsSync(path.join(process.env.CODEX_HOME!, "config.toml.before-skysurfing")), "backup kept");
  connectChatGPT(true);
  assert.equal(codexConnected(), false);
  assert.equal(readFileSync(path.join(process.env.CODEX_HOME!, "config.toml"), "utf8"), before);
});

test("the skysurfing command runs and refuses bad settings", () => {
  const run = (...a: string[]) => { try { return execFileSync(process.execPath, ["scripts/skysurfing.js", ...a], { encoding: "utf8", env: { ...process.env, SKY_HOME: home } }); } catch (e) { return String((e as { stdout?: string }).stdout ?? e); } };
  assert.match(run("help"), /skysurfing doctor/);
  assert.match(run("config", "set", "SKY_INTELLIGENCE_MODE", "turbo"), /Not saved/);
  assert.match(run("mode", "economy"), /SKY_INTELLIGENCE_MODE = economy/);
  assert.equal(JSON.parse(readFileSync(path.join(home, "config.json"), "utf8")).SKY_INTELLIGENCE_MODE, "economy");
  assert.match(run("keys", "list"), /OpenAI/);
  assert.match(run("models", "openai", "--probe", "gpt-6-luna"), /--allow-paid/, "no paid request without consent");
});

test("run from another folder, skysurfing ignores that folder's .env and writes nothing there", () => {
  const elsewhere = mkdtempSync(path.join(tmpdir(), "skysurfing-elsewhere-"));
  writeFileSync(path.join(elsewhere, ".env"), "SKY_INTELLIGENCE_MODE=performance\n");
  const skysurfing = path.join(import.meta.dirname, "..", "scripts", "skysurfing.js");
  const env: NodeJS.ProcessEnv = { ...process.env, SKY_HOME: mkdtempSync(path.join(tmpdir(), "skysurfing-home-")) };
  delete env.SKY_INTELLIGENCE_MODE;
  const out = execFileSync(process.execPath, [skysurfing, "config"], { encoding: "utf8", cwd: elsewhere, env });
  assert.doesNotMatch(out, /SKY_INTELLIGENCE_MODE\s+performance/, "another project's .env is not SkySurfing's");
  assert.deepEqual(readdirSync(elsewhere), [".env"], "no logs or files left in the folder it ran from");
});

function mkdirIfNeeded(dir: string) { execFileSync("mkdir", ["-p", dir]); }
