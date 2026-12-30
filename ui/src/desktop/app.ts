// Everything the window knows and can do, in one place: Swift's events come in, actions go out.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Mood } from "../surfer"
import { api, listen, send } from "./bridge"
import { isFrench, setLanguage, t } from "./i18n"
import { issues, type Brain, type Fix } from "./issues"
import { DEFAULTS, LOCALES, offerLocales, type Section } from "./schema"
import type { Audit, Backstage, Engine, Kept, Mac, Permissions, Values, ViewName, Welcome } from "./types"

export type SettingsPage = Section | "permissions" | "accounts" | "app"
// Learning the voice: the sentence to read aloud, and what it heard of the last one (src/voice/owner.ts).
export type Reading = { state: "wait" | "read" | "done" | "failed" | "off"; at?: number; total?: number; phrase?: string; heard?: string; again?: boolean; clear?: number }
type Mic = { on: boolean; asked: boolean; name: string; heard: string; error: string }
const text = (v: unknown) => (typeof v === "string" ? v : "")
const HUD: Record<string, Mood> = { listening: "listening", confirm: "listening", command: "thinking", fast: "acting", agent: "acting", speaking: "acting", done: "done", error: "error" }

export function useApp() {
  const [values, setValues] = useState<Values>({})
  const [permissions, setPermissions] = useState<Permissions>()
  const [mac, setMac] = useState<Mac>()
  const [welcome, setWelcome] = useState<Welcome>()
  const [engine, setEngine] = useState<{ state: Engine; error: string }>({ state: "off", error: "" })
  const [backstage, setBackstage] = useState<Backstage>()
  const [rows, setRows] = useState<Audit[]>()
  const [hud, setHud] = useState<{ text: string; state: string }>({ text: "", state: "" })
  const [mic, setMic] = useState<Mic>({ on: false, asked: false, name: "", heard: "", error: "" })
  const [reading, setReading] = useState<Reading>({ state: "off" })
  const [whisper, setWhisper] = useState<{ progress?: number; error?: string }>({})
  const [brain, setBrain] = useState<Brain>()
  const [stale, setStale] = useState(false) // the running engine doesn't know the latest settings
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null)
  const [view, setView] = useState<ViewName>("Home")
  const [page, setPage] = useState<SettingsPage>("voice")
  const [kept, setKept] = useState<Kept>()
  const [ask, setAsk] = useState<string | null>(null) // the order bar: null when closed, else the words it opens with

  const now = useRef({ values, permissions, mac, welcome, engine: engine.state })
  now.current = { values, permissions, mac, welcome, engine: engine.state }
  const timers = useRef({ hud: 0, toast: 0 })
  const before = useRef<Values | null>(null)
  const saved = useRef<((ok: boolean) => void)[]>([])

  const say = useCallback((message: string, bad = false) => {
    window.clearTimeout(timers.current.toast)
    setToast({ text: message, bad })
    timers.current.toast = window.setTimeout(() => setToast(null), bad ? 7000 : 3200)
  }, [])
  const refresh = useCallback(async () => { const a = await api("state"); if (a.ok) setBackstage(a as unknown as Backstage); return a.ok ? a as unknown as Backstage : undefined }, [])
  const loadKept = useCallback(async () => { const a = await api("kept"); if (a.ok) setKept(a as unknown as Kept) }, [])
  const history = useCallback(async () => { const a = await api("history"); setRows((old) => (a.ok ? a.rows as Audit[] : old ?? [])) }, [])

  useEffect(() => {
    const language = () => setLanguage(now.current.values.SKY_LOCALE || now.current.mac?.language || navigator.language)
    const stop = listen((name, d) => {
      switch (name) {
        case "settings": { const v = Object.fromEntries(Object.entries(d).map(([k, x]) => [k, String(x ?? "")])); now.current.values = v; language(); setValues(v); break }
        case "mac": now.current.mac = d as Mac; if ((d as Mac).speech?.length) offerLocales((d as Mac).speech!); language(); setMac(d as Mac); break
        case "heardHere": setMac((m) => m && { ...m, heardHere: d.locales as string[] }); break
        case "permissions": {
          const p = d as Permissions, old = now.current.permissions
          // It started without ears: it can listen only once started again.
          const hears = (x?: Permissions) => x?.microphone === "granted" && x.speech === "granted"
          if (old && !hears(old) && hears(p) && now.current.engine === "ready") setStale(true)
          setPermissions(p); break
        }
        case "welcome": setWelcome(d as Welcome); break
        case "engine": setEngine({ state: d.state as Engine, error: text(d.error) }); if (d.state !== "ready") { setHud({ text: "", state: "" }); setReading({ state: "off" }) } break
        case "orchestrator_ready": setEngine({ state: "ready", error: "" }); setStale(false); break
        case "hud": {
          const state = text(d.state)
          if (!(state in HUD)) break // awake, lang, working…: for the island
          window.clearTimeout(timers.current.hud)
          setHud({ text: text(d.text), state })
          if (state === "done" || state === "error") timers.current.hud = window.setTimeout(() => setHud({ text: "", state: "" }), state === "done" ? 3500 : 6000)
          break
        }
        case "partial": case "final":
          setMic((m) => (m.on || m.asked ? { ...m, heard: text(d.text) || m.heard, error: "" } : m)); break
        case "voiceLearning": setReading(d as Reading); if (d.state === "done") void refresh(); break
        case "ptt_empty": setHud({ text: "", state: "" }); break
        case "audit":
          if (d.path === "model" || d.path === "claude") { if (d.ok) setBrain((b) => (b ? "ok" : b)); else if (/plus de crédit|out of credit/.test(text(d.error))) setBrain("credit") }
          setRows((old) => [d as unknown as Audit, ...(old ?? [])].slice(0, 200)); if (d.costUsd) void refresh(); break
        case "micTest":
          if (d.ok === false) setMic({ on: false, asked: false, name: "", heard: "", error: text(d.error) || "failed" })
          else setMic((m) => ({ ...m, on: d.on === true, name: text(d.mic) || m.name, asked: true, error: "" }))
          break
        case "download_progress": setWhisper({ progress: Number(d.progress) || 0 }); break
        case "download_complete": setWhisper({}); setMac((m) => m && { ...m, whisperModel: true }); say(t("Whisper est installé", "Whisper is installed")); break
        case "settings_saved": before.current = null; saved.current.shift()?.(true); break
        case "startListening": if (d.ok === false) say(t("Il n'écoute pas encore. Vérifie le micro dans Réglages, Autorisations macOS.", "It isn't listening yet. Check the microphone in Settings, macOS permissions."), true); break
        case "no_mic": case "mic_lost": say(t("Aucun micro. Branche-en un, ou choisis-en un autre dans les réglages Son.", "No microphone. Plug one in, or pick another in Sound settings."), true); break
        case "speech_failed": setMic((m) => (m.on || m.asked ? { ...m, error: ["disk", "dictation"].includes(text(d.reason)) ? text(d.reason) : "engine" } : m)); break // the island says it the rest of the time
        case "audio_error": say(t("Le micro ne répond pas. Ferme l'app qui l'utilise, puis réessaie.", "The microphone doesn't answer. Close the app using it, then try again."), true); break
        case "navigate": if (["Home", "Actions", "Memory", "Activity", "Settings", "Help"].includes(text(d.section))) setView(d.section as ViewName); if (d.page) setPage(d.page as SettingsPage); break
        case "visible": dispatchEvent(new CustomEvent("skysurfing-visible", { detail: d.on === true })); break
        case "error":
          if (d.action === "saveSettings") {
            if (before.current) setValues(before.current)
            before.current = null; saved.current.shift()?.(false)
            say(t("Le réglage n'a pas été enregistré. Vérifie qu'il reste de la place sur ton Mac, puis réessaie.", "The setting wasn't saved. Check there is space left on your Mac, then try again."), true)
          } else if (d.action === "downloadWhisper") setWhisper({ error: text(d.error) || "failed" })
          else if (d.action === "runCommand") say(t("Il démarre encore. Réessaie dans un instant.", "It is still starting. Try again in a moment."), true)
          else if (d.action === "openLogs") say(t("Le dossier des journaux ne s'ouvre pas. Il est dans ~/Library/Logs/SkySurfing.", "The logs folder won't open. It is in ~/Library/Logs/SkySurfing."), true)
          break
      }
    })
    void refresh(); void history(); void loadKept()
    return stop
  }, [history, loadKept, refresh, say])

  const get = useCallback((key: string) => values[key] ?? DEFAULTS[key] ?? "", [values])

  const actions = useMemo(() => {
    const save = (patch: Values) => new Promise<boolean>((resolve) => {
      before.current ??= now.current.values
      if (patch.SKY_CLOUD_PROVIDER !== undefined && patch.SKY_CLOUD_PROVIDER !== now.current.values.SKY_CLOUD_PROVIDER) setBrain(undefined) // another account: nothing known yet
      const { ANTHROPIC_API_KEY: _, ...shown } = patch // a key goes through to the Keychain and is never kept here
      const next = { ...now.current.values, ...shown }
      now.current.values = next
      if (patch.SKY_LOCALE) setLanguage(patch.SKY_LOCALE)
      setValues(next)
      saved.current.push(resolve)
      if (now.current.engine === "ready") setStale(true)
      send("saveSettings", { settings: patch })
    })
    const step = (step: string) => { setWelcome((w) => ({ ...w, done: false, step })); send("welcome", { step, done: false }) }
    // During the welcome, the place to fix something is one of its steps.
    const open = (p: SettingsPage) => { if (now.current.welcome && !now.current.welcome.done) step(p === "spending" ? "brain" : ["permissions", "accounts", "brain"].includes(p) ? p : "voice"); else { setPage(p); setView("Settings") } }
    const tryBrain = async () => {
      setBrain("asking")
      const a = await api("tryBrain", { provider: now.current.values.SKY_CLOUD_PROVIDER || "anthropic" })
      setBrain(a.ok ? "ok" : (["credit", "auth", "network", "model"].includes(text(a.error)) ? a.error : "busy") as Brain)
    }
    const openOllama = async () => { await api("openOllama"); for (let i = 0; i < 8; i++) { if ((await refresh())?.ollama.running) return; await new Promise((r) => setTimeout(r, 1000)) } }
    const restart = () => { setStale(false); send(now.current.engine === "ready" ? "restartEngine" : "startEngine") }
    const change = async (op: string, args: Record<string, unknown>) => { const a = await api(op, args); await loadKept(); return a.ok }
    return {
      save, open, restart, step, tryBrain, openOllama, repair: () => send("repairAccessibility"),
      async pullModel() { const a = await api("pullModel"); await refresh(); return a.ok },
       refresh, history, say, setView, setPage, setAsk, loadKept,
      teach: (said: string, does: string) => change("teach", { said, does }),
      async forget(kind: "phrase" | "workspace" | "recipe", name: string) { if (!(await change("forget", { kind, name }))) say(t("Ça n'a pas été supprimé. Réessaie.", "That wasn't removed. Try again."), true) },
      async saveMemory(text: string) { const ok = await change("saveMemory", { text }); say(ok ? t("Mémoire enregistrée", "Memory saved") : t("La mémoire n'a pas été enregistrée. Raccourcis-la, puis réessaie.", "The memory wasn't saved. Shorten it, then try again."), !ok); return ok },
      run: (order: string) => { const clean = order.trim(); if (clean) send("runCommand", { text: clean }) },
      halt: () => send("stopEngine"),
      permission: (kind: string) => send("openPermissions", { kind }),
      link: (url: string) => send("openLink", { url }),
      logs: () => send("openLogs"),
      listenNow: (on: boolean) => send(on ? "startListening" : "stopListening"),
      testMic: (on: boolean) => { if (on) setMic({ on: false, asked: true, name: "", heard: "", error: "" }); send("micTest", { on }) },
      getWhisper: () => { setWhisper({ progress: 0 }); send("downloadWhisper") },
      fix: (f: Fix) => { if (f.do === "permission") send("openPermissions", { kind: f.arg }); else if (f.do === "restart") restart(); else if (f.do === "logs") send("openLogs"); else if (f.do === "link") send("openLink", { url: f.arg }); else if (f.do === "repair") send("repairAccessibility"); else if (f.do === "check") void tryBrain(); else if (f.do === "ollama") void openOllama(); else open(f.arg as SettingsPage) },
      finish: () => {
        send("micTest", { on: false }); setWelcome((w) => ({ step: "", ...w, done: true })); send("welcome", { done: true, step: "" }); setView("Home")
        if (now.current.engine === "off" || now.current.engine === "failed") send("startEngine")
      },
      // Claude without a key, in the browser. null when it works, else what to do.
      async signIn(): Promise<string | null> {
        const a = await api("signIn")
        await refresh()
        if (a.ok) { if (now.current.engine === "ready") setStale(true); void tryBrain(); return null }
        switch (a.error) {
          case "missing": return t("Cette version de l'app n'a pas l'outil de connexion. Utilise une clé.", "This copy of the app doesn't have the sign-in tool. Use a key.")
          case "unreachable": return t("Tu es connecté, mais Claude ne répond pas. Vérifie ta connexion, puis réessaie.", "You are signed in, but Claude doesn't answer. Check your connection, then try again.")
          default: return t("La connexion n'a pas été terminée dans le navigateur. Réessaie.", "The sign-in wasn't finished in the browser. Try again.")
        }
      },
      async signOut() { const a = await api("signOut"); setBrain(undefined); await refresh(); say(a.ok ? t("Déconnecté de Claude", "Signed out of Claude") : t("La déconnexion a échoué. Réessaie.", "Signing out failed. Try again."), !a.ok) },
      // null when the key is checked and in the Keychain, else what to do.
      async setKey(provider: string, key: string): Promise<string | null> {
        const a = await api("setKey", { provider, key })
        const inKeychain = a.ok && (a.stored === true || await save({ ANTHROPIC_API_KEY: key.trim() }))
        if (inKeychain) { if (now.current.engine === "ready") setStale(true); await refresh(); if (provider === (now.current.values.SKY_CLOUD_PROVIDER || "anthropic")) void tryBrain(); return null }
        switch (a.ok ? "keychain" : a.error) {
          case "format": return t("Ce n'est pas une clé complète. Copie-la en entier depuis le site du fournisseur.", "That isn't a complete key. Copy all of it from the provider's site.")
          case "refused": return t("Le fournisseur refuse cette clé. Vérifie qu'elle est active, ou crées-en une autre.", "The provider refuses this key. Check it is active, or create another.")
          case "keychain": return t("Le Trousseau a refusé la clé. Ouvre ta session, puis réessaie.", "The Keychain refused the key. Unlock your session, then try again.")
          default: return t("Le fournisseur ne répond pas. Vérifie ta connexion, puis réessaie.", "The provider doesn't answer. Check your connection, then try again.")
        }
      },
      async removeKey(provider: string) {
        const ok = provider === "anthropic" ? await save({ ANTHROPIC_API_KEY: "" }) : (await api("deleteKey", { provider })).ok
        await refresh()
        say(ok ? t("Clé supprimée du Trousseau", "Key removed from the Keychain") : t("La clé n'a pas été supprimée. Fais-le dans l'app Trousseaux d'accès.", "The key wasn't removed. Do it in the Keychain Access app."), !ok)
      },
      async connect(target: "claude" | "chatgpt", profile: string | undefined, remove: boolean) {
        const a = await api("connect", { target, profile, remove })
        await refresh()
        return a.ok
      },
      async clearHistory() { const a = await api("clearHistory"); if (a.ok) setRows([]); say(a.ok ? t("Historique effacé", "History cleared") : t("L'historique n'a pas été effacé. Réessaie.", "The history wasn't cleared. Try again."), !a.ok) },
      async forgetVoice() { const a = await api("forgetVoice"); await refresh(); if (a.ok) say(t("Voix oubliée", "Voice forgotten")) },
    }
  }, [history, loadKept, refresh, say])

  const list = useMemo(() => issues({ engine: engine.state, engineError: engine.error, permissions, get, values, backstage, brain }), [engine, permissions, get, values, backstage, brain, isFrench()])
  const mood: Mood = mic.on ? "listening" : HUD[hud.state] ?? (engine.state === "failed" ? "error" : engine.state === "starting" ? "thinking" : "idle")
  // A setting is used as soon as it is chosen: the engine starts again by itself, between two orders and once saved.
  useEffect(() => {
    if (!stale || engine.state !== "ready" || !welcome?.done || mood !== "idle") return
    const id = window.setTimeout(() => { if (!saved.current.length) actions.restart() }, 1500)
    return () => window.clearTimeout(id)
  }, [stale, engine.state, welcome, mood, values, actions])
  return { values, get, permissions, mac, welcome, engine, backstage, rows, hud, mic, reading, whisper, brain, stale, toast, view, page, kept, ask, issues: list, mood, ...actions }
}
export type App = ReturnType<typeof useApp>

// The language to offer someone who hasn't chosen: the Mac's own.
export const macLocale = (mac?: Mac) => { const l = mac?.language ?? ""; return (LOCALES.find(([v]) => v === l) ?? LOCALES.find(([v]) => v.slice(0, 2) === l.slice(0, 2)))?.[0] ?? "en-US" }
