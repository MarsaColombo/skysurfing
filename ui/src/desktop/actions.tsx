// "Ce que je sais faire": every action, by family, with the words to say. Read from abilities.ts, which the tests check.
import { useState } from "react"
import { ABILITIES } from "./abilities"
import type { App } from "./app"
import { Icon, type IconName } from "./icons"
import { t, tx } from "./i18n"
import { Button, Search } from "./parts"
import { found } from "./schema"
import { Heading } from "./views"

const ICONS: Record<string, IconName> = { voir: "eye", apps: "window", pointeur: "pointer", texte: "text", fichiers: "folder", ecran: "sun", reglages: "sliders", temps: "clock", web: "globe", apprendre: "memory" }

export function ActionsPage({ app }: { app: App }) {
  const [query, setQuery] = useState(""), [family, setFamily] = useState("")
  const q = query.trim(), all = ABILITIES.reduce((n, f) => n + f.items.length, 0)
  const shown = ABILITIES.filter((f) => q || !family || f.id === family).map((f) => ({ ...f, items: q ? f.items.filter((i) => found([i.what.fr, i.what.en, i.say.fr, i.say.en, f.title.fr, f.title.en].join(" "), q)) : f.items })).filter((f) => f.items.length)
  const pick = (id: string) => { setFamily(id); setQuery("") }
  return <div className="page">
    <Heading title={t("Ce que je sais faire", "What I can do")} help={t("Dis-le avec tes mots : ces phrases ne sont que des exemples.", "Say it your own way: these sentences are only examples.")}><Search value={query} onChange={setQuery} label={t("Chercher une action", "Search actions")} /></Heading>
    <div className="split">
      <nav aria-label={t("Familles d'actions", "Families of actions")}>
        <button type="button" aria-current={!q && !family ? "true" : undefined} onClick={() => pick("")}><Icon name="spark" size={16} /><span>{t("Tout", "Everything")}</span><small className="num">{all}</small></button>
        {ABILITIES.map((f) => <button type="button" key={f.id} aria-current={!q && family === f.id ? "true" : undefined} onClick={() => pick(f.id)}><Icon name={ICONS[f.id]} size={16} /><span>{tx(f.title)}</span><small className="num">{f.items.length}</small></button>)}
      </nav>
      <div>
        <p className="legend"><span><Icon name="bolt" size={14} />{t("Immédiat et gratuit", "Instant and free")}</span><span><Icon name="spark" size={14} />{t("Demande un cerveau", "Needs a brain")}</span></p>
        {shown.map((f) => <section key={f.id}><h2>{tx(f.title)}</h2><ul className="group acts">{f.items.map((i) => <li key={tx(i.say)}><button type="button" onClick={() => app.setAsk(tx(i.say))} aria-label={t(`Essayer : ${tx(i.say)}`, `Try: ${tx(i.say)}`)}>
          <Icon name={i.free ? "bolt" : "spark"} size={16} className={i.free ? "free" : ""} /><span><strong>{tx(i.what)}</strong><q>{tx(i.say)}</q></span><Icon name="arrow" size={16} /></button></li>)}</ul></section>)}
        {!shown.length && <div className="empty"><h2>{t("Pas dans les exemples", "Not among the examples")}</h2><p>{t("Demande-le-lui quand même : il sait aussi se servir des menus et des boutons de n'importe quelle app.", "Ask it anyway: it can also use the menus and buttons of any app.")}</p><Button kind="main" onClick={() => app.setAsk(q)}>{t("Lui demander", "Ask it")}</Button></div>}
      </div>
    </div>
  </div>
}
