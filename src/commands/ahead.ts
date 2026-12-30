// What SkySurfing does while a sentence is still being said: opens what is already clear, and asks Claude in advance.
// The rules are anticipate()'s (hearing.ts); this keeps their state for one sentence, then hands it to the request.
import { anticipate, restOf, sameRequest } from "../voice/hearing.ts";
import type { Plan, Step } from "./fastpath.ts";
import type { FastRun } from "./fastrun.ts";

export type Ahead<K> = {
  text: string; since: number; acted: Step[]; ran: FastRun["steps"]; failed: boolean; // acted: asked for; ran: what skyd did
  prepared?: string; sent: number; dropped: number; at: number; // at: how many steps were done when the request was prepared
  kept?: Promise<K | undefined>; running: Promise<void>; over: boolean;
};
type Deps<K> = {
  allowed(): boolean; // false: a question is open, listening is paused, another request is running…
  act(steps: Step[], preferTab: string | undefined, heard: string, stopped: () => boolean): Promise<FastRun | undefined>;
  look(text: string, acted: Step[]): Promise<K | undefined>; // what goes to Claude along with the words
  prepare(text: string, seen: K): Promise<boolean>; // false: nothing was sent
  discard(): void;
};

export class Listener<K> {
  private o: Deps<K>;
  private st: Ahead<K> = Listener.fresh();
  private asking: Ahead<K> | null = null; // the sentence the prepared request belongs to
  private tick: NodeJS.Timeout | undefined;
  constructor(o: Deps<K>) { this.o = o; }
  private static fresh<K>(): Ahead<K> { return { text: "", since: 0, acted: [], ran: [], failed: false, sent: 0, dropped: 0, at: 0, running: Promise.resolve(), over: false }; }

  // Called for each partial, then by itself every 100 ms: once the user pauses, no partial comes any more.
  hear(heard: string) {
    clearTimeout(this.tick);
    const st = this.st;
    if (heard !== st.text) { st.text = heard; st.since = Date.now(); }
    if (this.o.allowed()) this.decide(st);
    if (Date.now() - st.since < 3000) this.tick = setTimeout(() => this.hear(heard), 100); // later than that, nothing changes
  }
  private decide(st: Ahead<K>) {
    const a = anticipate({ ...st, stableMs: Date.now() - st.since });
    if (a.drop) { st.dropped++; this.drop(st); }
    if (a.act) {
      const steps = a.act, heard = st.text;
      st.acted = [...st.acted, ...steps];
      st.running = st.running.then(async () => {
        if (st.over) { st.failed = true; return; }
        const run = await this.o.act(steps, a.preferTab, heard, () => st.over);
        if (run) st.ran.push(...run.steps);
        if (!run || run.error) st.failed = true;
      }).catch(() => { st.failed = true; });
    }
    if (a.prepare) {
      const text = a.prepare;
      st.prepared = text; st.at = st.acted.length;
      this.asking = st;
      const current = () => !st.over && this.asking === st && st.prepared === text;
      st.kept = st.running.then(async () => {
        if (!current()) return undefined;
        const seen = await this.o.look(text, st.failed ? [] : st.acted);
        if (!seen || !current() || !await this.o.prepare(text, seen)) return undefined;
        st.sent++;
        return seen;
      }).catch(() => undefined);
    }
  }

  // The sentence is finished: its state goes with the request, and the next one starts from nothing.
  take(): Ahead<K> { clearTimeout(this.tick); const st = this.st; this.st = Listener.fresh(); return st; }
  // It was noise, someone else's, or stopped: nothing more is done for it.
  reset() { const st = this.take(); st.over = true; this.drop(st); }
  // Throws away what was prepared for this sentence, never what a newer one prepared.
  drop(st: Ahead<K>) {
    st.prepared = undefined; st.kept = undefined;
    if (this.asking !== st) return;
    this.asking = null;
    this.o.discard();
  }
  // What was sent to Claude for these exact words, if nothing has been done since. Otherwise it is thrown away.
  async seen(st: Ahead<K> | undefined, text: string): Promise<K | undefined> {
    if (!st) return undefined;
    const k = st.prepared !== undefined && sameRequest(st.prepared, text) && st.at === st.acted.length ? await st.kept : undefined;
    if (!k) this.drop(st);
    return k;
  }
}

// The plan without what is already done. After a failure while listening, all of it is done again: only harmless
// things are ever done ahead. Two apps opened for a sentence that names one: that one comes back to the front.
export function remaining<K>(plan: Plan, st?: Ahead<K>): Plan {
  if (!st || st.failed || !st.acted.length) return plan;
  const rest = restOf(plan, st.acted), last = plan.steps.at(-1);
  return !rest.steps.length && st.acted.length > plan.steps.length && last?.cmd === "open_app" ? { ...plan, steps: [last] } : rest;
}
