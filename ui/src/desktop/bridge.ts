// The window's only way out: messages to Swift (native/app/DesktopWindow.swift), and its events back. In a browser, demo.ts answers.
import { demo } from "./demo"
import type { Answer, Listener } from "./types"

declare global {
  interface Window {
    webkit?: { messageHandlers?: { sky?: { postMessage: (message: unknown) => void } } }
    skyDesktop?: Record<string, unknown>
  }
}

export const native = Boolean(window.webkit?.messageHandlers?.sky)
const listeners = new Set<Listener>()
const receive = (name: string, data: unknown) => {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  if (name === "api") { waiting.get(d.id as number)?.(d as Answer); waiting.delete(d.id as number); return }
  for (const f of listeners) f(name, d)
}

export function send(action: string, payload: Record<string, unknown> = {}) {
  if (native) window.webkit!.messageHandlers!.sky!.postMessage({ action, payload })
  else demo(action, payload, receive)
}

let count = 0
const waiting = new Map<number, (a: Answer) => void>()
export const api = (op: string, args: Record<string, unknown> = {}) => new Promise<Answer>((resolve) => {
  const id = ++count
  waiting.set(id, resolve)
  send("api", { id, op, args })
  window.setTimeout(() => { if (waiting.delete(id)) resolve({ ok: false, error: "timeout" }) }, op === "signIn" ? 340_000 : op === "pullModel" ? 3_610_000 : 60_000)
})

// Events that came before the page was ready wait in Swift's queue, which it empties once receive exists.
let greeted = false
export function listen(f: Listener): () => void {
  listeners.add(f)
  window.skyDesktop = { ...window.skyDesktop, receive }
  if (!native && !greeted) { greeted = true; demo("hello", {}, receive) }
  return () => { listeners.delete(f) }
}
