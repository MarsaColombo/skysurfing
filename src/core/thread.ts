// What was just said and done, whoever did it. The model used to know only its own turns: "enlève ça" after an order done
// without it meant nothing to it. Kept in memory for the time of a conversation, never written down.
import type { Audit } from "./audit.ts";

type Turn = { at: number; said: string; did: string; ended: string };
const KEPT = 8, FRESH_MS = 15 * 60_000;
let turns: Turn[] = [];

// Words dictated into a document stay where they were written: the model is told that it happened, not what was said.
const DICTATED = /^((?:sky[, ]+)?(?:(?:dans|sur|in|on) \S+ )?(?:écri[st]|écrire|tapes?|note|dicte|type|write))(?!\p{L}).*/isu;
const cut = (s: string, n: number) => { const x = s.replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n)}…` : x; };

export function noteTurn(a: Pick<Audit, "text" | "path" | "ok" | "result" | "error" | "steps" | "superseded" | "outcome">, reply?: string, now = Date.now()) {
  if (a.superseded || a.path === "ignored" || /^[\s."'…]+$/.test(a.result ?? "")) return; // half a sentence, or words for someone else
  const steps = [...new Set(a.steps.map((s) => `${s.action}${s.target && !/^(?:type|set_value)$/.test(s.action) ? ` ${cut(s.target, 50)}` : ""}${s.ok ? "" : " (failed)"}`))];
  const dictated = DICTATED.test(a.text) || steps.some((s) => /^(?:type|set_value)\b/.test(s)); // a label quotes the words too: Type “…”
  const ended = dictated && a.ok ? "written" : a.path === "stop" ? "stopped by the user" : a.ok ? cut([...new Set([a.result, reply])].filter(Boolean).join(" / "), 220) : `did NOT work: ${dictated ? "the words were not written" : cut(a.error ?? a.result ?? "", 160)}`;
  turns = [...turns, { at: now, said: DICTATED.test(a.text) ? a.text.replace(DICTATED, "$1 […]") : cut(a.text, 200), did: steps.slice(0, 8).join(", ") || "nothing on the Mac", ended }].slice(-KEPT);
}
export function thread(now = Date.now()): string {
  const fresh = turns.filter((t) => now - t.at < FRESH_MS);
  if (!fresh.length) return "";
  const clock = (at: number) => new Date(at).toLocaleTimeString("fr-FR");
  return `The conversation so far, oldest first, all of it already dealt with (you or SkySurfing itself did it; what counts is that it happened):\n${fresh.map((t) => `- ${clock(t.at)} user: "${t.said}" → done: ${t.did}. Told the user: ${t.ended}`).join("\n")}`;
}
export function forgetThread() { turns = []; }

// Saying it again, or that it isn't right: what was understood the first time was wrong, so a stronger model reads it.
const WRONG = /(?<!\p{L})(?:toujours (?:pas|rien)|(?:marche|fonctionne|va|vois|voit|affiche) (?:toujours )?pas|rien (?:ne )?(?:se passe|s'affiche|vu|à l'écran)|pas (?:ça|celui|celle|ce que)|j'ai (?:pas )?dit|je (?:te )?parl(?:e|ais) d|tu (?:n'as |as )?(?:rien|pas|mal) (?:compris|fait)|t'as (?:rien|pas|mal) (?:compris|fait)|still (?:not|nothing)|not (?:that|what)|i (?:said|meant)|didn't work)(?!\p{L})/iu;
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").split(" ").filter((w) => w.length > 2));
// They say the last order was understood wrong or didn't show.
export const refused = (text: string, now = Date.now()) => { const last = turns.at(-1); return !!last && now - last.at < 60_000 && WRONG.test(text); };
export function missed(text: string, now = Date.now()): boolean {
  const last = turns.at(-1);
  if (!last || now - last.at > 60_000) return false;
  if (refused(text, now)) return true;
  const a = words(text), b = words(last.said), same = [...a].filter((w) => b.has(w)).length;
  return a.size > 2 && same / Math.max(a.size, b.size) >= 0.7;
}
