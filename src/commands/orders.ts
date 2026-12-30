// Orders said one after the other: each is heard at once and done in turn, none cancels the one before it.
import { normalize, type Plan, type Step } from "./fastpath.ts";

export class Orders<T> {
  waiting: T[] = [];
  active = 0;
  private run: (o: T) => Promise<void>;
  constructor(run: (o: T) => Promise<void>) { this.run = run; }
  // now: a correction, or something that disturbs nothing (the sound), doesn't wait its turn.
  add(o: T, now = false): "started" | "waiting" {
    if (this.active && !now) { this.waiting.push(o); return "waiting"; }
    void this.go(o);
    return "started";
  }
  first(o: T) { this.waiting.unshift(o); }
  clear() { this.waiting = []; }
  private async go(o: T) {
    this.active++;
    try { await this.run(o); } catch { /* run() reports its own failures */ }
    finally { this.active--; }
    if (!this.active && this.waiting.length) void this.go(this.waiting.shift()!);
  }
}

// Said while something runs: put it right, drop it, or the same words again because they seemed unheard.
const CORRECTS = /^(?:(?:euh|ah|mais) )*(?:non (?:pas |plutôt |je |en fait |dans |sur |c'est |mets |fais |ouvre |écris )|plutôt |en fait |je voulais dire |je me suis trompé|pardon )/;
const DROPS = /^(?:non(?: non)*|(?:non |bon |c'est bon )*(?:laisse(?: tomber)?|oublie|annule(?: ça| tout)?|arrête(?: ça| tout|-toi)?|stop))$/;
export function whileRunning(text: string, current: string): "correct" | "drop" | "same" | "next" {
  const n = normalize(text);
  if (DROPS.test(n)) return "drop";
  if (CORRECTS.test(n)) return "correct";
  return n === normalize(current) && n.split(" ").length >= 3 ? "same" : "next";
}
// The sound and the Mac's appearance change under any work without getting in its way.
export const aside = (p: Plan | null) => !!p && p.steps.every((s) => s.cmd === "volume" || s.cmd === "appearance");

// "encore", "encore un peu": the last order again, when doing it twice is what those words can only mean.
const AGAIN = /^(?:encore(?: un peu| une fois| plus)?|un peu plus|(?:refais|recommence)(?:-le| ça)?|again|once more|a bit more)$/;
const REPEATS = /^(?:page(?:up|down)|cmd\+(?:=|\+|plus|-|minus|z|\[|\])|ctrl\+(?:shift\+)?tab)$/;
export const again = (text: string, last: Step[]): Step[] | null => AGAIN.test(normalize(text)) && last.length > 0
  && last.every((s) => (s.cmd === "volume" && s.args?.change !== undefined) || (s.cmd === "key" && REPEATS.test(String(s.args?.combo)))) ? last : null;
