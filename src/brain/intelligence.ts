// Settings → routing → engines. Reads the mode and models from ~/.skysurfing/config.json (or the environment),
// finds a local Ollama model when nothing is configured, and
// owns one engine per provider (the Claude Agent SDK session, or a LoopAgent for everything else).
import { PROVIDERS, PROVIDER_IDS, isLocalProvider, isLocalTarget } from "./providers/registry.ts";
import { route, parseTarget, type Candidate, type Decision, type Fallback, type Mode, type Origin, type RouteEnv, type RouterConfig, type Target, type Tier } from "./providers/router.ts";
import { getProvider } from "./providers/index.ts";
import { hasAccess, hasKey } from "./providers/keys.ts";
import { signedIn } from "./providers/claude-login.ts";
import { keySource } from "../core/config.ts";
export const storedClaudeKey = () => keySource.anthropic === "dotenv" || keySource.anthropic === "keychain";
import { available } from "./providers/health.ts";
import { canSpend, worstCase } from "./providers/usage.ts";
import { eligible } from "./providers/capabilities.ts";
import type { ModelInfo, ProviderId } from "./providers/types.ts";
import { Agent, claudeAnswered, type Context } from "./agent.ts";
import { FAST_MODEL, SMART_MODEL, needsSmart, resources } from "./choice.ts";
import { LoopAgent, type Models } from "./loop-agent.ts";
import type { Native, Reply } from "../mac/native.ts";
import type { Focus } from "../mac/focus.ts";

export type Intelligence = { cfg: RouterConfig; source: "configured" | "claude-key" | "auto-local" | "none"; note?: string };

const MODES = ["native", "local", "economy", "balanced", "performance", "custom"] as const;
const target = (provider: ProviderId, model: string | undefined): Target | undefined => model ? { provider, model, local: isLocalTarget(provider, model) } : undefined;
const list = (v?: string) => (v ?? "").split(",").map((x) => parseTarget(x.trim(), isLocalProvider, PROVIDER_IDS)).filter((x): x is Target => !!x).map((t) => ({ ...t, local: isLocalTarget(t.provider, t.model) }));

// The installed local models SkySurfing can use, best first for each tier: tool calling reported, not embedding-only.
export async function localModels(provider: ProviderId = "ollama"): Promise<ModelInfo[]> {
  const p = getProvider(provider);
  if (!(await p.health()).ok) return [];
  return (await p.listModels().catch(() => [])).filter((m) => eligible(m).ok && m.local);
}
export function pickLocal(models: ModelInfo[]): Partial<Record<Tier, string>> {
  const bySize = [...models].sort((a, b) => (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0));
  const text = bySize.filter((m) => m.capabilities.vision !== true);
  const vision = bySize.find((m) => m.capabilities.vision === true);
  const fast = text[0] ?? bySize[0];
  const smart = text.at(-1) ?? fast;
  return { fast: fast?.id, smart: smart?.id, vision: vision?.id };
}

export async function loadIntelligence(opts: { noAgent?: boolean } = {}): Promise<Intelligence> {
  const e = process.env;
  const localProvider = (e.SKY_LOCAL_PROVIDER as ProviderId) || "ollama";
  const cloudProvider = (e.SKY_CLOUD_PROVIDER as ProviderId) || undefined;
  const cfg: RouterConfig = {
    mode: "native", local: {}, cloud: {}, custom: {},
    fallback: (["never", "ask", "auto"].includes(e.SKY_CLOUD_FALLBACK ?? "") ? e.SKY_CLOUD_FALLBACK : "ask") as Fallback,
    cloudScreenshots: e.SKY_CLOUD_SCREENSHOTS === "1",
  };
  if (opts.noAgent) return { cfg, source: "none" };
  const mode = e.SKY_INTELLIGENCE_MODE as Mode | undefined;

  // No mode chosen yet, but a Claude key was stored for SkySurfing: use it. Pictures of the screen still need a yes.
  if (!mode || !MODES.includes(mode)) {
    if (signedIn() || (hasKey("anthropic") && storedClaudeKey())) {
      cfg.mode = "performance";
      cfg.cloud = { fast: target("anthropic", FAST_MODEL), smart: target("anthropic", SMART_MODEL), vision: target("anthropic", SMART_MODEL) };
      cfg.cloudScreenshots = e.SKY_CLOUD_SCREENSHOTS === "1";
      cfg.fallback = "never";
      return { cfg, source: "claude-key" };
    }
    // Nothing configured and no key: use a local model if Ollama has one that can call tools. Free and private.
    const found = await localModels("ollama").catch(() => []);
    if (found.length) {
      const pick = pickLocal(found);
      cfg.mode = "local";
      cfg.local = { fast: target("ollama", pick.fast), smart: target("ollama", pick.smart), vision: target("ollama", pick.vision) };
      return { cfg, source: "auto-local", note: `Found Ollama with ${found.map((m) => m.id).join(", ")}: using ${pick.fast} locally. Run npm run setup to choose.` };
    }
    return { cfg, source: "none" };
  }

  cfg.mode = mode;
  cfg.local = { fast: target(localProvider, e.SKY_LOCAL_FAST_MODEL), smart: target(localProvider, e.SKY_LOCAL_SMART_MODEL), vision: target(localProvider, e.SKY_LOCAL_VISION_MODEL) };
  if (mode !== "native" && mode !== "custom" && !cfg.local.fast && localProvider === "ollama") {
    const pick = pickLocal(await localModels("ollama").catch(() => []));
    cfg.local = { fast: target("ollama", pick.fast), smart: target("ollama", pick.smart), vision: target("ollama", pick.vision) };
  }
  if (cloudProvider && PROVIDERS[cloudProvider] && mode !== "local") {
    const s = PROVIDERS[cloudProvider].suggested ?? {};
    cfg.cloud = {
      fast: target(cloudProvider, e.SKY_CLOUD_FAST_MODEL || s.fast),
      smart: target(cloudProvider, e.SKY_CLOUD_SMART_MODEL || s.smart),
      vision: target(cloudProvider, e.SKY_CLOUD_VISION_MODEL || s.vision),
    };
  }
  cfg.custom = { fast: list(e.SKY_CUSTOM_FAST), smart: list(e.SKY_CUSTOM_SMART), vision: list(e.SKY_CUSTOM_VISION) };
  return { cfg, source: "configured" };
}

// The model said it couldn't: worth one more try on a stronger tier, if nothing irreversible happened.
export const GAVE_UP = /\b(I|we) (couldn'?t|could not|can'?t find|cannot find|wasn'?t able|was unable|didn'?t find|did not find|can'?t (see|get|tell))\b|\bno (results|matches?) (for|found)\b/i;

// Vision words: things that need the screen as a picture.
export const VISION = /\b(game|games|captcha|robot|puzzle|level \d|look at (the |this |my )?(screen|picture|image|photo)|picture|image|photo|what('s| is) on (my |the )?screen|what do you see)\b/i;
export function tierFor(text: string, o: { canvasOpen?: boolean; desktop?: boolean; delegating?: boolean } = {}): Tier {
  if (VISION.test(text) && !o.desktop) return "vision";
  if ((needsSmart(text) && !o.delegating && !o.desktop) || o.canvasOpen) return "smart";
  return "fast";
}

// Questions about what is on screen, in French or English. Read with the command, the page saves Claude one exchange.
const BROWSER = /chrome|safari|opera|brave|edge|arc|firefox|comet|vivaldi/i;
const ASKS = /(?<!\p{L})(?:qu['’]est-ce|que dit|qu['’]a (?:dit|répondu)|que raconte|de quoi parle|quel(?:le)?s?|combien|qui est|quand|pourquoi|comment|où est|résume[rz]?|lis(?:-moi)?|dis-moi|trouve[rz]?|y a-t-il|est-ce qu|réponse|find|what|which|who|when|where|how|tell me|read|summari[sz]e|look for|is there|are there|price|cost)(?!\p{L})/iu;
const MOVES = /(?<!\p{L})(?:va sur|ouvre[sz]?|cherche[rz]?|écris|écrire|envoie[sz]?|demande[sz]?|onglets?|applis?|applications?|go to|open|search for|tabs?|apps?|applications?)(?!\p{L})/iu;
export const wantsPage = (text: string, app?: string) => !!app && (BROWSER.test(app) || /^claude\b/i.test(app)) && ASKS.test(text) && !MOVES.test(text);
// The page or conversation to send along with a question, or undefined. A Claude app still writing its answer is left
// to read_page, which waits for it.
export async function readAhead(native: Native, text: string, app?: string): Promise<Reply | undefined> {
  if (!wantsPage(text, app)) return undefined;
  if (!/^claude\b/i.test(app!)) return native.call("text", { app, max: 6000 }, 1500);
  const r = await native.call("text", { app, max: 60_000 }, 1500), all = String(r.text ?? "");
  return r.ok && claudeAnswered(all) ? { ...r, text: all.slice(-6000) } : undefined;
}

export type Hooks = { ask: (q: string, options?: string[]) => Promise<string>; onText: (t: string) => void; onActionsDone: () => void };

export class Brains {
  intel: Intelligence;
  engines = new Map<ProviderId, Agent>();
  private native: Native;
  private focus: Focus;
  private hooks: Hooks;
  constructor(intel: Intelligence, native: Native, focus: Focus, hooks: Hooks) {
    this.intel = intel; this.native = native; this.focus = focus; this.hooks = hooks;
  }
  get cfg() { return this.intel.cfg; }
  get enabled() { return this.cfg.mode !== "native"; }

  env(exclude: Target[] = [], origin: Origin = {}): RouteEnv {
    return {
      exclude, origin,
      available: (t) => {
        const def = PROVIDERS[t.provider];
        if (!def) return { ok: false, reason: "unknown provider" };
        if (def.keyRequired && !hasAccess(t.provider)) return { ok: false, reason: "no API key (skysurfing keys set " + t.provider + ")" };
        if (!def.baseUrl()) return { ok: false, reason: "no endpoint configured" };
        return available(t.provider);
      },
      budget: (t) => canSpend({ provider: t.provider, model: t.model, local: t.local, taskSoFar: 0, estimate: worstCase(t.provider, t.model, 3000, 1024, t.local) }),
      memory: (t) => { const r = resources(); return r.memFreePct < 8 ? { ok: false, reason: `only ${r.memFreePct}% memory available` } : { ok: true }; },
    };
  }

  // Vision falls back to text-only tools when no model that may see the screen is available.
  // origin: what the task carries from earlier decisions (started locally, declined a paid model, approved one).
  decide(tier: Tier, exclude: Target[] = [], origin: Origin = {}): Decision & { note?: string } {
    const d = route(tier, this.cfg, this.env(exclude, origin));
    if (tier === "vision" && !d.candidates.length) {
      const s = route("smart", this.cfg, this.env(exclude, origin));
      if (s.candidates.length) return { ...s, note: "no model that may see the screen is available, so only text tools are used" };
    }
    // Today's limit leaves no room for the big model: the small one tries, rather than nothing being done.
    if (tier === "smart" && !d.candidates.length && d.skipped.some((x) => /limit/i.test(x.reason))) {
      const s = route("fast", this.cfg, this.env(exclude, origin));
      if (s.candidates.length) return { ...s, note: "the spending limit is close, so the small model is used" };
    }
    return d;
  }

  private models(provider: ProviderId): Models {
    const c = this.cfg;
    const pick = (tier: Tier) => [c.local[tier], c.cloud[tier], ...(c.custom[tier] ?? [])].find((t) => t?.provider === provider)?.model;
    const fast = pick("fast") ?? pick("smart") ?? pick("vision") ?? "";
    return { fast, smart: pick("smart") ?? fast, vision: pick("vision") };
  }

  engine(t: Target): Agent {
    let a = this.engines.get(t.provider);
    if (!a) {
      if (PROVIDERS[t.provider].kind === "anthropic" && process.env.SKY_CLAUDE_ENGINE === "sdk" && !signedIn()) { // the Agent SDK takes a key only
        a = new Agent(this.native, this.focus);
        a.model = t.model;
        a.cloudScreenshots = this.cfg.cloudScreenshots;
      } else {
        a = new LoopAgent(this.native, this.focus, { provider: getProvider(t.provider), models: this.models(t.provider), cloudScreenshots: this.cfg.cloudScreenshots });
      }
      a.onText = this.hooks.onText;
      a.onActionsDone = this.hooks.onActionsDone;
      a.askUser = this.hooks.ask;
      a.start();
      this.engines.set(t.provider, a);
    }
    return a;
  }

  // Asks the quick model while the user is still talking (see LoopAgent.prepare): nothing runs until the same words
  // come back through runModelTask. Requests for the stronger model are not prepared: thrown away, they cost too much.
  async prepare(text: string, ctx: Context): Promise<boolean> {
    const c = tierFor(text) === "fast" ? this.decide("fast").candidates[0] : undefined;
    if (!c || c.local || c.upgrade || this.busy()) { this.discard(); return false; }
    return this.engine(c).prepare(text, ctx, false, c.model);
  }
  discard() { for (const a of this.all()) a.discard(); }
  // The user is speaking: the connection to the model that will probably answer is opened meanwhile.
  connect() { const c = this.decide("fast").candidates[0]; if (c && !c.local && !c.upgrade) this.engine(c).connect(); }

  all() { return [...this.engines.values()]; }
  busy() { return this.all().find((a) => a.busy); }
  async interruptAll() { await Promise.all(this.all().map((a) => a.interrupt())); }

  // What a fresh command would use, for the start-up banner and warming.
  primary(): Candidate | undefined { return route("fast", this.cfg, this.env()).candidates[0]; }
  describe(): string {
    const c = this.cfg;
    if (c.mode === "native") return "native commands only";
    const t = this.primary();
    const tiers = (["fast", "smart", "vision"] as Tier[]).map((tier) => { const d = route(tier, c, this.env()).candidates[0]; return d ? `${tier} ${d.provider}:${d.model}` : `${tier} none`; });
    return `${c.mode} mode · ${t ? tiers.join(" · ") : "no model available"}`;
  }
}
