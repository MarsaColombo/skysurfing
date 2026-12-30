// The page in an ordinary browser: made-up answers, so every screen can be looked at. Nothing runs, nothing is saved.
//   ?view=Settings&page=brain   ?welcome=voice   ?case=empty|trouble|paid   ?brain=credit|auth|network|busy   ?mic=dictation|disk|engine   ?lang=en
import type { Audit, Backstage, Kept } from "./types"

const q = new URLSearchParams(typeof location === "undefined" ? "" : location.search)
export const demoParams = q
const kase = q.get("case") ?? ""
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const rows: Audit[] = kase === "empty" ? [] : [
  ...(kase === "trouble" ? [{ ts: ago(1), input: "voice", text: "clique sur le bouton Envoyer dans la fenêtre du devis de décembre pour l'hôtel du lac et confirme ensuite", path: "model", model: "claude-sonnet-5-6", ok: false, error: "SkySurfing couldn't find a button named “Envoyer” in the front window", costUsd: 0.0042, t: { actionsDoneMs: 6400 }, steps: [{ action: "snapshot", target: "Mail", ms: 41, ok: true }, { action: "press", target: "Envoyer", ms: 1200, ok: false, error: "not found" }] } as Audit] : []),
  { ts: ago(2), input: "voice", text: "ouvre Safari", path: "fast", ok: true, result: "Opened Safari", t: { actionsDoneMs: 84 }, steps: [{ action: "open_app", target: "Safari", ms: 84, ok: true }] },
  { ts: ago(9), input: "voice", text: "résume cette page en trois phrases", path: "model", model: "claude-haiku-5-5", ok: true, result: "La page compare trois forfaits. Le moins cher suffit pour une petite équipe. L'offre se termine vendredi.", costUsd: 0.0011, t: { actionsDoneMs: 1900 }, steps: [{ action: "read_page", target: "Safari", ms: 120, ok: true }] },
  { ts: ago(64), input: "typed", text: "cherche la météo à Cotonou", path: "fast", ok: true, result: "Searched google", t: { actionsDoneMs: 96 }, steps: [{ action: "open_url", target: "google.com", ms: 96, ok: true }] },
  { ts: ago(60 * 26), input: "voice", text: "on mange à quelle heure", path: "ignored", ok: true, t: {}, steps: [] },
]
const paid = kase === "paid" || kase === "trouble"
const settings: Record<string, string> = { SKY_LOCALE: q.get("lang") === "en" ? "en-US" : q.get("lang") ?? "fr-FR", SKY_MODE: "ptt", SKY_INTELLIGENCE_MODE: paid ? "balanced" : q.has("welcome") ? "" : "native", ...(paid ? { SKY_CLOUD_PROVIDER: "anthropic", SKY_BUDGET_TASK_USD: "0.10", SKY_BUDGET_DAY_USD: "1", SKY_BUDGET_MONTH_USD: "10" } : {}) }
const permissions: Record<string, string> = kase === "trouble" ? { accessibility: "unasked", microphone: "denied", speech: "granted", screen: "unasked", apps: "denied", appsLeft: "Notes, Calendrier, Contacts, Musique, Google Chrome", files: "unasked", bluetooth: "unasked" }
  : q.has("welcome") && q.get("welcome") !== "print" ? { accessibility: "granted", microphone: "unasked", speech: "unasked", screen: "unasked", apps: "unasked", files: "unasked", bluetooth: "unasked" } : { accessibility: "granted", microphone: "granted", speech: "granted", screen: "unasked", apps: "granted", files: "granted", bluetooth: "unasked" }
const keys = new Set(kase === "paid" ? ["anthropic"] : [])
const P = (id: string, label: string, local: boolean, keyUrl?: string, suggested?: object) => ({ id, label, local, keyRequired: !local, keyUrl, key: keys.has(id) || (id === "anthropic" && signed), signedIn: id === "anthropic" && signed, suggested })
let signed = false
const accounts = [{ profile: "Claude", name: "Claude", connected: true, here: true }, { profile: "Claude-2", name: "Claude Pro", connected: false, here: false }, { profile: "Claude-Admin", name: "Claude Admin", connected: true, here: false }]
const voice = { ear: true, print: kase === "paid" }
const kept: Kept = kase === "empty" ? { phrases: {}, memory: "", workspaces: [], recipes: [] } : {
  phrases: { "bonne nuit": "coupe le son et éteins l'écran", ...(kase === "trouble" ? { "prépare la grande réunion du lundi matin avec toute l'équipe": "ouvre le calendrier, ouvre Notes, mets le calendrier à gauche et Notes à droite, active ne pas déranger puis baisse le son à vingt pour cent" } : {}) },
  memory: "- Préfère Safari pour le travail (2026-12-02)\n- Les factures vont dans Documents, Factures (2026-12-11)",
  workspaces: [{ name: "projet lancement", apps: ["Safari", "Notes", "Figma"] }], recipes: [{ name: "mode travail", steps: 4 }],
}
let reads = 0
const ollama = { running: !["empty", "trouble", "ollama"].includes(kase), models: !["empty", "ollama"].includes(kase) }
const state = (): Backstage => ({
  providers: [P("anthropic", "Claude", false, "https://platform.claude.com/keys/api-keys", { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" }), P("openai", "OpenAI", false, "https://platform.openai.com/api-keys", { fast: "gpt-6-luna", smart: "gpt-6.1-terra" }), P("gemini", "Google Gemini", false, "https://aistudio.google.com/apikey"), P("deepseek", "DeepSeek", false, "https://platform.deepseek.com/api_keys"), P("openrouter", "OpenRouter", false, "https://openrouter.ai/settings/keys"), P("groq", "Groq", false, "https://console.groq.com/keys"), P("ollama", "Ollama", true), P("lmstudio", "LM Studio", true), P("custom", "Custom", false)],
  spending: kase === "trouble" ? { day: 1.02, month: 4.2, unknown: 1 } : { day: paid ? 0.034 : 0, month: paid ? 1.27 : 0, unknown: 0 },
  claude: { app: true, accounts }, chatgpt: { found: true, connected: false },
  ollama: { installed: kase !== "empty", running: ollama.running, models: !ollama.models ? [] : [{ id: "qwen3:1.7b", bytes: 1.4e9, vision: false, ok: true }], suggested: "qwen3:4b" },
  voice,
})

export function demo(action: string, p: Record<string, unknown>, emit: (name: string, data: unknown) => void) {
  const later = (ms: number, name: string, data: unknown) => window.setTimeout(() => emit(name, data), ms)
  const run = (text: string) => {
    emit("hud", { text, state: "command" }); later(700, "hud", { text, state: "fast" })
    later(1800, "hud", { text: "Fait", state: "done" })
    later(1800, "audit", { ts: new Date().toISOString(), input: "typed", text, path: "fast", ok: true, result: "Done", t: { actionsDoneMs: 90 }, steps: [{ action: "open_app", target: text, ms: 90, ok: true }] })
  }
  switch (action) {
    case "hello":
      later(0, "mac", { whisperEngine: true, whisperModel: false, version: "0.3.0", language: "fr-FR", speech: "ar-SA ca-ES de-DE en-GB en-US es-419 es-ES fr-CA fr-FR hi-IN hi-Latn it-IT ja-JP ko-KR pt-BR ru-RU tr-TR vi-VN yue-CN zh-CN".split(" ") }); later(50, "heardHere", { locales: ["en-US", "fr-FR", "ko-KR"] }); later(0, "settings", settings); later(0, "permissions", permissions)
      later(0, "welcome", { done: !q.has("welcome"), step: q.get("welcome") ?? "" })
      if (kase === "trouble") later(0, "engine", { state: "failed", error: "Orchestrator stopped (status 1)." }); else if (!q.has("welcome")) later(0, "engine", { state: "ready" })
      if (q.has("view")) later(0, "navigate", { section: q.get("view"), page: q.get("page") })
      if (q.has("hud")) later(300, "hud", { text: q.get("text") ?? "ouvre Safari et cherche un vol", state: q.get("hud") })
      return
    case "saveSettings": Object.assign(settings, p.settings); if ((p.settings as Record<string, string>).ANTHROPIC_API_KEY !== undefined) { if (settings.ANTHROPIC_API_KEY) keys.add("anthropic"); else keys.delete("anthropic"); delete settings.ANTHROPIC_API_KEY } later(80, "settings", { ...settings }); later(80, "settings_saved", {}); return
    case "openPermissions": if ((p.kind as string) in permissions) { permissions[p.kind as string] = "granted"; later(700, "permissions", { ...permissions }) } return
    case "repairAccessibility": permissions.accessibility = "unasked"; later(100, "permissions", { ...permissions }); return
    case "startEngine": case "restartEngine": emit("engine", { state: "starting" }); later(900, "engine", { state: "ready" }); return
    case "stopEngine": emit("engine", { state: "off" }); return
    case "runCommand": {
      if (p.text === "stop") { reads++; emit("voiceLearning", { state: "off" }); return }
      if (p.text !== "apprends ma voix") { run(String(p.text)); return }
      const L = ["Ouvre mes messages et lis-moi le dernier.", "Baisse un peu le son, puis remets la musique.", "Cherche un restaurant ouvert ce soir, pas trop loin d'ici."], mine = ++reads
      const say = (ms: number, d: object) => window.setTimeout(() => { if (mine === reads) emit("voiceLearning", d) }, ms)
      emit("voiceLearning", { state: "wait" }); say(900, { state: "read", at: 0, total: 3, phrase: L[0] }); say(4000, { state: "read", at: 1, total: 3, phrase: L[1], heard: L[0] })
      say(7000, { state: "read", at: 1, total: 3, phrase: L[1], heard: "laisse un peu de temps", again: true }); say(10000, { state: "read", at: 2, total: 3, phrase: L[2], heard: L[1] })
      window.setTimeout(() => { if (mine === reads) { voice.print = true; emit("voiceLearning", { state: "done", total: 3, clear: 3 }) } }, 13000); return
    }
    case "startListening": emit("hud", { text: "", state: "listening" }); return
    case "stopListening": run("ouvre Notes"); return
    case "micTest": {
      if (!p.on) { window.clearInterval(meter); emit("micTest", { on: false }); return }
      emit("micTest", { on: true, mic: "Micro du MacBook" })
      if (q.has("mic")) return later(600, "speech_failed", { reason: q.get("mic") })
      meter = window.setInterval(() => emit("micLevel", { level: 0.05 + Math.random() * 0.3 }), 80)
      later(900, "partial", { text: "bonjour" }); later(1500, "partial", { text: "bonjour SkySurfing" }); return
    }
    case "downloadWhisper": for (const n of [5, 40, 80]) later(n * 25, "download_progress", { progress: n }); later(2600, "download_complete", {}); return
    case "api": {
      const args = p.args as Record<string, unknown>, done = (data: object) => later(250, "api", { id: p.id, ok: true, ...data })
      if (p.op === "state") return void done(state())
      if (p.op === "history") return void done({ rows })
      if (p.op === "kept") return void done(structuredClone(kept))
      if (p.op === "teach") { kept.phrases[String(args.said).toLowerCase()] = String(args.does); return void done({}) }
      if (p.op === "saveMemory") { kept.memory = String(args.text).trim(); return void done({}) }
      if (p.op === "forget") {
        if (args.kind === "phrase") delete kept.phrases[String(args.name)]
        else { const list = (args.kind === "workspace" ? kept.workspaces : kept.recipes) as { name: string }[]; list.splice(list.findIndex((x) => x.name === args.name), 1) }
        return void done({})
      }
      if (p.op === "clearHistory") { rows.length = 0; return void done({}) }
      if (p.op === "models") return void done({ models: [{ id: "claude-haiku-5-5", vision: true }, { id: "claude-sonnet-5-6", vision: true }] })
      if (p.op === "setKey") { if (String(args.key).length < 12) return void done({ ok: false, error: "refused" }); keys.add(String(args.provider)); return void done({ stored: args.provider !== "anthropic" }) }
      if (p.op === "signIn") return void window.setTimeout(() => { signed = true; done({}) }, 2500)
      if (p.op === "tryBrain") return void window.setTimeout(() => done(q.get("brain") ? { ok: false, error: q.get("brain") } : {}), 700)
      if (p.op === "openOllama") { ollama.running = true; return void done({}) }
      if (p.op === "pullModel") return void window.setTimeout(() => { ollama.models = true; done({}) }, 1500)
      if (p.op === "signOut") { signed = false; return void done({}) }
      if (p.op === "deleteKey") { keys.delete(String(args.provider)); return void done({}) }
      if (p.op === "connect" && args.target === "claude") { const a = accounts.find((x) => x.profile === args.profile)!; a.connected = a.here = !args.remove }
      return void done({})
    }
  }
}
let meter = 0
