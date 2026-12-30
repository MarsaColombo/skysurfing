import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react"
import type { App } from "./app"
import { api, listen } from "./bridge"
import { Icon, type IconName } from "./icons"
import { t, tx } from "./i18n"
import { brainIssue, type Issue } from "./issues"
import { PTT_KEYS, problem, SETTINGS, type Setting } from "./schema"
import type { PermissionKind } from "./types"

export function Button({ kind = "plain", icon, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "main" | "plain" | "quiet" | "danger"; icon?: IconName }) {
  return <button type="button" {...rest} className={`button ${kind} ${rest.className ?? ""}`}>{icon && <Icon name={icon} size={16} />}{children}</button>
}
export const Key = ({ children }: { children: ReactNode }) => <kbd className="key">{children}</kbd>
export const pttName = (app: App) => { const k = PTT_KEYS[app.get("SKY_PTT_KEYCODE")]; return k ? tx(k) : t("la touche choisie", "the chosen key") }

export const Search = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => <label className="search"><Icon name="search" size={16} /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} /></label>

export function Notice({ issue, app }: { issue: Issue; app: App }) {
  return <div className={`notice ${issue.bad ? "bad" : "warn"} ${issue.fixes.length > 2 ? "many" : ""}`} role={issue.bad ? "alert" : "status"}>
    <Icon name="alert" size={18} />
    <div><strong>{issue.title}</strong><p>{issue.help}</p></div>
    <div className="row">{issue.fixes.map((f) => <Button key={f.label} onClick={() => app.fix(f)}>{f.label}</Button>)}</div>
  </div>
}

// An action that can't be undone asks once more, in place.
export function Confirm({ label, sure, quiet, onConfirm }: { label: string; sure: string; quiet?: boolean; onConfirm: () => void }) {
  const [asked, setAsked] = useState(false)
  return asked
    ? <span className="row"><Button kind="danger" autoFocus onClick={() => { setAsked(false); onConfirm() }}>{sure}</Button><Button kind="quiet" onClick={() => setAsked(false)}>{t("Annuler", "Cancel")}</Button></span>
    : <Button kind={quiet ? "quiet" : "plain"} onClick={() => setAsked(true)}>{label}</Button>
}

// ---------- one setting ----------
export function SettingRow({ id, app, hideHelp }: { id: string; app: App; hideHelp?: boolean }) {
  const s = SETTINGS.find((x) => x.key === id)!
  const wide = s.kind === "choice" && !!s.options?.some((o) => o.help)
  const field = useId()
  return <div className={`setting ${wide ? "wide" : ""}`}>
    <div className="setting-text"><label id={`${field}-l`} htmlFor={wide ? undefined : field}>{tx(s.label)}</label>{!hideHelp && <p id={`${field}-h`}>{tx(s.help)}</p>}
      {id === "SKY_LOCALE" && app.mac?.heardHere && !app.mac.heardHere.includes(app.get(id)) && <p>{["native", "local"].includes(app.get("SKY_INTELLIGENCE_MODE")) ? t("Le modèle de cette langue n'est pas sur ton Mac, et sans Claude rien ne sort d'ici : il ne t'entendra pas. Ajoute la langue dans Réglages Système, Clavier, Dictée, ou choisis Claude comme cerveau.", "This language's model isn't on your Mac, and without Claude nothing leaves it: it won't hear you. Add the language in System Settings, Keyboard, Dictation, or choose Claude as the brain.") : t("Le modèle de cette langue n'est pas sur ton Mac : Apple transcrit ta voix sur ses serveurs. Pour qu'elle reste ici, ajoute la langue dans Réglages Système, Clavier, Dictée.", "This language's model isn't on your Mac: Apple's servers write your voice down. To keep it here, add the language in System Settings, Keyboard, Dictation.")}</p>}</div>
    <Control s={s} app={app} field={field} wide={wide} />
  </div>
}

function Control({ s, app, field, wide }: { s: Setting; app: App; field: string; wide: boolean }) {
  const value = app.get(s.key), set = (v: string) => void app.save({ [s.key]: v })
  if (s.kind === "toggle") return <input id={field} className="switch" type="checkbox" role="switch" aria-describedby={`${field}-h`} checked={value === "1"} onChange={(e) => set(e.target.checked ? "1" : "0")} />
  if (s.kind === "choice" && wide) return <div className="choices" role="radiogroup" aria-labelledby={`${field}-l`}>{s.options!.map((o) => <label className="choice" key={o.v}>
    <input type="radio" name={field} checked={value === o.v} onChange={() => set(o.v)} /><span><strong>{tx(o.label)}</strong>{o.help && <small>{tx(o.help)}</small>}</span></label>)}</div>
  if (s.kind === "choice") {
    const known = s.options!.some((o) => o.v === value)
    return <select id={field} value={value} aria-describedby={`${field}-h`} onChange={(e) => set(e.target.value)}>{!known && <option value={value}>{value}</option>}{s.options!.map((o) => <option key={o.v} value={o.v}>{tx(o.label)}</option>)}</select>
  }
  if (s.kind === "shortcut") return <Shortcut value={value} onChange={set} field={field} />
  return <TextControl s={s} app={app} field={field} />
}

// Saved when you leave the field or press Return, and only if the engine would accept it.
function TextControl({ s, app, field }: { s: Setting; app: App; field: string }) {
  const stored = app.get(s.key), numeric = s.kind === "usd" || s.kind === "number"
  const shown = s.per && stored !== "" ? String(Number(stored) / s.per) : stored
  const [draft, setDraft] = useState(shown), [error, setError] = useState(""), [models, setModels] = useState<string[]>()
  useEffect(() => { setDraft(shown); setError("") }, [shown])
  const commit = () => {
    const v = numeric ? draft.trim().replace(",", ".") : draft.trim()
    const wrong = problem(s, v)
    setError(wrong ? tx(wrong) : "")
    if (wrong || v === shown) return
    void app.save({ [s.key]: s.per && v !== "" ? String(Number(v) * s.per) : v })
  }
  const provider = s.kind === "model" ? app.get(s.key.includes("CLOUD") ? "SKY_CLOUD_PROVIDER" : "SKY_LOCAL_PROVIDER") : ""
  const load = () => { if (provider && !models) { setModels([]); void api("models", { provider }).then((a) => { if (a.ok) setModels((a.models as { id: string }[]).map((m) => m.id)) }) } }
  const long = s.kind === "json" || s.key === "SKY_PRIVATE_APPS"
  const common = { id: field, value: draft, placeholder: s.placeholder, spellCheck: false, autoComplete: "off", "aria-invalid": !!error, "aria-describedby": error ? `${field}-e` : `${field}-h`, onBlur: commit }
  return <div className={`text-control ${numeric ? "short" : ""} ${long ? "long" : ""}`}>
    {long ? <textarea rows={3} {...common} onChange={(e) => setDraft(e.target.value)} />
      : <span className="with-unit"><input type="text" inputMode={numeric ? "decimal" : undefined} list={models?.length ? `${field}-m` : undefined} {...common} onFocus={load} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") commit() }} />{s.unit && <span>{tx(s.unit)}</span>}</span>}
    {!!models?.length && <datalist id={`${field}-m`}>{models.map((m) => <option key={m} value={m} />)}</datalist>}
    {error && <p className="field-error" id={`${field}-e`} role="alert">{error}</p>}
  </div>
}

const CODES: Record<string, string> = { Escape: "escape", Space: "space", Backspace: "backspace", Enter: "return", Tab: "tab", Period: ".", Comma: ",", Slash: "/" }
const NAMES: Record<string, [string, string]> = { ctrl: ["Contrôle", "Control"], opt: ["Option", "Option"], cmd: ["Commande", "Command"], shift: ["Maj", "Shift"], escape: ["Échap", "Escape"], space: ["Espace", "Space"], return: ["Retour", "Return"], backspace: ["Effacer", "Delete"], tab: ["Tab", "Tab"] }
export const comboName = (combo: string) => combo.split("+").map((k) => (NAMES[k] ? t(...NAMES[k]) : k.toUpperCase()))
export const Combo = ({ combo }: { combo: string }) => <span className="combo">{comboName(combo).map((k) => <Key key={k}>{k}</Key>)}</span>

function Shortcut({ value, onChange, field }: { value: string; onChange: (v: string) => void; field: string }) {
  const [recording, setRecording] = useState(false), [error, setError] = useState("")
  const key = (e: React.KeyboardEvent) => {
    if (!recording) return
    e.preventDefault(); e.stopPropagation()
    if (["Control", "Alt", "Meta", "Shift"].includes(e.key)) return
    const mods = [e.ctrlKey && "ctrl", e.altKey && "opt", e.metaKey && "cmd", e.shiftKey && "shift"].filter(Boolean) as string[]
    // ponytail: the engine names a key by its place on a US keyboard, so an AZERTY A shows as Q; needs the layout from Swift.
    const plain = CODES[e.code] ?? (/^F\d+$/.test(e.code) ? e.code.toLowerCase() : /^(Key|Digit).$/.test(e.code) ? e.code.slice(-1).toLowerCase() : "")
    if (e.key === "Escape" && !mods.length) { setRecording(false); setError(""); return }
    if (!plain || !mods.some((m) => m !== "shift")) { setError(t("Ajoute Contrôle, Option ou Commande à une touche.", "Add Control, Option or Command to a key.")); return }
    setRecording(false); setError(""); onChange([...mods, plain].join("+"))
  }
  return <div className="text-control">
    <button id={field} type="button" className={`shortcut ${recording ? "on" : ""}`} aria-describedby={`${field}-h`} onKeyDown={key} onBlur={() => setRecording(false)} onClick={() => { setRecording(true); setError("") }}>
      {recording ? t("Appuie sur les touches…", "Press the keys…") : value === "off" ? t("Aucun", "None") : <Combo combo={value} />}</button>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>
}

// ---------- API key ----------
export function KeyField({ provider, app }: { provider: string; app: App }) {
  const p = app.backstage?.providers.find((x) => x.id === provider)
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("")
  const id = useId()
  useEffect(() => { setKey(""); setError("") }, [provider])
  if (!p || p.local) return null
  if (p.signedIn) return <div className="setting"><div className="setting-text"><span className="label">{t("Ton compte Claude", "Your Claude account")}</span><p>{t("Connecté depuis ton navigateur, sans clé.", "Signed in from your browser, without a key.")}</p></div>
    <span className="row"><State ok>{t("Connecté", "Connected")}</State><Confirm label={t("Se déconnecter", "Sign out")} sure={t("Se déconnecter de Claude", "Sign out of Claude")} onConfirm={() => void app.signOut()} /></span></div>
  if (p.key) return <div className="setting"><div className="setting-text"><span className="label">{t(`Clé ${p.label}`, `${p.label} key`)}</span><p>{t("Dans le Trousseau de ce Mac. Elle n'est jamais affichée.", "In this Mac's Keychain. It is never shown.")}</p></div>
    <span className="row"><State ok>{t("Enregistrée", "Saved")}</State><Confirm label={t("Supprimer", "Remove")} sure={t("Supprimer la clé", "Remove the key")} onConfirm={() => void app.removeKey(p.id)} /></span></div>
  const check = async () => {
    if (!key.trim() || busy) return
    setBusy(true); setError("")
    const wrong = await app.setKey(p.id, key)
    setBusy(false)
    if (wrong) setError(wrong); else setKey("")
  }
  const form = <div className="setting wide"><div className="setting-text"><label htmlFor={id}>{t(`Clé ${p.label}`, `${p.label} key`)}</label>
    <p id={`${id}-h`}>{t("Vérifiée par une demande gratuite, puis gardée dans le Trousseau de ce Mac. Jamais dans un fichier.", "Checked with a free request, then kept in this Mac's Keychain. Never in a file.")}</p></div>
    <form className="key-form" onSubmit={(e) => { e.preventDefault(); void check() }}>
      <input id={id} type="password" value={key} autoComplete="off" spellCheck={false} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : `${id}-h`} placeholder={t("Colle ta clé ici", "Paste your key here")} onChange={(e) => setKey(e.target.value)} />
      <Button type="submit" kind="main" disabled={busy || !key.trim()}>{busy ? t("Vérification…", "Checking…") : t("Vérifier et garder", "Check and keep")}</Button>
      {p.keyUrl && <Button kind="quiet" icon="external" onClick={() => app.link(p.keyUrl!)}>{t("Créer une clé", "Create a key")}</Button>}
    </form>
    {error && <p className="field-error" id={`${id}-e`} role="alert">{error}</p>}
  </div>
  return p.id === "anthropic" ? <><SignIn app={app} /><details className="more"><summary>{t("Utiliser plutôt une clé API", "Use an API key instead")}<Icon name="chevron" size={16} className="chevron" /></summary>{form}</details></> : form
}

// Claude in one click: the browser opens, the user approves, nothing to copy. The button stays usable while it waits, for a closed tab.
function SignIn({ app }: { app: App }) {
  const [waiting, setWaiting] = useState(false), [error, setError] = useState(""), last = useRef(0)
  const go = async () => {
    const mine = ++last.current
    setWaiting(true); setError("")
    const wrong = await app.signIn()
    if (mine === last.current) { setWaiting(false); setError(wrong ?? "") }
  }
  return <div className="setting wide"><div className="setting-text"><span className="label">{t("Ton compte Claude", "Your Claude account")}</span>
    <p>{t("Ton navigateur s'ouvre, tu acceptes, et c'est prêt. L'usage se paie avec les crédits de ton compte Claude Console ; les abonnements Max, Ultra et Team en incluent chaque mois.", "Your browser opens, you approve, and it's ready. Usage is paid with your Claude Console account's credits; Max, Ultra and Team plans include some every month.")}</p></div>
    <div className="row"><Button kind={waiting ? "plain" : "main"} icon="external" onClick={() => void go()}>{waiting ? t("Rouvrir le navigateur", "Open the browser again") : t("Se connecter avec Claude", "Sign in with Claude")}</Button>
      {waiting && <span className="soft" role="status">{t("J'attends ton accord dans le navigateur…", "Waiting for your approval in the browser…")}</span>}</div>
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>
}

export const State = ({ ok, children }: { ok: boolean; children: ReactNode }) => <span className={`state ${ok ? "ok" : ""}`}>{ok && <Icon name="check" size={14} />}{children}</span>

// Whether the account behind the brain can really answer: a sign-in or a key can be good and the account empty.
export function BrainCheck({ app }: { app: App }) {
  const id = app.get("SKY_CLOUD_PROVIDER"), p = app.backstage?.providers.find((x) => x.id === id), wrong = brainIssue(app.brain, id, p?.label ?? "")
  if (!p?.key) return null
  if (wrong) return <Notice issue={wrong} app={app} />
  return <div className="setting"><div className="setting-text"><span className="label">{t("Essai réel", "Real test")}</span><p>{t("Un mot demandé au modèle, pour moins d'un centième de centime.", "One word asked of the model, for less than a hundredth of a cent.")}</p></div>
    {app.brain === "ok" ? <State ok>{t(`${p.label} répond`, `${p.label} answers`)}</State> : app.brain === "asking" ? <span className="soft" role="status">{t("Je lui demande…", "Asking…")}</span> : <Button onClick={() => void app.tryBrain()}>{t("Vérifier", "Check")}</Button>}</div>
}

// ---------- macOS permissions ----------
export const PERMISSIONS: { kind: PermissionKind; label: () => string; why: () => string; how: () => string; optional?: boolean }[] = [
  { kind: "accessibility", label: () => t("Accessibilité", "Accessibility"), why: () => t("Pour cliquer, taper et trouver les boutons à ta place. Sans elle, il ne peut rien faire.", "To click, type and find buttons for you. Without it, it can't do anything."), how: () => t("macOS ouvre ses réglages : active SkySurfing dans la liste, puis reviens ici.", "macOS opens its settings: turn SkySurfing on in the list, then come back here.") },
  { kind: "microphone", label: () => t("Micro", "Microphone"), why: () => t("Pour t'entendre quand tu lui parles. Sans lui, il reste les ordres écrits.", "To hear you when you talk to it. Without it, you can still type orders."), how: () => t("macOS te pose la question : réponds « Autoriser ».", "macOS asks you: answer “Allow”.") },
  { kind: "speech", label: () => t("Reconnaissance vocale", "Speech recognition"), why: () => t("Pour changer ta voix en texte, sur ce Mac dès que ta langue le permet.", "To turn your voice into text, on this Mac whenever your language allows it."), how: () => t("macOS te pose la question : réponds « Autoriser ».", "macOS asks you: answer “Allow”.") },
  { kind: "apps", label: () => t("Tes apps", "Your apps"), why: () => t("Pour vider la corbeille, noter un rappel, écrire une note ou lancer ta musique. Sans elle, macOS te coupera en plein ordre.", "To empty the trash, set a reminder, write a note or play your music. Without it, macOS will interrupt your orders."), how: () => t("macOS pose une question par app : Finder, Notes, Rappels, Calendrier… Réponds « Autoriser » à chacune.", "macOS asks once per app: Finder, Notes, Reminders, Calendar… Answer “Allow” to each.") },
  { kind: "files", label: () => t("Tes dossiers", "Your folders"), why: () => t("Pour trouver, ouvrir et ranger ce qu'il y a dans Bureau, Documents et Téléchargements.", "To find, open and tidy what is in Desktop, Documents and Downloads."), how: () => t("macOS pose trois questions, une par dossier : réponds « Autoriser ».", "macOS asks three questions, one per folder: answer “Allow”.") },
  { kind: "bluetooth", optional: true, label: () => t("Bluetooth", "Bluetooth"), why: () => t("Facultatif. Pour allumer ou couper le Bluetooth quand tu le demandes.", "Optional. To turn Bluetooth on or off when you ask."), how: () => t("macOS te pose la question : réponds « Autoriser ».", "macOS asks you: answer “Allow”.") },
  { kind: "screen", optional: true, label: () => t("Enregistrement de l'écran", "Screen recording"), why: () => t("Facultatif. Pour les fenêtres qui ne se lisent pas en texte, comme un jeu ou un dessin.", "Optional. For windows that can't be read as text, such as a game or a drawing."), how: () => t("Active SkySurfing dans la liste. macOS demandera de rouvrir l'app.", "Turn SkySurfing on in the list. macOS will ask to reopen the app.") },
]
// The switch is on and nothing changes: it belongs to an earlier version of the app.
export const Repair = ({ app }: { app: App }) => <Button kind="quiet" onClick={app.repair} title={t("Après une mise à jour, l'ancien interrupteur peut rester activé sans effet. SkySurfing l'efface et macOS te repose la question.", "After an update, the old switch can stay on and do nothing. SkySurfing clears it and macOS asks you again.")}>{t("Déjà activé ?", "Already on?")}</Button>
export function PermissionRow({ kind, app }: { kind: PermissionKind; app: App }) {
  const p = PERMISSIONS.find((x) => x.kind === kind)!, state = app.permissions?.[kind]
  return <div className="setting"><div className="setting-text"><span className="label">{p.label()}</span><p>{p.why()}</p>{state === "denied" && <p className="field-error">{t("Refusée. Active SkySurfing dans les réglages de macOS.", "Refused. Turn SkySurfing on in macOS settings.")}</p>}{kind === "apps" && state !== "granted" && !!app.permissions?.appsLeft && <p>{t("Il manque :", "Missing:")} {app.permissions.appsLeft}.</p>}</div>
    {state === "granted" ? <State ok>{t("Autorisé", "Allowed")}</State> : <span className="row">{kind === "accessibility" && <Repair app={app} />}<Button onClick={() => app.permission(kind)}>{state === "denied" ? t("Ouvrir les réglages", "Open settings") : t("Autoriser", "Allow")}</Button></span>}</div>
}

// ---------- the voice that answers ----------
export function AnswerVoice({ app }: { app: App }) {
  if (app.get("SKY_SPEAK") !== "1") return null
  return <div className="setting"><div className="setting-text"><span className="label">{t("Voix qui répond", "Answering voice")}</span><p>{t("Il prend la voix choisie dans macOS, ou la meilleure installée pour ta langue. Le bouton ouvre ce réglage : « Voix du système ».", "It uses the voice chosen in macOS, or the best one installed for your language. The button opens that setting: “System voice”.")}</p></div><Button icon="external" onClick={() => app.permission("voices")}>{t("Changer la voix", "Change the voice")}</Button></div>
}

// ---------- microphone test ----------
function MicProblem({ app, why }: { app: App; why: "disk" | "dictation" | "engine" | "start" | "silent" }) {
  const [title, help] = {
    disk: [t("Ton disque est plein", "Your disk is full"), t("Sans place libre, la reconnaissance vocale d'Apple s'arrête. Libère au moins 2 Go, puis recommence.", "Without free space, Apple's speech recognition stops. Free up at least 2 GB, then try again.")],
    dictation: [t("La Dictée de macOS est coupée", "macOS Dictation is off"), t("Dans cette langue, macOS en a besoin pour comprendre ta voix. Active Dictée dans les réglages Clavier, puis recommence.", "In this language, macOS needs it to understand your voice. Turn on Dictation in Keyboard settings, then try again.")],
    engine: [t("Le son arrive, mais pas les mots", "Sound comes in, but no words"), t("La reconnaissance vocale d'Apple ne répond pas. Attends quelques secondes ; si ça dure, redémarre ton Mac.", "Apple's speech recognition isn't answering. Wait a few seconds; if it lasts, restart your Mac.")],
    start: [t("Le micro n'a pas démarré", "The microphone didn't start"), t("Choisis un autre micro dans les réglages Son, puis recommence.", "Pick another microphone in Sound settings, then try again.")],
    silent: [t("Aucun son n'arrive", "No sound is coming in"), t("Choisis un autre micro dans les réglages Son, puis recommence.", "Pick another microphone in Sound settings, then try again.")],
  }[why]
  const target = why === "disk" ? "storage" : why === "dictation" ? "dictation" : "sound"
  return <div className="notice warn" role="status"><Icon name="alert" size={18} /><div><strong>{title}</strong><p>{help}</p></div>{why !== "engine" && <Button onClick={() => app.permission(target)}>{why === "disk" ? t("Voir le stockage", "See storage") : why === "dictation" ? t("Réglages Clavier", "Keyboard settings") : t("Réglages Son", "Sound settings")}</Button>}</div>
}
export function MicTest({ app }: { app: App }) {
  const { mic, permissions: p } = app
  const bar = useRef<HTMLSpanElement>(null), heardAt = useRef(0), loudFor = useRef(0)
  const [silent, setSilent] = useState(false)
  const [deaf, setDeaf] = useState(false) // several seconds of voice and not one word
  const words = useRef(""); words.current = mic.heard
  useEffect(() => {
    if (!mic.on || mic.heard) { setDeaf(false); loudFor.current = 0 }
    if (!mic.on) { setSilent(false); return }
    heardAt.current = Date.now()
    const stop = listen((name, d) => {
      if (name !== "micLevel") return
      const v = Math.min(1, Math.sqrt(Number(d.level) || 0) * 1.6)
      if (bar.current) bar.current.style.transform = `scaleX(${v})`
      if (v > 0.12) { heardAt.current = Date.now(); setSilent(false); if (!words.current && ++loudFor.current > 50) setDeaf(true) } else if (Date.now() - heardAt.current > 4000) setSilent(true)
    })
    return stop
  }, [mic.on, !mic.heard])
  const off = useRef(app.testMic); off.current = app.testMic
  const on = useRef(mic.on); on.current = mic.on
  useEffect(() => () => { if (on.current) off.current(false) }, []) // leaving the page lets go of the microphone
  if (p && (p.microphone !== "granted" || p.speech !== "granted")) return <div className="mic"><p>{t("Il faut d'abord le micro et la reconnaissance vocale.", "The microphone and speech recognition come first.")}</p>
    <Button kind="main" onClick={() => app.permission(p.microphone !== "granted" ? "microphone" : "speech")}>{p.microphone !== "granted" ? t("Autoriser le micro", "Allow the microphone") : t("Autoriser la reconnaissance vocale", "Allow speech recognition")}</Button></div>
  return <div className="mic">
    <div className="row"><Button kind={mic.on ? "plain" : "main"} icon={mic.on ? "stop" : "mic"} onClick={() => app.testMic(!mic.on)}>{mic.on ? t("Terminer le test", "End the test") : mic.heard ? t("Recommencer", "Try again") : t("Tester le micro", "Test the microphone")}</Button>{mic.on && mic.name && <span className="soft">{mic.name}</span>}</div>
    <span className="meter" aria-hidden="true"><span ref={bar} style={mic.on ? undefined : { transform: "scaleX(0)" }} /></span>
    <p className="heard" aria-live="polite">{mic.heard ? `« ${mic.heard} »` : mic.on ? t("Dis une phrase, par exemple « Bonjour SkySurfing ».", "Say a sentence, such as “Hello SkySurfing”.") : t("Tes mots s'afficheront ici. Rien n'est exécuté pendant le test.", "Your words will show here. Nothing is carried out during the test.")}</p>
    {!mic.on && mic.heard && <p><State ok>{t("Il t'entend.", "It hears you.")}</State></p>}
    {(silent || deaf || mic.error) && <MicProblem app={app} why={mic.error === "disk" || mic.error === "dictation" ? mic.error : mic.error === "engine" || (deaf && !mic.error) ? "engine" : mic.error ? "start" : "silent"} />}
  </div>
}

// ---------- reading sentences aloud, so that it knows the voice ----------
export function ReadAloud({ app }: { app: App }) {
  const { reading: r, engine, permissions: p } = app, [asked, setAsked] = useState(false), total = r.total ?? 8
  const learnt = !!app.backstage?.voice.print, busy = asked || r.state === "wait" || r.state === "read"
  // The engine is what listens: during the welcome it isn't running yet.
  useEffect(() => { if (asked && engine.state === "ready") { setAsked(false); app.run("apprends ma voix") } else if (engine.state === "failed") setAsked(false) }, [asked, engine.state]) // eslint-disable-line
  const start = () => { setAsked(true); if (engine.state !== "ready" || app.stale) app.restart() }
  if (p && (p.microphone !== "granted" || p.speech !== "granted")) return <p className="soft">{t("Il faut d'abord le micro et la reconnaissance vocale.", "The microphone and speech recognition come first.")}</p>
  return <div className="mic">
    {r.state === "read" && !asked ? <div className="read" aria-live="polite">
      <span className="soft num">{t(`Phrase ${(r.at ?? 0) + 1} sur ${total}`, `Sentence ${(r.at ?? 0) + 1} of ${total}`)}</span>
      <p className="lead">« {r.phrase} »</p>
      <progress max={total} value={r.at ?? 0} aria-label={t("Phrases lues", "Sentences read")} />
      {r.heard && <p className={r.again ? "field-error" : "soft"}>{r.again ? t(`J'ai entendu « ${r.heard} ». Relis la phrase.`, `I heard “${r.heard}”. Read the sentence again.`) : t(`Entendu : « ${r.heard} »`, `Heard: “${r.heard}”`)}</p>}
    </div> : <p className="heard" aria-live="polite">{asked || r.state === "wait" ? t("Il se prépare. La première fois, compte une minute…", "Getting ready. The first time takes about a minute…")
      : r.state === "failed" ? t("Il n'a pas bien reconnu ta voix. Réessaie au calme, sans autre voix autour.", "It didn't get your voice well. Try again somewhere quiet, with nobody else talking.")
      : r.state === "done" ? <State ok>{t(`Voix apprise. ${r.clear ?? 0} phrases sur ${total} comprises presque mot pour mot.`, `Voice learnt. ${r.clear ?? 0} of ${total} sentences understood almost word for word.`)}</State>
      : learnt ? <State ok>{t("Il connaît ta voix.", "It knows your voice.")}</State> : t("Les phrases s'afficheront ici, une par une. Aucune n'est exécutée.", "The sentences will show here, one by one. None is carried out.")}</p>}
    <div className="row">{busy ? <Button icon="stop" onClick={() => { setAsked(false); app.run("stop") }}>{t("Arrêter", "Stop")}</Button>
      : <Button kind={learnt || r.state === "done" ? "plain" : "main"} icon="mic" onClick={start}>{learnt || r.state !== "off" ? t("Relire les phrases", "Read them again") : t("Lire les phrases", "Read the sentences")}</Button>}</div>
  </div>
}

// ---------- Claude and ChatGPT ----------
export function Accounts({ app }: { app: App }) {
  const b = app.backstage, [busy, setBusy] = useState(""), [failed, setFailed] = useState("")
  if (!b) return <p className="soft">{t("Recherche de tes apps…", "Looking for your apps…")}</p>
  const link = async (id: string, target: "claude" | "chatgpt", profile: string | undefined, remove: boolean) => { setBusy(id); setFailed(""); if (!(await app.connect(target, profile, remove))) setFailed(id); setBusy("") }
  const row = (id: string, name: string, connected: boolean, here: boolean, target: "claude" | "chatgpt", profile?: string) => <div className="setting" key={id}>
    <div className="setting-text"><span className="label">{name}</span>
      <p>{connected ? here ? t("Relié. Quitte puis rouvre l'app une fois pour qu'elle le voie.", "Linked. Quit and reopen the app once so it sees it.") : t("Relié à une autre copie. Relie-le à SkySurfing.", "Linked to another copy. Link it to SkySurfing.") : t("Pas encore relié.", "Not linked yet.")}</p>
      {failed === id && <p className="field-error" role="alert">{t("Ça n'a pas marché. Quitte l'app, puis réessaie.", "That didn't work. Quit the app, then try again.")}</p>}</div>
    <Button disabled={!!busy} onClick={() => void link(id, target, profile, connected && here)}>{busy === id ? t("Un instant…", "One moment…") : connected && here ? t("Délier", "Unlink") : t("Relier", "Link")}</Button></div>
  if (!b.claude.app && !b.chatgpt.found) return <div className="setting"><div className="setting-text"><span className="label">{t("Aucune app trouvée", "No app found")}</span><p>{t("Installe l'app Claude, puis reviens ici.", "Install the Claude app, then come back here.")}</p></div><Button icon="external" onClick={() => app.link("https://claude.ai/download")}>{t("Obtenir Claude", "Get Claude")}</Button></div>
  return <>
    {b.claude.app && b.claude.accounts.map((a) => row(`claude-${a.profile}`, a.name, a.connected, a.here, "claude", a.profile))}
    {b.chatgpt.found && row("chatgpt", "ChatGPT, Codex", b.chatgpt.connected, b.chatgpt.connected, "chatgpt")}
  </>
}
