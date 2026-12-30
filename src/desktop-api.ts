// What the app window asks that Swift can't answer: providers and keys, accounts, spending, history. One process per
// question: { op, args } as JSON on stdin, one JSON object on stdout. A key comes in on stdin only and never goes out.
// Loaded with SKY_KEYCHAIN=off so that reading the settings never makes macOS ask for a key; the two operations that
// need one turn it back on.
import "./core/config.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { claudeConnected, claudeConnectedHere, claudeProfiles, connectChatGPT, connectClaude, detect } from "./mac/connect.ts";
import { earInstalled, forgetPrint, learnt } from "./voice/ear.ts";
import { instanceNames } from "./commands/names.ts";
import { forgetPhrase, phrases, savePhrase } from "./commands/phrases.ts";
import { forget as forgetRecipe, recipes } from "./commands/recettes.ts";
import { deleteWorkspace, readWorkspaces } from "./mac/workspaces.ts";
import { readMemory, writeMemory } from "./brain/prompt.ts";
import { AUDIT_LOG } from "./core/paths.ts";
import { eligible, looksNonChat, recommend } from "./brain/providers/capabilities.ts";
import { getProvider } from "./brain/providers/index.ts";
import { deleteKey, keyAccount, plausibleKey, saveKey, SERVICE } from "./brain/providers/keys.ts";
import { ollamaInstalled } from "./brain/providers/ollama.ts";
import { signedIn, signIn, signOut } from "./brain/providers/claude-login.ts";
import { isLocalProvider, PROVIDER_IDS, PROVIDERS } from "./brain/providers/registry.ts";
import { getJson, ProviderError, type ProviderId } from "./brain/providers/types.ts";
import { costOf, recordUsage, spent, startOfDay, startOfMonth } from "./brain/providers/usage.ts";

const LOG = () => process.env.SKY_LOG ?? AUDIT_LOG;
// Without -w, `security` says whether the item exists and macOS asks nothing.
function keyStored(id: ProviderId): boolean {
  if (process.platform !== "darwin" || process.env.SKY_TEST_NO_KEYCHAIN === "1") return false;
  try { execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", keyAccount(id)], { stdio: "ignore", timeout: 3000 }); return true; } catch { return false; }
}
const provider = (v: unknown): ProviderId => { if (!PROVIDER_IDS.includes(v as ProviderId)) throw new Error("unknown provider"); return v as ProviderId; };

async function ollama() {
  const p = getProvider("ollama"), installed = ollamaInstalled(), running = (await p.health()).ok;
  const models = running ? await p.listModels().catch(() => []) : [];
  return {
    installed: !!(installed.app || installed.cli) || running, running,
    models: models.map((m) => ({ id: m.id, bytes: m.sizeBytes, vision: m.capabilities.vision === true, ok: eligible(m).ok })),
    suggested: recommend({ installed: models.map((m) => m.id) }).find((c) => c.ok && c.role === "fast" && c.id !== "qwen3:0.6b")?.id,
  };
}

const ops: Record<string, (args: Record<string, unknown>) => unknown> = {
  async state() {
    const [local, named] = await Promise.all([ollama(), instanceNames().catch(() => ({} as Record<string, string>))]);
    const name = (profile: string) => Object.entries(named).find(([dir]) => path.basename(dir) === profile)?.[1];
    const apps = detect(), day = spent(startOfDay()), month = spent(startOfMonth());
    return {
      providers: PROVIDER_IDS.map((id) => ({ id, label: PROVIDERS[id].label, local: isLocalProvider(id), keyRequired: PROVIDERS[id].keyRequired, keyUrl: PROVIDERS[id].keyUrl, signedIn: id === "anthropic" && signedIn(), key: (id === "anthropic" && signedIn()) || (!!PROVIDERS[id].keyEnv && keyStored(id)), suggested: PROVIDERS[id].suggested })),
      spending: { day: day.usd, month: month.usd, unknown: month.unknown },
      claude: { app: !!apps.claude.app, accounts: claudeProfiles().map((p) => ({ profile: p, name: name(p) ?? (p === "Claude" ? "Claude" : p.replace(/^Claude-/, "Claude ")), connected: claudeConnected(p), here: claudeConnectedHere(p) })) },
      chatgpt: { found: !!(apps.chatgpt.app || apps.chatgpt.codex), connected: apps.chatgpt.connected },
      ollama: local,
      voice: { ear: earInstalled(), print: !!learnt() },
    };
  },
  // What it keeps because the user said so (or, for memory, because it learnt it): all of it can be seen and removed.
  kept() {
    return {
      phrases: phrases(), memory: readMemory(),
      workspaces: Object.entries(readWorkspaces()).map(([name, w]) => ({ name, apps: [...new Set(w.windows.map((x) => x.app))] })),
      recipes: Object.entries(recipes()).map(([name, steps]) => ({ name, steps: steps.length })),
    };
  },
  teach(args) { const wrong = savePhrase(String(args.said ?? ""), String(args.does ?? "").trim()); return wrong ? { ok: false, error: wrong } : {}; },
  forget(args) {
    const name = String(args.name ?? "");
    switch (args.kind) {
      case "phrase": return { ok: forgetPhrase(name) };
      case "workspace": return { ok: deleteWorkspace(name) };
      case "recipe": return { ok: forgetRecipe(name) };
      default: return { ok: false };
    }
  },
  saveMemory(args) { writeMemory(String(args.text ?? "")); return {}; },
  async models(args) {
    const id = provider(args.provider), p = getProvider(id);
    delete process.env.SKY_KEYCHAIN; // listing a cloud account's models needs its key
    return { models: (await p.listModels()).filter((m) => !m.capabilities.embeddingOnly && !looksNonChat(m.id)).map((m) => ({ id: m.id, vision: m.capabilities.vision === true })).slice(0, 300) };
  },
  // Claude without a key: the browser opens, the user approves. Then one free request says whether it really works.
  async signIn() {
    const how = await signIn();
    if (how !== "ok") return { ok: false, error: how };
    return (await getProvider("anthropic").health()).ok ? {} : { ok: false, error: "unreachable" };
  },
  // One word asked of the model, for about a thousandth of a cent: a sign-in or a key can be good and the account empty,
  // and only a real request says so.
  async tryBrain(args) {
    const id = provider(args.provider), model = process.env.SKY_CLOUD_FAST_MODEL || PROVIDERS[id].suggested?.fast;
    if (!model) return { ok: false, error: "model" };
    delete process.env.SKY_KEYCHAIN;
    try {
      const r = await getProvider(id).chat({ model, messages: [{ role: "user", content: "Say ok" }], maxTokens: 64, reasoning: "off", timeoutMs: 20_000 }), c = costOf(id, model, r.usage, false);
      recordUsage({ ts: new Date().toISOString(), provider: id, model, local: false, tier: "probe", calls: 1, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, usd: c.usd, costSource: c.source, ms: r.ms, ok: true });
      return {};
    } catch (err) {
      const kind = err instanceof ProviderError ? err.kind : "network", said = (err as Error).message;
      return { ok: false, error: /crédit|credit/i.test(said) ? "credit" : kind === "auth" ? "auth" : kind === "network" || kind === "timeout" ? "network" : kind === "not_found" || kind === "bad_request" ? "model" : "busy", said };
    }
  },
  // Ollama without the Terminal: its app is opened, and the model that fits this Mac is downloaded.
  openOllama() { execFileSync("open", ["-ga", "Ollama"], { timeout: 10_000 }); return {}; },
  async pullModel() {
    const model = (await ollama()).suggested;
    if (!model) return { ok: false, error: "none" };
    await getJson(`${PROVIDERS.ollama.baseUrl()}/api/pull`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: false }), timeoutMs: 3_500_000 });
    return { model };
  },
  async signOut() { await signOut(); return { ok: !signedIn() }; },
  // Checked against the provider's model list, which is free, then stored. Claude's key is stored by the app itself
  // (stored: false), so that macOS lets the app read it back without asking.
  async setKey(args) {
    const id = provider(args.provider), key = String(args.key ?? "").trim();
    if (!plausibleKey(key)) return { ok: false, error: "format" };
    const { OpenAICompatibleProvider } = await import("./brain/providers/openai-compatible.ts");
    const { AnthropicProvider } = await import("./brain/providers/anthropic.ts");
    const h = await (PROVIDERS[id].kind === "anthropic" ? new AnthropicProvider({ key }) : new OpenAICompatibleProvider(id, { key })).health();
    if (!h.ok) return { ok: false, error: /401|403|auth|key|permission/i.test(h.reason ?? "") ? "refused" : "unreachable" };
    if (id === "anthropic") return { stored: false };
    delete process.env.SKY_KEYCHAIN;
    return (await saveKey(id, key)) ? { stored: true } : { ok: false, error: "keychain" };
  },
  deleteKey(args) { delete process.env.SKY_KEYCHAIN; return { ok: deleteKey(provider(args.provider)) }; },
  // Edits another app's settings file (a copy of the original is kept beside it): only ever on the user's click.
  connect(args) {
    const remove = args.remove === true;
    if (args.target === "chatgpt") { connectChatGPT(remove); return { ok: detect().chatgpt.connected !== remove }; }
    const profile = String(args.profile ?? "Claude");
    const message = connectClaude(remove, profile);
    return claudeConnected(profile) !== remove ? {} : { ok: false, error: message };
  },
  history() {
    const file = LOG();
    if (!existsSync(file)) return { rows: [] };
    const rows = readFileSync(file, "utf8").trimEnd().split("\n").slice(-200).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    return { rows: rows.reverse() };
  },
  clearHistory() { if (existsSync(LOG())) writeFileSync(LOG(), "", { mode: 0o600 }); return {}; },
  forgetVoice() { forgetPrint(); return {}; },
};

export async function answer(request: { op?: string; args?: Record<string, unknown> }): Promise<Record<string, unknown>> {
  try {
    const op = Object.hasOwn(ops, request.op ?? "") ? ops[request.op!] : undefined;
    if (!op) return { ok: false, error: "unknown op" };
    return { ok: true, ...(await op(request.args ?? {}) as object) };
  } catch (err) { return { ok: false, error: (err as Error).message }; }
}

if (import.meta.main) {
  console.log = () => {}; // stdout carries the answer and nothing else
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  let request = {};
  try { request = JSON.parse(input); } catch {}
  process.stdout.write(JSON.stringify(await answer(request)), () => process.exit(0));
}
