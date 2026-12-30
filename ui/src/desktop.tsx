import { useEffect, useRef } from "react"
import { LOGO } from "./art"
import { ActionsPage } from "./desktop/actions"
import { useApp, type App } from "./desktop/app"
import { Ask } from "./desktop/ask"
import { Home } from "./desktop/home"
import { Icon, type IconName } from "./desktop/icons"
import { t } from "./desktop/i18n"
import { MemoryPage } from "./desktop/memory"
import { Button, Key, pttName } from "./desktop/parts"
import { Settings } from "./desktop/settings"
import type { ViewName } from "./desktop/types"
import { Activity, Help } from "./desktop/views"
import { WelcomeTour } from "./desktop/welcome"

export const NAV: { name: ViewName; icon: IconName; label: () => string }[] = [
  { name: "Home", icon: "home", label: () => t("Accueil", "Home") }, { name: "Actions", icon: "spark", label: () => t("Ce que je sais faire", "What I can do") },
  { name: "Memory", icon: "memory", label: () => t("Mémoire", "Memory") }, { name: "Activity", icon: "activity", label: () => t("Historique", "History") },
  { name: "Settings", icon: "settings", label: () => t("Réglages", "Settings") }, { name: "Help", icon: "help", label: () => t("Aide", "Help") },
]
const VIEWS = { Home, Actions: ActionsPage, Memory: MemoryPage, Activity, Settings, Help }

export function Desktop() {
  const app = useApp(), main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.scrollTo(0, 0) }, [app.view, app.page])
  const done = app.welcome?.done
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (done && e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); app.setAsk((old) => (old === null ? "" : null)) } }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [done, app.setAsk])
  if (!app.welcome) return null // Swift says within a moment which of the two to show
  const View = VIEWS[app.view]
  return <>
    {!done ? <WelcomeTour app={app} /> : <div className="shell">
      <div className="side">
        <div className="brand"><img src={LOGO} alt="" width={28} height={28} /><span>SkySurfing</span></div>
        <button type="button" className="ask-open" onClick={() => app.setAsk("")} aria-label={t("Demander ou chercher, Commande K", "Ask or search, Command K")}><Icon name="search" size={16} /><span>{t("Demander", "Ask")}</span><kbd>⌘K</kbd></button>
        <nav aria-label={t("Navigation", "Navigation")}>
          {NAV.map((n) => <button type="button" key={n.name} title={n.label()} aria-current={app.view === n.name ? "page" : undefined} onClick={() => app.setView(n.name)}><Icon name={n.icon} size={18} /><span>{n.label()}</span></button>)}
        </nav>
        <Status app={app} />
      </div>
      <main ref={main} tabIndex={-1} data-view={app.view}><View app={app} /></main>
      {app.stale && app.engine.state === "ready" && <div className="apply" role="status"><span>{t("Réglages enregistrés. Relance le moteur pour t'en servir.", "Settings saved. Start the engine again to use them.")}</span><Button kind="main" onClick={app.restart}>{t("Appliquer", "Apply")}</Button></div>}
      <Ask app={app} />
    </div>}
    <div className={`toast ${app.toast ? "show" : ""} ${app.toast?.bad ? "bad" : ""}`} role="status" aria-live="polite">{app.toast?.text}</div>
  </>
}

// Always in the corner: does it run, and how to talk to it.
function Status({ app }: { app: App }) {
  const { engine, permissions: p } = app, mode = app.get("SKY_MODE"), hears = p?.microphone === "granted" && p.speech === "granted"
  const [look, word] = engine.state === "ready" ? ["good", t("Prêt", "Ready")] : engine.state === "starting" ? ["wait", t("Il démarre…", "Starting…")] : ["bad", t("À l'arrêt", "Stopped")]
  return <div className="status" data-look={look} title={word}>
    <strong><i aria-hidden="true" />{word}</strong>
    {look === "bad" ? <Button onClick={app.restart}>{t("Relancer", "Start again")}</Button>
      : <p>{!hears ? t("Écris-lui, le micro est coupé", "Type to it, the microphone is off") : mode === "ptt" ? <>{t("Tiens", "Hold")} <Key>{pttName(app)}</Key></> : mode === "wake" ? t("Dis « Sky »", "Say “Sky”") : t("Il t'écoute tout le temps", "Always listening")}</p>}
  </div>
}
