// Everything SkySurfing draws on screen: the island (what it heard, what it's doing, the result),
// ghost cursors on the elements it touches, and boxes around what it found.
// skyd drives it through window.sky.* ; coordinates are screen points, top-left origin.
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { DynamicContainer, DynamicIsland, damping, stiffness, type Halo, type IslandSize } from "./dynamic-island"
import { Sketches, type Drawing, type Mark } from "./sketch"
import { CursorSvg } from "./cursor"

type Phase = "idle" | "listening" | "thinking" | "acting" | "done" | "error" | "confirm" | "speaking"
type Island = { phase: Phase; title: string; text: string; steps: string[]; hint: string; seq: number; both?: boolean }
type Ghost = { name: string; x: number; y: number; label: string; color: string; seq: number }
type Box = { id: number; x: number; y: number; w: number; h: number; label: string }

// Ocean blues in every state; only a result, a question and an error leave them, for their one accent.
const SEA: Halo["colors"] = ["#41c2f6", "#2994d6", "#ffffff"]
const HALO: Record<Phase, Halo> = {
  idle: { colors: SEA, speed: 4, strength: 0 },
  listening: { colors: SEA, speed: 2.8, strength: 0.75 },
  thinking: { colors: SEA, speed: 2.2, strength: 0.9 },
  acting: { colors: SEA, speed: 3, strength: 0.9 },
  done: { colors: ["#6fd6b0", "#41c2f6", "#ffffff"], speed: 5, strength: 0.6 },
  error: { colors: ["#ff9d94", "#b3322b", "#ff9d94"], speed: 4, strength: 0.7 },
  speaking: { colors: SEA, speed: 2.4, strength: 0.8 },
  confirm: { colors: ["#f2c265", "#41c2f6", "#ffffff"], speed: 3, strength: 0.9 },
}
const LONG = 60 // characters: past this a result is shown in full on several lines

// The island speaks the user's language: SkySurfing sends it at the start ("lang"). Everything else it shows comes already written.
const EN = { listening: "Listening", ahead: "go ahead", yesNo: "Yes or no?", thinking: "Thinking", acting: "On it", both: "Doing both at once", yes: "Yes", no: "No", say: "say it", release: "release $1 to send" }
const FR: typeof EN = { listening: "Je t'écoute", ahead: "vas-y", yesNo: "Oui ou non ?", thinking: "Je réfléchis", acting: "Je m'en occupe", both: "Je fais les deux à la fois", yes: "Oui", no: "Non", say: "dis-le", release: "relâche $1 pour envoyer" }
let T = EN

declare global { interface Window { sky: Record<string, (a: any) => void> } }

export function Overlay() {
  const [island, setIsland] = useState<Island>({ phase: "idle", title: "", text: "", steps: [], hint: "", seq: 0 })
  const [awake, setAwake] = useState(false)
  const [working, setWorking] = useState("") // what Claude or Cowork is doing meanwhile
  const [level, setLevel] = useState<number[]>([0, 0, 0, 0, 0])
  const [ghosts, setGhosts] = useState<Record<string, Ghost>>({})
  const [boxes, setBoxes] = useState<Box[]>([])
  const hide = useRef<number>(0)
  const boxId = useRef(0)
  const [numbers, setNumbers] = useState<Pick<Box, "x" | "y" | "w" | "h">[]>([])
  const numbersGone = useRef<number>(0)
  const [drawings, setDrawings] = useState<Drawing[]>([])

  useEffect(() => {
    const later = (ms: number) => { clearTimeout(hide.current); hide.current = window.setTimeout(() => setIsland((s) => ({ ...s, phase: "idle", seq: s.seq + 1 })), ms) }
    window.sky = {
      // text + state as sent by SkySurfing: listening, command, fast, agent, confirm, done, error
      hud({ text = "", state = "" }: { text?: string; state?: string }) {
        if (state === "awake" || state === "asleep") { setAwake(state === "awake"); return }
        if (state === "lang") { T = text.startsWith("fr") ? FR : EN; return }
        if (state === "working") { setWorking(text); return }
        // done while you were still speaking: shown under your words
        if (state === "ahead") { if (text) setIsland((s) => (s.phase === "listening" ? { ...s, steps: [...s.steps, text] } : s)); return }
        if (state === "silent") { setIsland((s) => { if (s.phase === "speaking") later(1200); return s }); return }
        clearTimeout(hide.current)
        setIsland((s) => {
          const open = s.phase === "thinking" || s.phase === "acting" || s.phase === "confirm"
          const seq = s.seq + 1
          switch (state) {
            case "listening": {
              later(8000)
              const waiting = /^(Listening|Answer: yes or no)/.test(text)
              return { phase: "listening", title: "", steps: s.phase === "listening" && !waiting ? s.steps : [], text: waiting ? "" : text, hint: waiting ? text : "", seq: s.phase === "listening" ? s.seq : seq }
            }
            case "command": return { phase: "thinking", title: text, text: "", steps: [], hint: "", seq, both: false }
            case "fast": return { phase: "acting", title: text, text: "", steps: [text], hint: "", seq }
            // steps aren't shown (the island stays human); helpers working at once are
            case "agent": return { ...s, phase: "acting", title: s.title || text, both: s.both || /^Splitting| · /.test(text), steps: [], seq: s.phase === "acting" ? s.seq : seq }
            // said aloud: shown until SkySurfing stops talking. A question keeps its own look, with its answers.
            case "speaking": if (s.phase === "confirm") return s; later(60000); return { ...s, phase: "speaking", title: "", text, seq }
            case "confirm": return { ...s, phase: "confirm", text, seq }
            case "error": later(4500); return { ...s, phase: "error", title: open ? s.title : "", text, seq }
            default: {
              // done: the result, or the answer to a question; longer text stays up longer
              later(Math.min(9000, 2200 + text.length * 45))
              const title = open && s.title !== text ? s.title : ""
              return { ...s, phase: "done", title, text, seq }
            }
          }
        })
      },
      level(v: number) { setLevel((l) => [...l.slice(1), Math.min(1, Math.sqrt(v) * 2.2)]) },
      ghost(g: Omit<Ghost, "seq">) {
        setGhosts((all) => ({ ...all, [g.name]: { ...g, seq: (all[g.name]?.seq ?? 0) + 1 } }))
        const name = g.name
        window.setTimeout(() => setGhosts((all) => (all[name] && Date.now() - lastMove[name] >= 2900 ? (({ [name]: _, ...rest }) => rest)(all) : all)), 3000)
        lastMove[name] = Date.now()
      },
      // { items: Mark[], ttl?: ms, clear?: true }: draws on top of everything, fades after ttl (default 15 s)
      draw({ items = [], ttl = 15000, clear = false }: { items?: Mark[]; ttl?: number; clear?: boolean }) {
        const id = ++boxId.current
        setDrawings((all) => [...(clear ? [] : all), ...(items.length ? [{ id, marks: items }] : [])])
        if (items.length) window.setTimeout(() => setDrawings((all) => all.filter((x) => x.id !== id)), Math.max(6000, Math.min(ttl, 120000)))
      },
      // a number on everything that can be pressed, until one is said (or a minute passes)
      numbers({ items }: { items: Pick<Box, "x" | "y" | "w" | "h">[] }) {
        clearTimeout(numbersGone.current)
        setNumbers(items)
        if (items.length) numbersGone.current = window.setTimeout(() => setNumbers([]), 60000)
      },
      highlight(b: Omit<Box, "id">) {
        const id = ++boxId.current
        // a link and the text inside it are the same thing on screen: one box, one label
        const overlap = (o: Box) => {
          const w = Math.max(0, Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x)), h = Math.max(0, Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y))
          return (w * h) / Math.max(1, Math.min(o.w * o.h, b.w * b.h))
        }
        setBoxes((all) => all.some((o) => overlap(o) > 0.6) ? all : [...all, { ...b, id }])
        window.setTimeout(() => setBoxes((all) => all.filter((x) => x.id !== id)), 4500)
      },
    }
    const early = (window as unknown as { __skyQueue?: [string, unknown[]][] }).__skyQueue ?? []
    for (const [fn, args] of early.splice(0)) window.sky[fn]?.(...(args as [unknown]))
    if (location.search.includes("demo")) demo()
  }, [])

  const size = sizeFor(island)
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-1.5 flex justify-center">
        <DynamicIsland size={size} halo={HALO[island.phase]}>
          {island.phase !== "idle" && (
            <DynamicContainer key={`${island.phase}-${island.seq}`} className="h-full w-full">
              <IslandBody island={island} level={level} />
            </DynamicContainer>
          )}
        </DynamicIsland>
      </div>

      {/* awake: SkySurfing hears commands without its name */}
      {/* working: Cowork has a task of yours, and SkySurfing is free */}
      {(awake || working) && island.phase === "idle" && (
        <div className="pointer-events-none fixed inset-x-0 top-1.5 flex justify-center gap-1.5">
          {awake && <div className="flex h-7 w-14 items-center justify-center rounded-full bg-[#0e1f3b]/95 ring-1 ring-sky-300/40"><Bars level={level} /></div>}
          {working && <div role="status" className="flex h-7 items-center gap-2 rounded-full bg-[#0e1f3b]/95 px-3 text-[12.5px] font-medium text-white ring-1 ring-sky-300/40"><Spinner small />{working}</div>}
        </div>
      )}

      <Sketches drawings={drawings} />

      {numbers.map((b, i) => (
        <span key={i} className="pointer-events-none fixed z-10 rounded-[6px] bg-[#1460b9] px-[5px] py-px text-[11.5px] font-bold leading-4 tabular-nums text-white ring-1 ring-white/90"
          style={{ left: Math.max(2, b.x - 6), top: Math.max(2, b.y - 7) }}>{i + 1}</span>
      ))}

      <AnimatePresence>
        {boxes.map((b) => (
          <motion.div key={b.id} className="pointer-events-none fixed"
            style={{ left: b.x - 4, top: b.y - 4, width: b.w + 8, height: b.h + 8 }}
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.35 } }}
            transition={{ type: "spring", stiffness, damping }}>
            <div className="relative h-full w-full rounded-xl" style={{ "--h1": "#41c2f6", "--h2": "#2994d6", "--h3": "#ffffff", "--halo-speed": "3s" } as React.CSSProperties}>
              <div className="halo-bloom opacity-60" />
              <div className="absolute inset-0 rounded-[inherit] bg-sky-300/[0.07] ring-1 ring-sky-200/40" />
              <div className="halo-ring" style={{ padding: 2.5 }} />
            </div>
            {b.label && (
              <div className="absolute -top-8 left-0 max-w-[420px] truncate rounded-full px-3 py-1 text-[12.5px] font-semibold text-white"
                style={{ background: "#1460b9" }}>{b.label}</div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>

      <AnimatePresence>
        {Object.values(ghosts).map((g) => (
          <motion.div key={g.name} className="pointer-events-none fixed left-0 top-0" style={{ color: g.color }}
            initial={{ x: g.x, y: g.y, opacity: 0, scale: 0.8 }} animate={{ x: g.x, y: g.y, opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.2 } }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}>
            <div className="-translate-x-[2px] -translate-y-[2px]"><CursorSvg flip /></div>
            <div className="ml-4 mt-0.5 flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold text-white"
              style={{ background: "#1460b9", boxShadow: `0 0 0 1.5px ${g.color}` }}>
              <span className="max-w-[260px] truncate">{g.label || g.name}</span>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </>
  )
}
const lastMove: Record<string, number> = {}

function sizeFor(s: Island): IslandSize {
  const pill = { w: 300, h: 52, r: 26 }, bar = { w: 460, h: 64, r: 32 }
  switch (s.phase) {
    case "idle": return { w: 0, h: 0, r: 22 }
    case "listening": return s.text ? bar : pill
    case "thinking": return bar
    case "acting": return bar
    case "confirm": return { w: 480, h: 84 + Math.min(3, Math.ceil(s.text.split("\u001f")[0].length / 50)) * 20 + (s.text.split("\u001f").length > 4 ? 30 : 0), r: 28 }
    default: {
      if (s.text.length > LONG) {
        const lines = Math.min(5, Math.ceil(s.text.length / 64)) // about 64 characters a line at this width
        return { w: 520, h: 34 + lines * 19 + (s.title ? 18 : 0), r: 28 }
      }
      return s.title || s.text.length > 30 ? bar : pill
    }
  }
}

function IslandBody({ island: s, level }: { island: Island; level: number[] }) {
  if (s.phase === "listening") return (
    <Row icon={<Bars level={level} wave={!level.some(Boolean)} />}>
      {s.text
        ? <><p className="truncate text-[15px] font-medium [direction:rtl] text-left"><bdi>{s.text}</bdi></p>{s.steps.length > 0 && <Sub>✓ {s.steps.join(" · ")}</Sub>}</>
        : <><Title>{/^Answer/.test(s.hint) ? T.yesNo : T.listening}</Title><Sub>{s.hint.replace(/^(Listening… |Answer: yes or no…)/, "").replace(/^release (.+) to send$/, T.release) || T.ahead}</Sub></>}
    </Row>
  )
  if (s.phase === "thinking") return (
    <Row icon={<Spinner />}><Title>{s.title}</Title><p className="shimmer text-[13px] font-medium">{T.thinking}</p></Row>
  )
  if (s.phase === "acting") return (
    <Row icon={<Spinner />}><Title>{s.title}</Title><p className="shimmer text-[13px] font-medium">{s.both ? T.both : T.acting}</p></Row>
  )
  if (s.phase === "confirm") return (
    <div className="flex h-full flex-col gap-3 px-5 py-4">
      <div className="flex gap-3">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#f2c265] text-[13px] font-bold text-[#0e1f3b]">?</span>
        <p className="line-clamp-3 text-[14.5px] font-medium leading-snug">{s.text.split("\u001f")[0]}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-9 text-[12.5px] font-semibold">
        {(s.text.split("\u001f").slice(1).length ? s.text.split("\u001f").slice(1) : [T.yes, T.no]).map((o, i) => (
          <span key={o} className={`rounded-full px-3 py-1 ${i === 0 ? "bg-[#6fd6b0] text-[#0e1f3b]" : "bg-white/15 text-white"}`}>{o}</span>
        ))}
        <span className="ml-1 font-medium text-white/60">{T.say}</span>
      </div>
    </div>
  )
  const icon = s.phase === "speaking" ? <Bars level={level} wave /> : s.phase === "done" ? <Check /> : <Cross />
  if (s.text.length > LONG) return (
    <div className="flex h-full gap-3 px-5 py-4">
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0">{s.title && <Sub>{s.title}</Sub>}<p className="line-clamp-5 text-[14px] leading-[19px]">{s.text}</p></div>
    </div>
  )
  return <Row icon={icon}>{s.title ? <><Title>{s.text}</Title><Sub>{s.title}</Sub></> : <Title>{s.text}</Title>}</Row>
}

const Row = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex h-full items-center gap-3 px-4"><span className="shrink-0">{icon}</span><div className="min-w-0 flex-1 text-left">{children}</div></div>
)
const Title = ({ children }: { children: React.ReactNode }) => <p className="truncate text-[14.5px] font-semibold leading-tight">{children}</p>
const Sub = ({ children }: { children: React.ReactNode }) => <p className="truncate text-[12.5px] leading-tight text-white/65">{children}</p>

// wave: moves on its own, when there is no microphone level to show
function Bars({ level, wave }: { level: number[]; wave?: boolean }) {
  return (
    <span className="flex h-6 w-7 items-center justify-center gap-[3px]">
      {level.map((v, i) => (
        <motion.span key={i} className="w-[3px] rounded-full bg-gradient-to-t from-[#41c2f6] to-white" animate={{ height: wave ? [5, 18, 5] : 5 + v * 17 }} transition={wave ? { repeat: Infinity, duration: 0.9, delay: i * 0.12, ease: "easeInOut" } : { type: "spring", stiffness: 500, damping: 28 }} />
      ))}
    </span>
  )
}
const Spinner = ({ small }: { small?: boolean }) => (
  <motion.span className={`block rounded-full border-2 border-white/20 border-t-white ${small ? "h-3 w-3" : "h-5 w-5"}`}
    animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: "linear" }} />
)
const Check = ({ small }: { small?: boolean }) => (
  <span className={`grid place-items-center rounded-full bg-[#6fd6b0] text-[#0e1f3b] ${small ? "h-3.5 w-3.5" : "h-6 w-6"}`}>
    <svg viewBox="0 0 16 16" className={small ? "h-2.5 w-2.5" : "h-3.5 w-3.5"} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
  </span>
)
const Cross = () => (
  <span className="grid h-6 w-6 place-items-center rounded-full bg-[#b3322b] text-white">
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
  </span>
)

// ?demo plays every state so the overlay can be checked in a normal browser.
function demo() {
  document.body.classList.add("demo")
  const b = window.sky
  const steps: [number, () => void][] = [
    [300, () => b.hud({ text: "Listening… release Right Option to send", state: "listening" })],
    [900, () => b.hud({ text: "go to the github tab and tell me", state: "listening" })],
    [1500, () => b.hud({ text: "go to the github tab and tell me what the newest issue is about", state: "listening" })],
    [2300, () => b.hud({ text: "go to the github tab and tell me what the newest issue is about", state: "command" })],
    [3200, () => { b.hud({ text: "Switch to GitHub tab", state: "agent" }); b.ghost({ name: "skysurfing", x: 520, y: 300, label: "Issues", color: "#0ea5e9" }) }],
    [3900, () => { b.hud({ text: "Reading Google Chrome", state: "agent" }); b.highlight({ x: 300, y: 380, w: 380, h: 28, label: "#117584 newest issue" }) }],
    [4800, () => b.hud({ text: "The newest issue, #117584, asks for GitHub integration to support private repos.", state: "done" })],
  ]
  for (const [t, f] of steps) setTimeout(f, t)
}
