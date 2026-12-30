import { useState } from "react"
import type { App, SettingsPage } from "./app"
import { Icon, type IconName } from "./icons"
import { t, tx, usd } from "./i18n"
import { needsCloud } from "./issues"
import { Accounts, AnswerVoice, BrainCheck, Button, Confirm, KeyField, MicTest, PERMISSIONS, PermissionRow, ReadAloud, Search, SettingRow, State } from "./parts"
import { matches, SECTIONS, SETTINGS } from "./schema"
import { Heading } from "./views"

const ICONS: Record<SettingsPage, IconName> = { voice: "mic", brain: "spark", spending: "coin", control: "hand", privacy: "lock", accounts: "link", permissions: "shield", app: "info" }

export function Settings({ app }: { app: App }) {
  const [query, setQuery] = useState("")
  const q = query.trim(), section = SECTIONS.find((s) => s.id === app.page)!
  const hits = q ? SETTINGS.filter((s) => matches(s, q)) : []
  const pages = q ? SECTIONS.filter((s) => matches({ key: "", section: "voice", kind: "text", def: "", label: s.label, help: s.help, words: s.words }, q)) : []
  const go = (id: SettingsPage) => { setQuery(""); app.setPage(id) }
  return <div className="page">
    <Heading title={t("Réglages", "Settings")} help={t("Chaque choix est enregistré tout de suite.", "Every choice is saved right away.")}>
      <Search value={query} onChange={setQuery} label={t("Chercher un réglage", "Search settings")} /></Heading>
    <div className="split">
      <nav aria-label={t("Réglages", "Settings")}>{SECTIONS.map((s) => <button type="button" key={s.id} aria-current={!q && s.id === app.page ? "page" : undefined} onClick={() => go(s.id)}><Icon name={ICONS[s.id]} size={16} /><span>{tx(s.label)}</span></button>)}</nav>
      <div className="settings-page">
        {q ? <>
          <p className="soft" aria-live="polite">{hits.length + pages.length ? t(`${hits.length + pages.length} résultat${hits.length + pages.length > 1 ? "s" : ""}`, `${hits.length + pages.length} result${hits.length + pages.length > 1 ? "s" : ""}`) : t("Aucun réglage trouvé. Essaie un autre mot, comme « micro » ou « budget ».", "No setting found. Try another word, such as “microphone” or “budget”.")}</p>
          {hits.length + pages.length > 0 && <div className="group">{pages.map((s) => <div className="setting" key={s.id}><div className="setting-text"><span className="label">{tx(s.label)}</span><p>{tx(s.help)}</p></div><Button onClick={() => go(s.id)}>{t("Ouvrir", "Open")}</Button></div>)}
          {hits.map((s) => { const idle = s.when && !s.when(app.get); return <div key={s.key}>{idle ? <div className="setting"><div className="setting-text"><span className="label">{tx(s.label)}</span><p>{t("Sans effet avec tes choix actuels.", "No effect with your current choices.")} {tx(s.help)}</p></div><Button onClick={() => go(s.section)}>{tx(SECTIONS.find((x) => x.id === s.section)!.label)}</Button></div> : <SettingRow id={s.key} app={app} />}</div> })}</div>}
        </> : <><h2>{tx(section.label)}</h2><p className="soft">{tx(section.help)}</p><Page id={app.page} app={app} /></>}
      </div>
    </div>
  </div>
}

function Page({ id, app }: { id: SettingsPage; app: App }) {
  const mine = SETTINGS.filter((s) => s.section === id && (!s.when || s.when(app.get)))
  const more = mine.filter((s) => s.advanced)
  return <>
    {id === "spending" && <Spent app={app} />}
    {id === "accounts" && <p className="prose">{t("Une fois relié, Claude ou Cowork peut agir sur ton Mac avec les mains de SkySurfing, sur ton abonnement. Une copie de leur fichier de réglages est gardée à côté.", "Once linked, Claude or Cowork can act on your Mac with SkySurfing's hands, on your subscription. A copy of their settings file is kept beside it.")}</p>}
    <div className="group">
      {mine.filter((s) => !s.advanced).map((s) => <SettingRow key={s.key} id={s.key} app={app} />)}
      {id === "voice" && <VoiceExtras app={app} />}
      {id === "brain" && <><Ollama app={app} /><Keys app={app} />{needsCloud(app.get) && <BrainCheck app={app} />}</>}
      {id === "permissions" && PERMISSIONS.map((p) => <PermissionRow key={p.kind} kind={p.kind} app={app} />)}
      {id === "accounts" && <Accounts app={app} />}
      {id === "app" && <About app={app} />}
    </div>
    {id === "app" && <p className="soft">SkySurfing {app.mac?.version}. {t("Logiciel libre, sous licence GPL-3.0.", "Free software, under the GPL-3.0 licence.")}</p>}
    {(more.length > 0 || id === "voice") && <details className="more"><summary>{t("Options avancées", "Advanced options")}<Icon name="chevron" size={16} className="chevron" /></summary><div className="group">{more.map((s) => <SettingRow key={s.key} id={s.key} app={app} />)}{id === "voice" && <WhisperRow app={app} />}</div></details>}
  </>
}

function Spent({ app }: { app: App }) {
  const s = app.backstage?.spending
  return <dl className="facts group"><div><dt>{t("Dépensé aujourd'hui", "Spent today")}</dt><dd className="num">{s ? usd(s.day) : "…"}</dd></div><div><dt>{t("Dépensé ce mois", "Spent this month")}</dt><dd className="num">{s ? usd(s.month) : "…"}</dd></div>
    {!!s?.unknown && <div><dt>{t("Appels au prix inconnu", "Calls with an unknown price")}</dt><dd className="num">{s.unknown}</dd></div>}</dl>
}

function VoiceExtras({ app }: { app: App }) {
  const v = app.backstage?.voice, handsFree = app.get("SKY_MODE") !== "ptt", french = app.get("SKY_LOCALE").startsWith("fr")
  return <>
    <div className="setting wide"><div className="setting-text"><span className="label">{t("Test du micro", "Microphone test")}</span><p>{t("Vérifie qu'il t'entend et te comprend.", "Check that it hears and understands you.")}</p></div><MicTest app={app} /></div>
    <div className="setting"><div className="setting-text"><span className="label">{t("Choix du micro", "Microphone choice")}</span><p>{t("Il prend celui choisi dans macOS.", "It uses the one chosen in macOS.")}</p></div><Button icon="external" onClick={() => app.permission("sound")}>{t("Réglages Son", "Sound settings")}</Button></div>
    <AnswerVoice app={app} />
    {v?.ear && french && handsFree && <div className="setting wide"><div className="setting-text"><span className="label">{t("Ma voix", "My voice")}</span><p>{v.print ? t("Il l'a apprise. Relis les phrases s'il te reconnaît mal.", "It has learnt it. Read the sentences again if it often misses you.") : t("Lis huit phrases pour qu'il apprenne ta voix.", "Read eight sentences so it learns your voice.")}</p></div>
      <ReadAloud app={app} />{v.print && <Confirm label={t("Oublier ma voix", "Forget my voice")} sure={t("Oublier", "Forget")} onConfirm={() => void app.forgetVoice()} />}</div>}
  </>
}

function WhisperRow({ app }: { app: App }) {
  const { mac, whisper: w } = app
  if (mac && !mac.whisperEngine) return null // this build has no engine to run it
  return <div className="setting"><div className="setting-text"><span className="label">{t("Modèle Whisper", "Whisper model")}</span><p>{t("180 Mo. Il reconnaît toutes les langues, sans rien envoyer.", "180 MB. It recognises any language and sends nothing.")}</p>{w.error && <p className="field-error" role="alert">{t("Le téléchargement s'est arrêté. Vérifie ta connexion, puis réessaie.", "The download stopped. Check your connection, then try again.")}</p>}</div>
    {mac?.whisperModel ? <State ok>{t("Installé", "Installed")}</State> : w.progress !== undefined ? <span className="row"><progress max={100} value={w.progress} aria-label={t("Téléchargement", "Download")} /><span className="num">{w.progress} %</span></span> : <Button icon="download" onClick={app.getWhisper}>{t("Installer", "Install")}</Button>}</div>
}

export function Ollama({ app }: { app: App }) {
  const [pull, setPull] = useState<"" | "busy" | "failed">("")
  const o = app.backstage?.ollama, mode = app.get("SKY_INTELLIGENCE_MODE")
  if (!o || !["local", "balanced", "economy"].includes(mode) || app.get("SKY_LOCAL_PROVIDER") !== "ollama") return null
  const good = o.models.filter((m) => m.ok)
  const [help, action] = !o.installed ? [t("Installe Ollama, une app gratuite, puis reviens ici.", "Install Ollama, a free app, then come back here."), <Button icon="external" onClick={() => app.link("https://ollama.com/download")}>{t("Obtenir Ollama", "Get Ollama")}</Button>]
    : !o.running ? [t("Ollama est installé mais fermé.", "Ollama is installed but closed."), <Button onClick={() => void app.openOllama()}>{t("Ouvrir Ollama", "Open Ollama")}</Button>]
    : !good.length ? [pull === "busy" ? t("Téléchargement en cours : quelques minutes, et quelques Go.", "Downloading: a few minutes, and a few GB.") : pull === "failed" ? t("Le téléchargement s'est arrêté. Vérifie ta connexion et la place libre, puis réessaie.", "The download stopped. Check your connection and free space, then try again.") : t(`Il manque un modèle. ${o.suggested ?? ""} convient à ton Mac.`, `A model is missing. ${o.suggested ?? ""} suits your Mac.`), <Button disabled={pull === "busy" || !o.suggested} onClick={async () => { setPull("busy"); setPull(await app.pullModel() ? "" : "failed") }}>{pull === "busy" ? t("Patiente…", "Please wait…") : t("Télécharger", "Download")}</Button>]
    : [good.map((m) => m.id).join(", "), <State ok>{t("Prêt", "Ready")}</State>]
  return <div className="setting"><div className="setting-text"><span className="label">{t("Ollama sur ce Mac", "Ollama on this Mac")}</span><p>{help}</p></div>{action}</div>
}

// The chosen provider's key, plus any other already kept: custom mode may use several.
function Keys({ app }: { app: App }) {
  const chosen = app.get("SKY_CLOUD_PROVIDER"), mode = app.get("SKY_INTELLIGENCE_MODE")
  const shown = (app.backstage?.providers ?? []).filter((p) => !p.local && (p.key || (p.id === chosen && !["native", "local"].includes(mode)) || (mode === "custom" && ["FAST", "SMART", "VISION"].some((x) => app.get(`SKY_CUSTOM_${x}`).includes(`${p.id}:`)))))
  return <>{shown.map((p) => <KeyField key={p.id} provider={p.id} app={app} />)}</>
}

function About({ app }: { app: App }) {
  return <>
    <div className="setting"><div className="setting-text"><span className="label">{t("Accueil des nouveaux venus", "Welcome tour")}</span><p>{t("Refais les étapes du début. Tes réglages restent.", "Go through the first steps again. Your settings stay.")}</p></div><Button onClick={() => app.step("hello")}>{t("Relancer", "Replay")}</Button></div>
    <div className="setting"><div className="setting-text"><span className="label">{t("Moteur", "Engine")}</span><p>{t("À relancer s'il se comporte bizarrement.", "Start it again if it behaves oddly.")}</p></div><Button icon="refresh" disabled={app.engine.state === "starting"} onClick={app.restart}>{t("Relancer", "Start again")}</Button></div>
    <div className="setting"><div className="setting-text"><span className="label">{t("Journaux", "Logs")}</span><p>{t("Ils contiennent tes ordres. Relis-les avant de les partager.", "They contain your orders. Read them before sharing.")}</p></div><Button onClick={app.logs}>{t("Ouvrir le dossier", "Open the folder")}</Button></div>
  </>
}
