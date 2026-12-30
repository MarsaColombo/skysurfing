// The welcome: short steps, each can be skipped, and the app reopens on the one you left. Swift remembers it (FirstRun.swift).
// Until it ends nothing listens or acts, except in "first", which starts the engine for a real order.
import { useEffect, useRef, useState } from "react"
import { STARTERS } from "./abilities"
import { Horizon, Surfer } from "../surfer"
import { macLocale, type App } from "./app"
import { Icon } from "./icons"
import { t, tx, usd } from "./i18n"
import { needsCloud } from "./issues"
import { Accounts, AnswerVoice, BrainCheck, Button, Combo, Key, KeyField, MicTest, PERMISSIONS, pttName, Notice, ReadAloud, Repair, SettingRow, State } from "./parts"
import { instant, LOCALES, SETTINGS } from "./schema"
import { Ollama } from "./settings"
import { how } from "./views"

const STEPS = ["hello", "permissions", "voice", "mic", "print", "brain", "accounts", "first", "recap"] as const
type Step = (typeof STEPS)[number]
const NAMES: Record<Step, () => string> = {
  hello: () => t("Bienvenue", "Welcome"), permissions: () => t("Autorisations", "Permissions"), voice: () => t("Ta voix", "Your voice"), mic: () => t("Micro", "Microphone"), print: () => t("Te reconnaître", "Knowing you"),
  brain: () => t("Cerveau", "Brain"), accounts: () => t("Claude", "Claude"), first: () => t("Premier ordre", "First order"), recap: () => t("Récapitulatif", "Summary"),
}

export function WelcomeTour({ app }: { app: App }) {
  // The voice module speaks French only, and isn't in every copy of the app.
  const steps = STEPS.filter((s) => s !== "print" || (app.backstage?.voice.ear !== false && app.get("SKY_LOCALE").startsWith("fr")))
  const step = steps.find((s) => s === app.welcome!.step) ?? (app.welcome!.step === "print" ? "brain" : "hello"), at = steps.indexOf(step)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [step])
  const go = (s: Step) => {
    // Kept only now, so that opening the window changes nothing.
    if (step === "hello" && !app.values.SKY_LOCALE) void app.save({ SKY_LOCALE: macLocale(app.mac) })
    app.step(s)
  }
  const next = () => (step === "recap" ? app.finish() : go(steps[at + 1]))
  const Body = BODIES[step], done = doneWith(step, app)
  return <div className="welcome sky" data-mood={app.mood}>
    <Horizon />
    <Surfer mood={step === "recap" && !app.issues.length ? "done" : step === "hello" ? "idle" : app.mood} />
    <main>
      <ol className="steps" aria-label={t("Étapes", "Steps")}>{steps.map((s, i) => <li key={s}><button type="button" data-past={i < at || undefined} aria-current={s === step ? "step" : undefined} title={NAMES[s]()} aria-label={NAMES[s]()} onClick={() => go(s)} /></li>)}</ol>
      <div className="step" key={step}><h1 ref={heading} tabIndex={-1}>{TITLES[step](app)}</h1><Body app={app} next={next} /></div>
      <footer>
        {step === "hello" ? <Button kind="quiet" onClick={app.finish}>{t("Passer l'accueil", "Skip the welcome")}</Button> : <Button kind="quiet" onClick={() => go(steps[at - 1])}>{t("Retour", "Back")}</Button>}
        <span className="soft num">{t(`${NAMES[step]()}, ${at + 1} sur ${steps.length}`, `${NAMES[step]()}, ${at + 1} of ${steps.length}`)}</span>
        <Button kind={done ? "main" : "plain"} onClick={next}>{step === "hello" ? t("Commencer", "Start") : step === "recap" ? t("Ouvrir SkySurfing", "Open SkySurfing") : done ? t("Continuer", "Continue") : t("Passer cette étape", "Skip this step")}</Button>
      </footer>
    </main>
  </div>
}

const TITLES: Record<Step, (app: App) => string> = {
  hello: () => t("Tu parles, ton Mac le fait", "You talk, your Mac does it"),
  permissions: () => t("Ce que macOS doit lui permettre", "What macOS has to allow"),
  voice: () => t("Comment veux-tu lui parler ?", "How do you want to talk to it?"),
  mic: () => t("Vérifions qu'il t'entend", "Let's check it hears you"),
  print: () => t("Lis-lui quelques phrases", "Read it a few sentences"),
  brain: () => t("Qui réfléchit pour les ordres difficiles ?", "Who thinks for the hard orders?"),
  accounts: () => t("Prêter ses mains à Claude", "Lend its hands to Claude"),
  first: () => t("Ton premier ordre", "Your first order"),
  recap: (app) => (app.issues.length ? t("Presque prêt", "Almost ready") : t("C'est prêt", "All set")),
}
// Whether the step's work is done: the main button then says Continue instead of Skip.
function doneWith(step: Step, app: App): boolean {
  const p = app.permissions
  if (step === "permissions") return PERMISSIONS.every((x) => x.optional || p?.[x.kind] === "granted")
  if (step === "mic") return !!app.mic.heard && !app.mic.on
  if (step === "print") return !!app.backstage?.voice.print && app.reading.state !== "read"
  if (step === "brain") { const mode = app.get("SKY_INTELLIGENCE_MODE"); return mode === "native" || (mode === "local" && !!app.backstage?.ollama.models.some((m) => m.ok)) || (needsCloud(app.get) && !!app.backstage?.providers.find((x) => x.id === app.get("SKY_CLOUD_PROVIDER"))?.key && (!app.brain || app.brain === "ok")) }
  if (step === "accounts") return !!app.backstage?.claude.accounts.some((a) => a.here) || !!app.backstage?.chatgpt.connected
  if (step === "first") return app.rows?.[0]?.ok === true && Date.now() - Date.parse(app.rows[0].ts) < 10 * 60_000
  return true
}

type Body = (props: { app: App; next: () => void }) => React.ReactNode
const Hello: Body = ({ app }) => <>
  <p className="lead">{t("Ouvrir une app, chercher, ranger tes fenêtres, écrire : dis-le, SkySurfing prend la souris et le clavier.", "Open an app, search, arrange your windows, write: say it, and SkySurfing takes the mouse and keyboard.")}</p>
  <p>{t("Il faut environ trois minutes. Chaque étape peut être passée, et tu peux fermer la fenêtre : elle rouvrira au même endroit.", "It takes about three minutes. Every step can be skipped, and you can close the window: it reopens where you left it.")}</p>
  <ul className="group hello">{STARTERS.map((x) => <li key={x.fr}><Icon name="mic" size={16} /><q>{tx(x)}</q></li>)}</ul>
</>

// One at a time: why, then macOS's own question.
const Permissions: Body = ({ app }) => {
  const [later, setLater] = useState<string[]>([]), [asked, setAsked] = useState("")
  const p = app.permissions, current = PERMISSIONS.find((x) => p?.[x.kind] !== "granted" && !later.includes(x.kind))
  // One click, then macOS's questions follow one another. A refusal stops there, with its own button; what is optional is never asked by itself.
  const [all, setAll] = useState(false), next = all && current && !current.optional && p?.[current.kind] === "unasked" ? current.kind : ""
  useEffect(() => { if (next) { setAsked(next); app.permission(next) } }, [next]) // eslint-disable-line
  return <ol className="permissions">{PERMISSIONS.map((x) => {
    const ok = p?.[x.kind] === "granted", denied = p?.[x.kind] === "denied"
    return <li key={x.kind} className={x === current ? "current" : ""}>
      <div className="row between"><strong>{x.label()}</strong>{ok ? <State ok>{t("Autorisé", "Allowed")}</State> : x !== current && <span className="soft">{later.includes(x.kind) ? <button type="button" className="link" onClick={() => setLater(later.filter((k) => k !== x.kind))}>{t("Remis à plus tard", "Left for later")}</button> : t("Ensuite", "Next")}</span>}</div>
      {x === current && <><p>{x.why()}</p><p className="soft">{denied ? t("Tu l'as refusée. Le bouton ouvre le bon réglage de macOS : active SkySurfing, puis reviens ici.", "You refused it. The button opens the right macOS setting: turn SkySurfing on, then come back here.") : x.how()}</p>
        <div className="row"><Button kind="main" onClick={() => { if (!denied && !x.optional && !all) return setAll(true); setAsked(x.kind); app.permission(x.kind) }}>{denied ? t("Ouvrir le réglage", "Open the setting") : all || x.optional ? t("Autoriser", "Allow") : t("Tout autoriser", "Allow everything")}</Button><Button kind="quiet" onClick={() => setLater([...later, x.kind])}>{t("Plus tard", "Later")}</Button>{asked === x.kind && <span className="soft" role="status">{t("En attente de macOS…", "Waiting for macOS…")}</span>}{asked === x.kind && x.kind === "accessibility" && <Repair app={app} />}</div></>}
    </li>
  })}</ol>
}

const Voice: Body = ({ app }) => <>{["SKY_LOCALE", "SKY_MODE", ...(app.get("SKY_MODE") === "ptt" ? ["SKY_PTT_KEYCODE"] : []), "SKY_SPEAK"].map((k) => <SettingRow key={k} id={k} app={app} />)}<AnswerVoice app={app} /></>
const Mic: Body = ({ app }) => <MicTest app={app} />

const Print: Body = ({ app }) => {
  const off = useRef(app.halt); off.current = app.halt
  // Someone who hasn't chosen keeps the choice: learning the voice doesn't shut the others out by itself.
  useEffect(() => { if (app.values.SKY_ONLY_MY_VOICE === undefined && app.backstage && !app.backstage.voice.print) void app.save({ SKY_ONLY_MY_VOICE: "0" }) }, [!app.backstage]) // eslint-disable-line
  useEffect(() => () => off.current(), []) // nothing listens between this step and the first order
  if (app.get("SKY_MODE") === "ptt") return <>
    <p>{t(`Tu tiens ${pttName(app)} pour parler : il ne t'écoute qu'à ce moment-là, donc pas besoin de reconnaître ta voix.`, `You hold ${pttName(app)} to talk: it listens only then, so it doesn't need to know your voice.`)}</p>
    <p className="soft">{t("Avec l'écoute sans touche, il peut apprendre ta voix et ignorer les autres.", "When it listens without a key, it can learn your voice and ignore others.")}</p>
    <Button onClick={() => void app.save({ SKY_MODE: "wake" })}>{t("Écouter quand je l'appelle", "Listen when I call it")}</Button>
  </>
  return <>
    <p>{t("Huit phrases, environ une minute. Tu vois ce qu'il comprend, et il apprend ta voix, qui reste sur ce Mac.", "Eight sentences, about a minute. You see what it understands, and it learns your voice, which stays on this Mac.")}</p>
    <ReadAloud app={app} />
    <SettingRow id="SKY_ONLY_MY_VOICE" app={app} />
  </>
}

// The account behind the brain is asked one word, once, as soon as there is one.
const useBrainCheck = (app: App) => {
  const ready = needsCloud(app.get) && !!app.backstage?.providers.find((x) => x.id === app.get("SKY_CLOUD_PROVIDER"))?.key
  useEffect(() => { if (ready && !app.brain) void app.tryBrain() }, [ready]) // eslint-disable-line
}
const Brain: Body = ({ app }) => {
  useBrainCheck(app)
  const mode = app.get("SKY_INTELLIGENCE_MODE"), cloud = needsCloud(app.get), provider = app.get("SKY_CLOUD_PROVIDER"), local = !!app.backstage?.ollama.models.some((m) => m.ok)
  const now = mode === "native" ? "native" : mode === "local" ? "local" : cloud ? "cloud" : ""
  const LIMITS = { SKY_BUDGET_TASK_USD: "0.10", SKY_BUDGET_DAY_USD: "1", SKY_BUDGET_MONTH_USD: "10" }
  const choose = (v: string) => {
    if (v !== "cloud") return void app.save({ SKY_INTELLIGENCE_MODE: v })
    // Limits come with the paid brain, before the first cent; a limit already set (or emptied on purpose) stays.
    const limits = Object.fromEntries(Object.entries(LIMITS).filter(([k]) => app.values[k] === undefined))
    void app.save({ SKY_INTELLIGENCE_MODE: cloud ? mode : local ? "balanced" : "economy", SKY_CLOUD_PROVIDER: provider || "anthropic", ...limits })
  }
  const options = [
    ["cloud", "Claude", t("Le plus capable. Tu te connectes en un clic. Payé à l'usage, dans la limite de tes plafonds.", "The most capable. You sign in with one click and pay as you go, within your limits.")],
    ["native", t("Personne, pour l'instant", "Nobody, for now"), instant(app.get("SKY_LOCALE")) ? t("Gratuit. Il ouvre, cherche, clique et range. Rien ne sort du Mac.", "Free. It opens, searches, clicks and arranges. Nothing leaves the Mac.") : t("Gratuit, mais il ne comprendra que des ordres écrits en français ou en anglais.", "Free, but it will only understand orders typed in French or English.")],
    ["local", t("Un modèle sur ce Mac", "A model on this Mac"), t("Gratuit et privé, avec Ollama. Plus lent, et moins malin.", "Free and private, with Ollama. Slower, and less clever.")],
  ]
  return <>
    <p>{instant(app.get("SKY_LOCALE")) ? t("Les ordres simples n'ont besoin de personne. Résumer une page ou rédiger un mail, si.", "Simple orders need nobody. Summarising a page or writing an email does.") : t("Dans ta langue, il a besoin de Claude ou d'un modèle pour comprendre tes ordres.", "In your language, it needs Claude or a model to understand your orders.")}</p>
    <div className="choices" role="radiogroup" aria-label={t("Cerveau", "Brain")}>{options.map(([v, label, help]) => <label className="choice" key={v}><input type="radio" name="brain" checked={now === v} onChange={() => choose(v)} /><span><strong>{label}</strong><small>{help}</small></span></label>)}</div>
    {now === "local" && <Ollama app={app} />}
    {now === "cloud" && <>{provider && <KeyField provider={provider} app={app} />}<BrainCheck app={app} />{Object.keys(LIMITS).map((k) => <SettingRow key={k} id={k} app={app} />)}<SettingRow id="SKY_CLOUD_PROVIDER" app={app} /></>}
  </>
}

const Claude: Body = ({ app }) => <>
  <p>{t("Si tu as l'app Claude, elle peut se servir de SkySurfing pour agir sur ton Mac, avec ton abonnement. Tu peux aussi confier un long travail à Cowork en disant « Demande à Cowork de trier mes téléchargements ».", "If you have the Claude app, it can use SkySurfing to act on your Mac, on your subscription. You can also hand long work to Cowork by saying “Ask Cowork to sort my downloads”.")}</p>
  <Accounts app={app} />
  <p className="soft">{t("Relier ajoute SkySurfing au fichier de réglages de l'app. Une copie de l'original est gardée à côté.", "Linking adds SkySurfing to the app's settings file. A copy of the original is kept beside it.")}</p>
</>

const First: Body = ({ app }) => {
  const { engine, permissions: p, hud } = app, order = t("Ouvre Safari", "Open Safari")
  const [since] = useState(() => Date.now()), hears = p?.microphone === "granted" && p.speech === "granted", mode = app.get("SKY_MODE")
  // Started once, with the settings just chosen.
  useEffect(() => { if (engine.state !== "ready" || app.stale) app.restart() }, []) // eslint-disable-line
  const row = app.rows?.find((r) => Date.parse(r.ts) >= since - 1000)
  if (engine.state === "failed") return <>{app.issues.filter((i) => i.id === "engine").map((i) => <div className="notice bad" role="alert" key={i.id}><Icon name="alert" size={18} /><div><strong>{i.title}</strong><p>{i.help}</p></div><div className="row">{i.fixes.map((f) => <Button key={f.label} onClick={() => app.fix(f)}>{f.label}</Button>)}</div></div>)}</>
  return <>
    <p className="lead">{!hears ? t("Sans micro, écris-le : le bouton l'envoie pour toi.", "Without a microphone, type it: the button sends it for you.") : mode === "ptt" ? <>{t("Tiens", "Hold")} <Key>{pttName(app)}</Key>{t(`, dis « ${order} », puis relâche.`, `, say “${order}”, then let go.`)}</> : mode === "wake" ? t(`Dis « Sky, ouvre Safari ».`, `Say “Sky, open Safari”.`) : t(`Dis « ${order} ».`, `Say “${order}”.`)}</p>
    <p>{t("Regarde en haut de l'écran : une barre montre tes mots, puis ce qu'il fait.", "Look at the top of the screen: a bar shows your words, then what it does.")}</p>
    {p?.accessibility !== "granted" && <p className="soft">{t("L'Accessibilité n'est pas encore active : il ouvrira Safari, mais ne pourra pas cliquer dedans.", "Accessibility isn't on yet: it will open Safari but can't click in it.")}</p>}
    <div className="result" aria-live="polite">
      {engine.state !== "ready" ? <p>{t("Il démarre, quelques secondes…", "Starting, a few seconds…")}</p>
        : row && row.ok && row.path !== "ignored" ? <><State ok>{t("Bravo, c'est fait", "Well done")}</State><p>« {row.text} », {how(row)}</p></>
        : row ? <><p className="field-error">{row.path === "ignored" ? t(`Il a entendu « ${row.text} », sans y voir un ordre. Essaie encore.`, `It heard “${row.text}” and saw no order in it. Try again.`) : (row.error ?? t("Il n'a pas pu finir. Essaie encore.", "It couldn't finish. Try again."))}</p></>
        : hud.text ? <p>« {hud.text} »</p> : <p>{hears ? t("Il t'attend.", "It's waiting for you.") : t("Prêt.", "Ready.")}</p>}
    </div>
    <Button icon="send" disabled={engine.state !== "ready"} onClick={() => app.run(order)}>{t(`Envoyer « ${order} » par écrit`, `Send “${order}” as text`)}</Button>
  </>
}

const Recap: Body = ({ app }) => {
  useBrainCheck(app)
  const label = (key: string) => { const s = SETTINGS.find((x) => x.key === key)!, o = s.options?.find((x) => x.v === app.get(key)); return o ? tx(o.label) : app.get(key) }
  const missing = PERMISSIONS.filter((x) => !x.optional && app.permissions?.[x.kind] !== "granted"), day = app.get("SKY_BUDGET_DAY_USD"), month = app.get("SKY_BUDGET_MONTH_USD")
  const linked = app.backstage?.claude.accounts.filter((a) => a.here).map((a) => a.name) ?? []
  const rows: [string, string, Step][] = [
    [t("Autorisations", "Permissions"), missing.length ? t(`Il manque : ${missing.map((x) => x.label()).join(", ")}`, `Missing: ${missing.map((x) => x.label()).join(", ")}`) : t("Tout est autorisé", "All allowed"), "permissions"],
    [t("Langue", "Language"), LOCALES.find(([v]) => v === app.get("SKY_LOCALE"))?.[1] ?? app.get("SKY_LOCALE"), "voice"],
    [t("Lui parler", "Talk to it"), app.get("SKY_MODE") === "ptt" ? t(`En tenant ${pttName(app)}`, `Holding ${pttName(app)}`) : label("SKY_MODE"), "voice"],
    ...(app.backstage?.voice.print && app.get("SKY_MODE") !== "ptt" ? [[t("Obéir à", "Obey"), app.get("SKY_ONLY_MY_VOICE") === "1" ? t("Ta voix seulement", "Your voice only") : t("Tout le monde", "Everyone"), "print"] as [string, string, Step]] : []),
    [t("Cerveau", "Brain"), app.get("SKY_INTELLIGENCE_MODE") ? `${label("SKY_INTELLIGENCE_MODE")}${needsCloud(app.get) && app.get("SKY_CLOUD_PROVIDER") ? `, ${label("SKY_CLOUD_PROVIDER")}` : ""}` : t("Pas encore choisi", "Not chosen yet"), "brain"],
    ...(needsCloud(app.get) ? [[t("Plafonds", "Limits"), day || month ? [day && t(`${usd(Number(day))} par jour`, `${usd(Number(day))} per day`), month && t(`${usd(Number(month))} par mois`, `${usd(Number(month))} per month`)].filter(Boolean).join(", ") : t("Aucun", "None"), "brain"] as [string, string, Step]] : []),
    [t("Claude relié", "Claude linked"), linked.length ? linked.join(", ") : t("Non", "No"), "accounts"],
  ]
  return <>
    {app.issues.map((i) => <Notice key={i.id} issue={i} app={app} />)}
    <dl className="facts wide">{rows.map(([k, v, s]) => <div key={k}><dt>{k}</dt><dd>{v}<Button kind="quiet" aria-label={t(`Changer : ${k}`, `Change: ${k}`)} onClick={() => app.step(s)}>{t("Changer", "Change")}</Button></dd></div>)}</dl>
    {app.get("SKY_STOP_KEY") !== "off" && <p>{t("À retenir : pour tout arrêter, depuis n'importe quelle app :", "Remember: to stop everything, from any app:")} <Combo combo={app.get("SKY_STOP_KEY")} /></p>}
    <p className="soft">{t("Tout se change dans Réglages. Tu peux y relancer cet accueil.", "Everything can be changed in Settings. You can replay this welcome there.")}</p>
  </>
}
const BODIES: Record<Step, Body> = { hello: Hello, permissions: Permissions, voice: Voice, mic: Mic, print: Print, brain: Brain, accounts: Claude, first: First, recap: Recap }
