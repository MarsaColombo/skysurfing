// Keystrokes go to whichever app is in front. While you talk to SkySurfing, that is often the terminal running SkySurfing,
// so "close tab" would close the terminal. Every keyboard action goes through ensure(): if a terminal is in front,
// the app you were last using comes back first; with no such app, the action is refused instead of hitting the terminal.
import type { Native } from "./native.ts";

export const TERMINALS = /^(terminal|iterm2?|warp|ghostty|alacritty|kitty|hyper|code|wezterm|skysurfing)$/i;

export class Focus {
  native: Native;
  lastApp?: string;

  constructor(native: Native) {
    this.native = native;
    void this.track();
    setInterval(() => void this.track(), 500).unref();
  }

  async frontmost(): Promise<string> { return String((await this.native.call("frontmost")).name ?? ""); }

  async track() { const f = await this.frontmost(); if (f && !TERMINALS.test(f)) this.lastApp = f; }

  // The app a command means when it doesn't name one.
  current(front: string): string | undefined { return front && !TERMINALS.test(front) ? front : this.lastApp; }

  async ensure(): Promise<{ ok: boolean; switchedTo?: string; error?: string }> {
    const front = await this.frontmost();
    if (!TERMINALS.test(front)) return { ok: true };
    if (!this.lastApp) { // nothing seen in front yet: the app whose window is just behind
      const behind = String((await this.native.call("frontmost", { behind: true })).behind ?? "");
      if (behind && !TERMINALS.test(behind)) this.lastApp = behind;
    }
    if (!this.lastApp) return { ok: false, error: `${front} (running SkySurfing) is in front and there is no other app to send keys to` };
    const target = this.lastApp;
    await this.native.call("open_app", { name: target });
    // open_app answers once the app is in front; if it isn't yet, look every 5 ms, up to 400 ms
    for (const until = performance.now() + 400; ;) {
      if ((await this.frontmost()) === target) return { ok: true, switchedTo: target };
      if (performance.now() > until) break;
      await new Promise((r) => setTimeout(r, 5));
    }
    return { ok: false, error: `could not bring ${target} to the front` };
  }
}
