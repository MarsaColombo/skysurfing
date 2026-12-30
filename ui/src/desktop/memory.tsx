// "Mémoire": what the user taught or named, and what SkySurfing learnt about them. All of it can be read and removed here.
import { useEffect, useState } from "react"
import type { App } from "./app"
import { t } from "./i18n"
import { Button, Confirm } from "./parts"
import { plain } from "./schema"
import { Heading } from "./views"

export function MemoryPage({ app }: { app: App }) {
  const k = app.kept, ready = app.engine.state === "ready"
  useEffect(() => { void app.loadKept() }, []) // eslint-disable-line
  const run = (order: string) => { app.run(order); app.setView("Home") }
  const forget = (kind: "phrase" | "workspace" | "recipe", name: string) => <Confirm quiet label={t("Oublier", "Forget")} sure={t(`Oublier « ${name} »`, `Forget “${name}”`)} onConfirm={() => void app.forget(kind, name)} />
  return <div className="page narrow">
    <Heading title={t("Mémoire", "Memory")} help={t("Ce que tu lui as appris, et ce qu'il a retenu de toi. Tout reste sur ce Mac.", "What you taught it, and what it remembers about you. It all stays on this Mac.")} />
    {!k ? <p className="soft">{t("Chargement…", "Loading…")}</p> : <>
      <section><h2>{t("Tes phrases", "Your phrases")}</h2><p className="soft">{t("Une phrase à toi pour un ou plusieurs ordres.", "A phrase of yours for one or more orders.")}</p>
        <div className="group">
          {Object.entries(k.phrases).map(([said, does]) => <div className="setting" key={said}><div className="setting-text"><strong>« {said} »</strong><p>{does}</p></div>{forget("phrase", said)}</div>)}
          <Teach app={app} />
        </div></section>
      <section><h2>{t("Tes espaces de travail", "Your workspaces")}</h2><p className="soft">{t("Les apps, les fenêtres et les pages, remises comme elles étaient.", "The apps, windows and pages, put back as they were.")}</p>
        <div className="group">{k.workspaces.length ? k.workspaces.map((w) => <div className="setting" key={w.name}><div className="setting-text"><strong>{w.name}</strong><p>{w.apps.join(", ")}</p></div><span className="row"><Button disabled={!ready} onClick={() => run(t(`ouvre mon espace ${w.name}`, `open my workspace ${w.name}`))}>{t("Ouvrir", "Open")}</Button>{forget("workspace", w.name)}</span></div>)
          : <p className="none">{t("Range tes fenêtres, puis dis « Enregistre cet espace sous le nom projet lancement ».", "Arrange your windows, then say “Save this workspace as product launch”.")}</p>}</div></section>
      <section><h2>{t("Tes recettes", "Your recipes")}</h2><p className="soft">{t("Une suite d'actions réussie, refaite d'un mot.", "A run of actions that worked, done again in a word.")}</p>
        <div className="group">{k.recipes.length ? k.recipes.map((r) => <div className="setting" key={r.name}><div className="setting-text"><strong>{r.name}</strong><p className="num">{r.steps > 1 ? t(`${r.steps} actions`, `${r.steps} actions`) : t("1 action", "1 action")}</p></div><span className="row"><Button disabled={!ready} onClick={() => run(t(`lance la recette ${r.name}`, `run the recipe ${r.name}`))}>{t("Lancer", "Run")}</Button>{forget("recipe", r.name)}</span></div>)
          : <p className="none">{t("Après un ordre réussi, dis « Enregistre ça comme mode travail ».", "After an order that worked, say “Save that as work mode”.")}</p>}</div></section>
      <About app={app} stored={k.memory} />
    </>}
  </div>
}

function Teach({ app }: { app: App }) {
  const [said, setSaid] = useState(""), [does, setDoes] = useState(""), [error, setError] = useState("")
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!said.trim() || !does.trim()) return setError(t("Remplis les deux cases.", "Fill in both fields."))
    if (plain(said).trim() === plain(does).trim()) return setError(t("Les deux phrases sont les mêmes.", "Both phrases are the same."))
    if (await app.teach(said.trim(), does.trim())) { setSaid(""); setDoes(""); setError("") } else setError(t("Raccourcis la phrase, puis réessaie : 60 lettres au plus.", "Shorten the phrase, then try again: 60 letters at most."))
  }
  return <form className="teach" onSubmit={add}>
    <label><span>{t("Quand je dis", "When I say")}</span><input value={said} maxLength={60} onChange={(e) => setSaid(e.target.value)} placeholder={t("bonne nuit", "good night")} /></label>
    <label><span>{t("Tu fais", "You do")}</span><input value={does} maxLength={500} onChange={(e) => setDoes(e.target.value)} placeholder={t("coupe le son et éteins l'écran", "mute and turn the screen off")} /></label>
    <Button type="submit" icon="plus">{t("Ajouter", "Add")}</Button>
    {error && <p className="field-error" role="alert">{error}</p>}
  </form>
}

function About({ app, stored }: { app: App; stored: string }) {
  const [text, setText] = useState(stored)
  useEffect(() => { setText(stored) }, [stored])
  const dirty = text.trim() !== stored.trim()
  return <section><h2><label htmlFor="memory">{t("Ce qu'il sait de toi", "What it knows about you")}</label></h2><p className="soft">{t("Tes préférences et tes consignes, une par ligne. Il les relit avant de réfléchir.", "Your preferences and instructions, one per line. It reads them before thinking.")}</p>
    <textarea id="memory" rows={Math.min(14, Math.max(5, text.split("\n").length + 1))} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Réponds en phrases courtes.\nMes factures vont dans Documents, Factures.", "Answer in short sentences.\nMy invoices go in Documents, Invoices.")} />
    <div className="row"><Button kind={dirty ? "main" : "plain"} disabled={!dirty} onClick={() => void app.saveMemory(text)}>{t("Enregistrer", "Save")}</Button>
      {dirty ? <Button kind="quiet" onClick={() => setText(stored)}>{t("Annuler", "Cancel")}</Button> : stored && <Confirm quiet label={t("Tout oublier", "Forget everything")} sure={t("Oublier tout ce qu'il sait", "Forget all it knows")} onConfirm={() => void app.saveMemory("")} />}</div>
  </section>
}
