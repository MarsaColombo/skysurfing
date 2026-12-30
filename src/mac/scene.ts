// What is on the Mac right now, for a request: the running apps, the one the user means, the window they look at (read
// while they are still talking) and the few lines a model gets about the moment.
import type { Native, Reply } from "./native.ts";
import type { Focus } from "./focus.ts";
import type { Step } from "../commands/fastpath.ts";
import { normalize } from "../commands/fastpath.ts";
import { fenced } from "../safety/policy.ts";
import { lowOnRoom, resources } from "../brain/choice.ts";

const BROWSERS = /chrome|safari|opera|brave|edge|arc|firefox|comet|vivaldi/i;
const late = (ms: number) => new Promise<undefined>((r) => setTimeout(() => r(undefined), ms));

export type Look = { snap?: Reply; waitedMs: number; note: string };

export class Scene {
  apps: string[] = [];
  language?: string; // of the last sentence, when Whisper told it
  private native: Native;
  private focus: Focus;
  private early: { at: number; app?: string; snap: Promise<Reply> } | null = null;

  constructor(native: Native, focus: Focus) { this.native = native; this.focus = focus; }

  async refresh() {
    const r = await this.native.call("apps");
    if (r.ok) this.apps = (r.apps as { name: string }[]).map((a) => a.name.replace(/\u200e/g, ""));
  }

  // Answered in a few milliseconds; a request never waits long for it.
  async front(): Promise<string> { return String((await this.native.call("frontmost", {}, 2000)).name ?? ""); }

  named(text: string): string | undefined {
    const t = ` ${normalize(text)} `;
    // "chrome" should find "Google Chrome"; longest match wins
    return this.apps
      .filter((n) => n.length > 2)
      .map((n) => ({ n, key: n.toLowerCase().replace(/^google /, "") }))
      .filter(({ key }) => t.includes(` ${key} `) || t.includes(` ${key}'`))
      .sort((a, b) => b.key.length - a.key.length)[0]?.n;
  }

  // While you talk to SkySurfing its terminal is often in front, so "this page" means the app you were using before it.
  current(front: string) { return this.focus.current(front); }

  // The browser a command means: one it names, else the one you were using.
  browser(text: string, front: string): string | undefined {
    const named = this.named(text);
    if (named && BROWSERS.test(named)) return named;
    const cur = this.current(front);
    return cur && BROWSERS.test(cur) ? cur : this.apps.find((n) => BROWSERS.test(n));
  }

  // Reads the window now, so it is there when the sentence ends. A private app in front (Messages, a password manager)
  // isn't read unless the command names it.
  async lookEarly(app?: string, said = "") {
    app ??= this.current(await this.front());
    this.early = !app || fenced(app, said) ? null : { at: Date.now(), app, snap: this.native.call("snapshot", { app, max: 160 }, 700) };
  }

  // What was read shows the app they were in: no longer true.
  forget() { this.early = null; }

  async look(text: string): Promise<Look> {
    const t = Date.now();
    const named = this.named(text);
    if (named && this.early?.app !== named) await this.lookEarly(named, text);
    else if (!this.early || Date.now() - this.early.at > 8000) await this.lookEarly(undefined, text);
    if (this.early && fenced(this.early.app, text)) this.early = null;
    if (!this.early) return { waitedMs: Date.now() - t, note: "skipped (terminal or private app in front)" };
    // Read at the start of the sentence, the window may have changed since. skyd keeps a map of it: asked again, it
    // answers at once if nothing moved. Not back in time: the first reading is better than none.
    const { app, at, snap: first } = this.early;
    this.early = null;
    const again = Date.now() - at < 100 ? first : this.native.call("snapshot", { app, max: 160 }, 700);
    let snap = await Promise.race([again, late(300)]);
    if (!snap?.ok) snap = await Promise.race([first, late(0)]) ?? snap;
    const note = snap?.ok ? `${snap.app} ${snap.ms}ms` : snap ? `failed: ${snap.error}` : "not back within 300ms";
    return { snap: snap?.ok ? snap : undefined, waitedMs: Date.now() - t, note };
  }

  async describe(text: string, front: string, acted: Step[] = []): Promise<string> {
    const cur = this.current(front), browser = this.browser(text, front);
    const tabs = browser ? await this.native.call("tabs", { app: browser }, 400) : undefined;
    const lines = [
      `Front app: ${front || "unknown"}${cur && cur !== front ? ` (SkySurfing's own terminal; the user means ${cur})` : ""}`,
      `Running apps: ${this.apps.join(", ")}`,
    ];
    if (browser && tabs?.ok) {
      const list = (tabs.tabs as string[]).slice(0, 30).map((x, i) => `${i + 1}. ${x.slice(0, 70)}`);
      lines.push(`Browser in use: ${browser}. Open tabs (front window):\n${list.join("\n")}`);
    } else if (browser) lines.push(`Browser in use: ${browser}`);
    lines.push(`Time: ${new Date().toLocaleString()}`);
    if (acted.length) lines.push(`Already done while the user was speaking, don't do it again: ${acted.map((s) => `${s.cmd} ${s.args?.name ?? s.args?.url ?? s.args?.combo ?? s.args?.query ?? ""}`.trim()).join("; ")}.`);
    if (this.language && this.language !== "en") lines.push(`The user spoke ${new Intl.DisplayNames("en", { type: "language" }).of(this.language)}: every reply is in that language, also when something failed.`);
    const room = resources();
    if (lowOnRoom(room)) lines.push(`The Mac is short on room (${room.memFreePct}% memory available, ${room.diskFreeGB} GB disk free): reuse open tabs and windows, open nothing extra, and mention it if a task needs more.`);
    return lines.join("\n");
  }
}
