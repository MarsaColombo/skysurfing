// The order bar (Command-K): one field to give an order, or to find an action, a setting, a page or something of yours.
// Picking an example writes it in the field: it leaves only on the next Return, since some examples empty the trash.
import { useEffect, useRef, useState } from "react"
import { NAV } from "../desktop"
import { ABILITIES, STARTERS } from "./abilities"
import type { App } from "./app"
import { Icon, type IconName } from "./icons"
import { t, tx } from "./i18n"
import { found, SECTIONS, SETTINGS } from "./schema"

type Item = { icon: IconName; title: string; note?: string; run: () => void; stay?: boolean }
const openSpace = (name: string) => t(`ouvre mon espace ${name}`, `open my workspace ${name}`), playRecipe = (name: string) => t(`lance la recette ${name}`, `run the recipe ${name}`)

export function Ask({ app }: { app: App }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null)
  const [q, setQ] = useState(""), [at, setAt] = useState(0)
  const open = app.ask !== null
  useEffect(() => {
    if (!open) { box.current?.close(); return }
    setQ(app.ask!); setAt(0)
    if (!box.current?.open) box.current?.showModal()
    input.current?.focus()
  }, [app.ask])
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }) }, [at, q])

  const words = q.trim(), ready = app.engine.state === "ready", close = () => app.setAsk(null)
  const write = (s: string) => { setQ(s); setAt(0); input.current?.focus() }
  const has = (...s: string[]) => words.length > 1 && found(s.join(" "), words)
  const groups: [string, Item[]][] = !open ? [] : [
    ["", words ? [{ icon: "send", title: ready ? words : t("Il n'est pas encore prêt", "It isn't ready yet"), note: ready ? t("Donner cet ordre", "Give this order") : undefined, run: () => { if (ready) { app.run(words); app.setView("Home") } } }] : []],
    [t("À toi", "Yours"), [
      ...Object.entries(app.kept?.phrases ?? {}).filter(([k, v]) => has(k, v)).map(([k, v]): Item => ({ icon: "memory", title: k, note: v, run: () => write(k), stay: true })),
      ...(app.kept?.workspaces ?? []).filter((w) => has(w.name, ...w.apps)).map((w): Item => ({ icon: "window", title: w.name, note: w.apps.join(", "), run: () => write(openSpace(w.name)), stay: true })),
      ...(app.kept?.recipes ?? []).filter((r) => has(r.name)).map((r): Item => ({ icon: "play", title: r.name, note: t("Recette", "Recipe"), run: () => write(playRecipe(r.name)), stay: true })),
    ].slice(0, 5)],
    [words ? "Actions" : t("Pour commencer", "To begin with"), words
      ? ABILITIES.flatMap((f) => f.items).filter((i) => tx(i.say) !== words && has(tx(i.say), tx(i.what))).slice(0, 7).map((i): Item => ({ icon: i.free ? "bolt" : "spark", title: tx(i.say), note: tx(i.what), run: () => write(tx(i.say)), stay: true }))
      : STARTERS.map((s): Item => ({ icon: "bolt", title: tx(s), run: () => write(tx(s)), stay: true }))],
    [t("Réglages", "Settings"), [
      ...SECTIONS.filter((s) => has(s.label.fr, s.label.en, s.words ?? "")).map((s): Item => ({ icon: "settings", title: tx(s.label), note: tx(s.help), run: () => app.open(s.id) })),
      ...SETTINGS.filter((s) => (!s.when || s.when(app.get)) && has(s.label.fr, s.label.en, s.words ?? "")).map((s): Item => ({ icon: "settings", title: tx(s.label), note: tx(SECTIONS.find((x) => x.id === s.section)!.label), run: () => app.open(s.section) })),
    ].slice(0, 5)],
    ["Pages", NAV.filter((n) => !words || has(n.label())).map((n): Item => ({ icon: n.icon, title: n.label(), run: () => app.setView(n.name) }))],
  ]
  const items = groups.flatMap(([, l]) => l), picked = Math.min(at, items.length - 1)
  const go = (i?: Item) => { if (!i) return; i.run(); if (!i.stay) close() }
  const key = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
    if (step && items.length) { e.preventDefault(); setAt((picked + step + items.length) % items.length) }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); go(items[picked]) }
  }
  let n = -1
  return <dialog className="ask" ref={box} aria-label={t("Demander ou chercher", "Ask or search")} onClose={close} onClick={(e) => { if (e.target === box.current) close() }}>
    <div className="ask-field"><Icon name="search" size={18} /><input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={key} role="combobox" aria-expanded="true" aria-controls="ask-list" aria-activedescendant={items.length ? `ask-${picked}` : undefined}
      autoComplete="off" spellCheck={false} aria-label={t("Ton ordre, ou ce que tu cherches", "Your order, or what you're looking for")} placeholder={t("Donne un ordre, ou cherche une action, un réglage…", "Give an order, or look for an action, a setting…")} /><kbd>{t("Échap", "Esc")}</kbd></div>
    <ul id="ask-list" role="listbox" ref={list} aria-label={t("Résultats", "Results")}>{groups.filter(([, l]) => l.length).map(([title, l]) => <li role="group" aria-label={title || undefined} key={title}>{title && <span className="ask-title" aria-hidden="true">{title}</span>}
      <ul role="presentation">{l.map((i) => { const me = ++n; return <li role="option" id={`ask-${me}`} key={`${i.title}-${me}`} aria-selected={me === picked} onPointerMove={() => { if (me !== at) setAt(me) }} onClick={() => go(i)}><Icon name={i.icon} size={16} /><span>{i.title}</span>{i.note && <small>{i.note}</small>}</li> })}</ul></li>)}</ul>
  </dialog>
}
