// What this person usually does, read from SkySurfing's own journal on this Mac: which order follows which, and what they
// meant when they had to say it again. Hints for the model, never orders: nothing runs because of a habit.
import { existsSync, readFileSync } from "node:fs";
import type { Audit } from "./audit.ts";

type Row = Pick<Audit, "ts" | "text" | "ok" | "path" | "steps" | "superseded">;
const KEPT = 1500, SOON_MS = 3 * 60_000, AGAIN_MS = 45_000;
const NO = /^(?:(?:euh|ah|mais|oh) )*(?:non|nan|pas ça|pas celui|je (?:te )?parl|je voulais|j'ai dit|no\b|i meant|not that)/iu;
// Which apps and settings, never what was written or searched.
const deed = (r: Row) => [...new Set(r.steps.filter((s) => s.ok && /^(?:open_app|quit_app|tile|volume|appearance|mac)$/.test(s.action)).map((s) => s.action === "mac" ? s.target.split(" ")[0] : `${s.action} ${s.target}`.trim()))].slice(0, 3).join(" + ");
type Habits = { after: Map<string, Map<string, number>>; meant: { said: string; did: string }[] };
export function learn(rows: Row[]): Habits {
  const h: Habits = { after: new Map(), meant: [] };
  let last: { row: Row; did: string } | null = null;
  for (const row of rows) {
    if (row.path === "ignored" || row.path === "stop" || row.superseded) continue;
    const did = deed(row), gap = last ? Date.parse(row.ts) - Date.parse(last.row.ts) : Infinity;
    if (last?.did && did && did !== last.did && gap < SOON_MS) { const m = h.after.get(last.did) ?? new Map(); m.set(did, (m.get(did) ?? 0) + 1); h.after.set(last.did, m); }
    if (last && did && row.ok && did !== last.did && gap < AGAIN_MS && NO.test(row.text) && last.row.text.length < 80 && !/écri|tape|note|mot de passe|password|code/i.test(last.row.text)) h.meant = [...h.meant.filter((x) => x.said !== last!.row.text), { said: last.row.text, did }].slice(-40);
    last = { row, did };
  }
  return h;
}
const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2));
const alike = (a: string, b: string) => { const x = words(a), y = words(b), n = [...x].filter((w) => y.has(w)).length; return x.size ? n / Math.max(x.size, y.size) : 0; };
export function hints(h: Habits, said: string, lastDid: string): string {
  const out = h.meant.filter((m) => alike(m.said, said) >= 0.6).slice(-2).map((m) => `last time they said "${m.said}", what they wanted was: ${m.did}`);
  const next = h.after.get(lastDid), all = next ? [...next.values()].reduce((a, b) => a + b, 0) : 0;
  const top = next && [...next].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 3 && top[1] / all >= 0.5) out.push(`after "${lastDid}" they usually go on with: ${top[0]} (${top[1]} times)`);
  return out.join("; ");
}

let rows: Row[] | null = null, known: Habits | null = null;
export function startHabits(file: string) {
  try { rows = existsSync(file) ? readFileSync(file, "utf8").trimEnd().split("\n").slice(-KEPT).flatMap((l) => { try { const r = JSON.parse(l); return Array.isArray(r.steps) && r.text ? [r as Row] : []; } catch { return []; } }) : []; }
  catch { rows = []; }
  known = learn(rows);
}
// ponytail: learnt again from the last 1500 orders each time (about 2 ms); count as they come if that ever shows.
export function noteHabit(row: Row) { if (rows) { rows = [...rows, row].slice(-KEPT); known = learn(rows); } }
export const habits = (said: string) => { const last = rows?.findLast((r) => r.path !== "ignored" && r.path !== "stop"); return known && last ? hints(known, said, deed(last)) : ""; };
