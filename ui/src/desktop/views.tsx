// History and help.
import { useMemo, useState } from "react"
import type { App } from "./app"
import { Icon } from "./icons"
import { isFrench, t, usd } from "./i18n"
import { Button, Combo, Confirm, Key, pttName, Search } from "./parts"
import type { Audit } from "./types"

export const ms = (n: number) => (n < 1000 ? `${Math.round(n)} ms` : `${new Intl.NumberFormat(isFrench() ? "fr-FR" : "en-US", { maximumFractionDigits: 1 }).format(n / 1000)} s`)
export function when(ts: string): string {
  const d = new Date(ts), min = Math.round((Date.now() - d.getTime()) / 60_000), day = d.toDateString() === new Date().toDateString()
  const f = new Intl.RelativeTimeFormat(isFrench() ? "fr" : "en", { numeric: "auto" })
  return min < 1 ? t("à l'instant", "just now") : min < 60 ? f.format(-min, "minute") : day ? f.format(-Math.round(min / 60), "hour") : d.toLocaleString(isFrench() ? "fr-FR" : "en-US", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
}
export function how(r: Audit): string {
  if (r.path === "ignored") return t("pas pris pour un ordre", "not taken as an order")
  const time = r.t?.actionsDoneMs !== undefined ? t(`en ${ms(r.t.actionsDoneMs)}`, `in ${ms(r.t.actionsDoneMs)}`) : ""
  return [time, r.costUsd ? usd(r.costUsd) : r.path === "fast" ? t("gratuit", "free") : ""].filter(Boolean).join(", ")
}
export const Heading = ({ title, help, children }: { title: string; help: string; children?: React.ReactNode }) => <header className="heading"><div><h1>{title}</h1><p>{help}</p></div>{children}</header>

const FILTERS = [["all", () => t("Tous", "All")], ["failed", () => t("Ratés", "Failed")], ["paid", () => t("Payants", "Paid")]] as const
function dayOf(ts: string): string {
  const d = new Date(ts), today = new Date(), days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000)
  return days === 0 ? t("Aujourd'hui", "Today") : days === 1 ? t("Hier", "Yesterday") : d.toLocaleDateString(isFrench() ? "fr-FR" : "en-US", { weekday: "long", day: "numeric", month: "long" })
}

export function Activity({ app }: { app: App }) {
  const [query, setQuery] = useState(""), [only, setOnly] = useState<"all" | "failed" | "paid">("all")
  const days = useMemo(() => {
    const out: [string, Audit[]][] = []
    for (const r of app.rows ?? []) {
      if (only === "failed" ? r.ok : only === "paid" ? !r.costUsd : false) continue
      if (!`${r.text} ${r.result ?? ""} ${r.error ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())) continue
      const day = dayOf(r.ts)
      if (out.at(-1)?.[0] === day) out.at(-1)![1].push(r); else out.push([day, [r]])
    }
    return out
  }, [app.rows, query, only, isFrench()])
  const ready = app.engine.state === "ready", any = !!app.rows?.length
  return <div className="page narrow">
    <Heading title={t("Historique", "History")} help={t("Tes 200 derniers ordres, gardés sur ce Mac.", "Your last 200 orders, kept on this Mac.")}>{any && <Search value={query} onChange={setQuery} label={t("Chercher un ordre", "Search orders")} />}</Heading>
    {any && <div className="tools"><div className="segments" role="radiogroup" aria-label={t("Filtrer", "Filter")}>{FILTERS.map(([v, label]) => <label key={v}><input type="radio" name="only" checked={only === v} onChange={() => setOnly(v)} /><span>{label()}</span></label>)}</div>
      <Confirm quiet label={t("Tout effacer", "Clear all")} sure={t("Effacer l'historique", "Clear the history")} onConfirm={() => void app.clearHistory()} /></div>}
    {!app.rows ? <p className="soft">{t("Chargement…", "Loading…")}</p>
      : !any ? <div className="empty"><h2>{t("Rien pour l'instant", "Nothing yet")}</h2><p>{t("Chaque ordre s'affichera ici avec son résultat, sa durée et son prix.", "Each order will show here with its result, time and price.")}</p><Button kind="main" onClick={() => app.setView("Actions")}>{t("Voir ce qu'il sait faire", "See what it can do")}</Button></div>
      : !days.length ? <div className="empty"><h2>{t("Aucun ordre trouvé", "No order found")}</h2><Button onClick={() => { setQuery(""); setOnly("all") }}>{t("Tout afficher", "Show all")}</Button></div>
      : days.map(([day, rows]) => <section key={day}><h2>{day}</h2><ul className="group history">{rows.map((r, i) => <li key={`${r.ts}-${i}`}><details><summary><Icon name={r.path === "ignored" ? "mic" : r.ok ? "check" : "alert"} size={16} className={r.path === "ignored" ? "soft" : r.ok ? "good" : "bad"} /><span className="said">{r.text}</span><span className="soft num">{when(r.ts)}</span><Icon name="chevron" size={16} className="chevron" /></summary>
        <div className="detail">
          <p className={r.ok ? "" : "field-error"}>{((r.ok ? r.result : r.error) ?? (r.path === "ignored" ? t("Entendu, mais ce n'était pas un ordre.", "Heard, but it wasn't an order.") : t("Aucun détail.", "No details.")))}</p>
          <p className="soft num">{[how(r), r.model].filter(Boolean).join(", ")}</p>
          {!!r.steps?.length && <ol>{r.steps.map((s, n) => <li key={n}><code>{s.action}</code> {s.target} <span className="soft num">{ms(s.ms)}</span>{s.error && <span className="field-error"> {s.error}</span>}</li>)}</ol>}
          <Button icon="refresh" disabled={!ready} onClick={() => { app.run(r.text); app.setView("Home") }}>{r.ok ? t("Refaire", "Do it again") : t("Réessayer", "Try again")}</Button>
        </div></details></li>)}</ul></section>)}
  </div>
}

export function Help({ app }: { app: App }) {
  const Q = ({ q, children }: { q: string; children: React.ReactNode }) => <details className="question"><summary>{q}<Icon name="chevron" size={16} className="chevron" /></summary><div>{children}</div></details>
  return <div className="page narrow"><Heading title={t("Aide", "Help")} help={t("Les gestes à connaître, et quoi faire quand ça coince.", "The moves to know, and what to do when it gets stuck.")} />
    <dl className="facts group">
      <div><dt>{t("Lui parler", "Talk to it")}</dt><dd>{app.get("SKY_MODE") === "ptt" ? <Key>{pttName(app)}</Key> : app.get("SKY_MODE") === "wake" ? t("« Sky, … »", "“Sky, …”") : t("Parle, il écoute", "Just talk")}</dd></div>
      <div><dt>{t("Tout arrêter", "Stop everything")}</dt><dd>{app.get("SKY_STOP_KEY") === "off" ? t("Dis « stop »", "Say “stop”") : <Combo combo={app.get("SKY_STOP_KEY")} />}</dd></div>
      <div><dt>{t("Répondre à une question", "Answer a question")}</dt><dd>{t("Dis « oui » ou « non »", "Say “yes” or “no”")}</dd></div>
      <div><dt>{t("Demander ou chercher", "Ask or search")}</dt><dd><Key>⌘K</Key></dd></div>
    </dl>
    <h2>{t("Quand ça coince", "When it gets stuck")}</h2>
    <div className="group">
      <Q q={t("Il ne m'entend pas", "It doesn't hear me")}><p>{t("Teste le micro : tu verras le niveau du son et tes mots.", "Test the microphone: you will see the sound level and your words.")}</p><Button onClick={() => app.open("voice")}>{t("Ouvrir Voix et langue", "Open Voice and language")}</Button></Q>
      <Q q={t("Il comprend, mais ne fait rien", "It understands but does nothing")}><p>{t("L'Accessibilité est sans doute coupée. Après une mise à jour, retire SkySurfing de la liste de macOS puis ajoute-le de nouveau.", "Accessibility is probably off. After an update, remove SkySurfing from the macOS list, then add it again.")}</p><Button onClick={() => app.open("permissions")}>{t("Voir les autorisations", "See permissions")}</Button></Q>
      <Q q={t("Il comprend mal un nom", "It gets a name wrong")}><p>{t("Ajoute ce nom aux mots à reconnaître.", "Add the name to the words to recognise.")}</p><Button onClick={() => app.open("voice")}>{t("Ajouter un mot", "Add a word")}</Button></Q>
      <Q q={t("Il a oublié, ou retenu une erreur", "It forgot, or remembers something wrong")}><p>{t("Lis et corrige ce qu'il a retenu.", "Read and correct what it remembers.")}</p><Button onClick={() => app.setView("Memory")}>{t("Ouvrir Mémoire", "Open Memory")}</Button></Q>
      <Q q={t("Qu'est-ce qui sort de mon Mac ?", "What leaves my Mac?")}><p>{t("Rien pour les ordres simples, sauf les sites que tu ouvres. Avec un cerveau cloud : tes mots, l'app au premier plan, le titre de tes onglets, et le texte de la page si l'ordre en a besoin.", "Nothing for simple orders, except the sites you open. With a cloud brain: your words, the front app, your tab titles, and the page's text if the order needs it.")}</p><Button onClick={() => app.open("privacy")}>{t("Régler la confidentialité", "Set privacy")}</Button></Q>
      <Q q={t("Va-t-il envoyer ou supprimer sans me demander ?", "Will it send or delete without asking?")}><p>{t("Si tu le demandes clairement, comme « supprime ce fichier », il le fait. Si c'est lui qui en a besoin pour finir, il te demande d'abord. Il ne paie jamais. Garde un œil sur lui : un bouton mal nommé peut lui échapper.", "If you ask for it clearly, such as “delete this file”, it does it. If it is the one needing it to finish, it asks you first. It never pays. Keep an eye on it: a badly named button can escape it.")}</p></Q>
      <Q q={t("Pourquoi mon abonnement Claude ne suffit-il pas ?", "Why isn't my Claude subscription enough?")}><p>{t("Anthropic réserve l'abonnement à ses propres apps. Pour t'en servir, relie l'app Claude : elle emprunte les mains de SkySurfing. Pour que SkySurfing réfléchisse seul, il se paie en crédits de la Console Claude : les abonnements Max, Ultra et Team en incluent chaque mois, à activer dans Facturation, sur claude.ai.", "Anthropic keeps the subscription for its own apps. To use it, link the Claude app: it borrows SkySurfing's hands. For SkySurfing to think by itself, it is paid with Claude Console credits: Max, Ultra and Team plans include some every month, to claim under Billing on claude.ai.")}</p><Button onClick={() => app.open("accounts")}>{t("Relier Claude", "Link Claude")}</Button></Q>
    </div>
    <div className="row"><Button disabled={app.engine.state !== "ready"} onClick={() => app.run("show me the tutorial")}>{t("Voir la visite à l'écran", "See the tour on screen")}</Button><Button onClick={() => app.step("hello")}>{t("Relancer l'accueil", "Replay the welcome")}</Button><Button kind="quiet" onClick={app.logs}>{t("Ouvrir les journaux", "Open the logs")}</Button></div></div>
}
