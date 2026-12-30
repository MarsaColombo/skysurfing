import { useEffect, useRef, useState } from "react"
import { Horizon, Surfer } from "../surfer"
import { STARTERS } from "./abilities"
import type { App } from "./app"
import { Icon } from "./icons"
import { t, tx, usd } from "./i18n"
import { needsCloud } from "./issues"
import { Button, Key, Notice, pttName } from "./parts"
import { SETTINGS } from "./schema"
import { how, when } from "./views"

export function Home({ app }: { app: App }) {
  const [order, setOrder] = useState(""), input = useRef<HTMLInputElement>(null)
  useEffect(() => { void app.loadKept() }, []) // eslint-disable-line
  const { engine, hud, permissions: p } = app
  const ready = engine.state === "ready", mode = app.get("SKY_MODE"), ptt = mode === "ptt"
  const hears = p?.microphone === "granted" && p.speech === "granted"
  const busy = ["command", "fast", "agent"].includes(hud.state), listening = hud.state === "listening"
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (order.trim()) { app.run(order); setOrder("") } else input.current?.focus() }

  const title = engine.state === "failed" ? t("Il est à l'arrêt", "It has stopped") : !ready ? t("Il démarre…", "Starting…")
    : listening ? t("Il t'écoute", "Listening") : hud.state === "confirm" ? t("Il attend ta réponse", "It's waiting for your answer") : busy ? t("Il s'en occupe", "On it") : hud.state === "done" ? t("C'est fait", "Done") : hud.state === "error" ? t("Ça n'a pas marché", "That didn't work")
    : !hears ? t("Écris-lui un ordre", "Type it an order") : ptt ? <>{t("Tiens", "Hold")} <Key>{pttName(app)}</Key> {t("et parle", "and talk")}</> : mode === "wake" ? t("Dis « Sky », puis ton ordre", "Say “Sky”, then your order") : t("Parle, il écoute", "Talk, it's listening")
  const line = hud.text ? hud.text.split("\u001f")[0] : engine.state === "failed" ? t("Relance-le pour continuer.", "Start it again to go on.") : !ready ? t("Quelques secondes.", "A few seconds.") : ptt && hears ? t("Relâche pour envoyer. Dis « stop » pour tout arrêter.", "Let go to send. Say “stop” to stop everything.") : t("Dis ou écris « stop » pour tout arrêter.", "Say or type “stop” to stop everything.")
  const rest = app.issues.slice(2) // the gravest first, the others one click away

  return <>
    <section className="sky" data-mood={app.mood} aria-label={t("Donner un ordre", "Give an order")}>
      <Horizon />
      <div className="sky-in">
        <div className="sky-text"><h1>{title}</h1><p aria-live="polite">{line}</p></div>
        <form className="order" onSubmit={submit}>
          <input ref={input} value={order} disabled={!ready} onChange={(e) => setOrder(e.target.value)} autoComplete="off" spellCheck={false} aria-label={t("Écrire un ordre", "Type an order")} placeholder={t("Que veux-tu faire ?", "What do you want to do?")} />
          {ptt && hears && ready && !busy && <button type="button" className="round" aria-pressed={listening} aria-label={listening ? t("J'ai fini de parler", "I'm done talking") : t("Parler", "Talk")} title={listening ? t("J'ai fini", "I'm done") : t("Parler", "Talk")} onClick={() => app.listenNow(!listening)}><Icon name={listening ? "stop" : "mic"} size={18} /></button>}
          {busy ? <button type="button" className="round main" aria-label={t("Arrêter", "Stop")} title={t("Arrêter", "Stop")} onClick={() => app.run("stop")}><Icon name="stop" size={18} /></button>
            : <button type="submit" className="round main" disabled={!ready} aria-label={t("Envoyer", "Send")} title={t("Envoyer", "Send")}><Icon name="arrow" size={18} /></button>}
        </form>
        <ul className="chips">{STARTERS.slice(0, 3).map((s) => <li key={s.fr}><button type="button" disabled={!ready} onClick={() => app.run(tx(s))}>{tx(s)}</button></li>)}</ul>
        <Surfer mood={app.mood} />
      </div>
    </section>
    <div className="page">
      {app.issues.slice(0, 2).map((i) => <Notice key={i.id} issue={i} app={app} />)}
      {rest.length > 0 && <details className="more"><summary>{rest.length > 1 ? t(`${rest.length} autres points à régler`, `${rest.length} more things to fix`) : t("Un autre point à régler", "One more thing to fix")}<Icon name="chevron" size={16} className="chevron" /></summary>{rest.map((i) => <Notice key={i.id} issue={i} app={app} />)}</details>}
      <div className="two">
        <Recent app={app} ready={ready} />
        <div><Yours app={app} ready={ready} /><Today app={app} /></div>
      </div>
    </div>
  </>
}

function Recent({ app, ready }: { app: App; ready: boolean }) {
  const last = app.rows?.filter((r) => r.path !== "ignored" && r.path !== "stop").slice(0, 5)
  return <section><div className="title"><h2>{t("Derniers ordres", "Latest orders")}</h2>{!!last?.length && <Button kind="quiet" onClick={() => app.setView("Activity")}>{t("Tout voir", "See all")}</Button>}</div>
    <div className="group">{!last ? <p className="none">{t("Chargement…", "Loading…")}</p> : !last.length ? <p className="none">{t("Rien pour l'instant. Essaie un des ordres au-dessus.", "Nothing yet. Try one of the orders above.")}</p>
      : <ul className="recent">{last.map((r, i) => <li key={`${r.ts}-${i}`}><Icon name={r.ok ? "check" : "alert"} size={16} className={r.ok ? "good" : "bad"} />
        <div><p className="said">{r.text}</p><p className={r.ok ? "soft" : "field-error"}>{!r.ok ? r.error ?? t("Il n'a pas pu finir.", "It couldn't finish.") : r.path !== "fast" && r.result ? r.result : <span className="num">{[when(r.ts), how(r)].filter(Boolean).join(", ")}</span>}</p></div>
        <button type="button" className="icon-button" disabled={!ready} onClick={() => app.run(r.text)} title={r.ok ? t("Refaire", "Do it again") : t("Réessayer", "Try again")} aria-label={`${r.ok ? t("Refaire", "Do it again") : t("Réessayer", "Try again")} : ${r.text}`}><Icon name="refresh" size={16} /></button></li>)}</ul>}</div></section>
}

// What the user named, one click away. Nothing to show, nothing shown.
function Yours({ app, ready }: { app: App; ready: boolean }) {
  const k = app.kept
  const mine = k ? [...k.workspaces.map((w) => ({ name: w.name, icon: "window" as const, order: t(`ouvre mon espace ${w.name}`, `open my workspace ${w.name}`) })), ...k.recipes.map((r) => ({ name: r.name, icon: "play" as const, order: t(`lance la recette ${r.name}`, `run the recipe ${r.name}`) })), ...Object.keys(k.phrases).map((p) => ({ name: p, icon: "memory" as const, order: p }))].slice(0, 5) : []
  if (!mine.length) return null
  return <section><div className="title"><h2>{t("À toi", "Yours")}</h2><Button kind="quiet" onClick={() => app.setView("Memory")}>{t("Gérer", "Manage")}</Button></div>
    <ul className="group yours">{mine.map((m) => <li key={m.order}><button type="button" disabled={!ready} onClick={() => app.run(m.order)}><Icon name={m.icon} size={16} /><span>{m.name}</span><Icon name="arrow" size={16} /></button></li>)}</ul></section>
}

function Today({ app }: { app: App }) {
  const b = app.backstage, mode = SETTINGS.find((s) => s.key === "SKY_INTELLIGENCE_MODE")!.options!.find((o) => o.v === app.get("SKY_INTELLIGENCE_MODE")), limit = needsCloud(app.get) ? Number(app.get("SKY_BUDGET_DAY_USD")) : 0
  return <section><div className="title"><h2>{t("Aujourd'hui", "Today")}</h2></div><div className="group">
    <button type="button" className="fact" onClick={() => app.open("brain")}><span>{t("Cerveau", "Brain")}</span><strong>{mode ? tx(mode.label) : t("Pas encore choisi", "Not chosen yet")}</strong></button>
    <button type="button" className="fact" onClick={() => app.open("spending")}><span>{t("Dépensé", "Spent")}</span><strong className="num">{b ? usd(b.spending.day) : "…"}{limit > 0 && ` ${t("sur", "of")} ${usd(limit)}`}</strong>
      {limit > 0 && b && <progress max={limit} value={Math.min(limit, b.spending.day)} data-full={b.spending.day >= limit || undefined} aria-hidden="true" />}</button>
  </div></section>
}
