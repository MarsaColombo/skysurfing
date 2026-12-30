// Talks to skyd over JSON lines, either through its stdio or the packaged app's private socket.
// call() resolves with the helper's reply; events (speech, ready, desktop input) are emitted.
import { noting } from "./undo.ts";
import { islandText } from "../core/brand.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { createConnection, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import { checkedCall } from "../safety/safety.ts";
import { APP_MODE, NATIVE_SOCKET, resourcePath } from "../core/paths.ts";
import { envWithout } from "../brain/providers/keys.ts";

export type Reply = { id: number; ok: boolean; ms: number; error?: string; safety?: "approved" | "blocked"; waitMs?: number; uncertain?: boolean; [key: string]: unknown };

// Commands that change something. If one times out, it may still have happened, so nothing retries it automatically.
export const SIDE_EFFECTS = new Set(["open_app", "open_url", "quit_app", "key", "type", "press", "press_text", "set_value", "mouse", "applescript", "tile", "show_desktop", "switch_tab", "appearance", "window", "media_key", "bluetooth", "wallpaper", "view", "switch", "control_center", "spaces", "display", "mirror", "input_source", "share", "tags", "window_frame", "text_change", "scroll"]);

export type NativeReply = Reply | { id: number; ok: false; ms: number; safety: "confirm"; challenge: string; question: string };

const BIN = resourcePath("bin", "skyd");
const message = (err: unknown) => err instanceof Error ? err.message : String(err);

// SKY_DRY=1 touches nothing and reads nothing of the real Mac: neither the screen, nor its tabs, nor the clipboard.
// A test says what is on the imaginary screen: SKY_DRY_SCREEN={"app":"Notes","window":"Courses","text":"..."}.
export function dryReply(cmd: string, args: Record<string, unknown>): Record<string, unknown> {
  const s = { app: "Finder", window: "", text: "", tree: "", ...JSON.parse(process.env.SKY_DRY_SCREEN || "{}") } as { app: string; window: string; text: string; tree: string };
  const other = args.app && String(args.app).toLowerCase() !== s.app.toLowerCase();
  switch (cmd) {
    case "frontmost": return { name: s.app };
    case "front_window": return { app: s.app, title: s.window };
    case "apps": return { apps: [...new Set([s.app, "Finder"])].map((name) => ({ name, front: name === s.app })) };
    case "windows": return { windows: [] };
    case "tabs": return { tabs: [] };
    case "snapshot": case "text": case "find_text": {
      if (other) return { app: args.app, window: "", tree: "", text: "", matches: [] };
      const q = String(args.query ?? "").toLowerCase();
      return { app: s.app, window: s.window, tree: s.tree || s.text, text: s.text || s.tree, ...(cmd === "find_text" ? { matches: `${s.text}\n${s.tree}`.split("\n").filter((l) => q && l.toLowerCase().includes(q)) } : {}) };
    }
    default: return {};
  }
}

export class Native extends EventEmitter {
  proc: ChildProcess | null = null;
  private socket: Socket | null = null;
  private lines: ReturnType<typeof createInterface> | null = null;
  private closed = false;
  private exitEmitted = false;
  private readySettled = false;
  private settleReady!: (value: Record<string, unknown>) => void;
  private failReady!: (err: Error) => void;
  seq = 0;
  pending = new Map<number, (r: NativeReply) => void>();
  private sent = new Map<number, string>(); // id -> command, for calls still waiting when the helper goes away
  exited = false;
  ready: Promise<Record<string, unknown>>;

  constructor(bin = BIN) { // tests pass a stand-in helper
    super();
    const socketPath = process.env.SKY_NATIVE_SOCKET ?? NATIVE_SOCKET;
    if (APP_MODE && !socketPath) throw new Error("SKY_NATIVE_SOCKET is required when SKY_APP=1");
    this.ready = new Promise((resolve, reject) => { this.settleReady = resolve; this.failReady = reject; });
    this.ready.catch(() => {}); // a caller that awaits ready still sees the failure; one that never does isn't an unhandled rejection
    if (socketPath) {
      this.socket = createConnection(socketPath);
      this.socket.on("error", (err) => this.transportError(err));
      this.socket.on("close", () => this.transportClose(null));
      this.lines = createInterface({ input: this.socket });
    } else {
      this.proc = spawn(bin, [], { stdio: ["pipe", "pipe", "inherit"], env: envWithout() }); // skyd needs no API key
      this.proc.on("error", (err) => this.transportError(err));
      this.proc.on("exit", (code) => this.transportClose(code));
      this.proc.stdin!.on("error", () => {}); // a write racing the exit: handled by the exit
      this.lines = createInterface({ input: this.proc.stdout! });
    }
    this.lines.on("line", (line) => this.onLine(line));
  }
  private onLine(line: string) {
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(line); } catch { return; }
    if (typeof msg.id === "number") {
      const done = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      this.sent.delete(msg.id);
      done?.(msg as NativeReply);
    } else if (typeof msg.event === "string") {
      if (msg.event === "ready" && !this.readySettled) {
        this.readySettled = true;
        this.settleReady(msg);
      }
      this.emit(msg.event, msg);
    }
  }

  private transportError(err: unknown) {
    const error = new Error(`Native connection error: ${message(err)}`);
    if (!this.readySettled) {
      this.readySettled = true;
      this.failReady(error);
    } else this.emit("native_error", error);
    this.failPending(error.message);
  }

  private transportClose(code: number | null) {
    this.closed = true;
    this.exited = true;
    const error = new Error("Native connection closed");
    if (!this.readySettled) {
      this.readySettled = true;
      this.failReady(error);
    }
    this.failPending(error.message);
    if (!this.exitEmitted) {
      this.exitEmitted = true;
      this.emit("exit", code);
    }
  }

  // The helper went away with calls still waiting: a side effect it was sent may have happened, so it is
  // "uncertain" and nothing repeats it; the rest simply failed.
  private failPending(error: string) {
    const pending = [...this.pending.entries()];
    this.pending.clear();
    for (const [id, done] of pending) {
      const cmd = this.sent.get(id) ?? "";
      done({ id, ok: false, ms: 0, error: cmd ? `SkySurfing's helper stopped during ${cmd}` : error, ...(SIDE_EFFECTS.has(cmd) ? { uncertain: true } : {}) });
    }
    this.sent.clear();
  }

  private failRequest(id: number, cmd: string, err: unknown) {
    const done = this.pending.get(id);
    if (!done) return;
    this.pending.delete(id);
    this.sent.delete(id);
    done({ id, ok: false, ms: 0, error: `${cmd} failed: ${message(err)}` });
  }

  ask?: (question: string) => Promise<string>;

  call(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 15000): Promise<Reply> {
    if (process.env.SKY_DRY === "1") return Promise.resolve({ id: 0, ok: true, ms: 0, ...dryReply(cmd, args) });
    // SKY_CURSOR_SPEED: slow, normal or fast, for every movement that doesn't choose its own.
    if (cmd === "mouse" && !args.speed && process.env.SKY_CURSOR_SPEED) args = { ...args, speed: process.env.SKY_CURSOR_SPEED };
    return noting(this, cmd, args, () => checkedCall((name, params) => this.request(name, params, timeoutMs), cmd, args, this.ask));
  }

  private request(cmd: string, args: Record<string, unknown>, timeoutMs: number): Promise<NativeReply> {
    const id = ++this.seq;
    // Nothing was sent, so nothing can have happened.
    if (this.closed) return Promise.resolve({ id, ok: false, ms: 0, error: "SkySurfing's helper isn't running" });
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.sent.delete(id);
        resolve({ id, ok: false, ms: timeoutMs, error: `${cmd} timed out`, ...(SIDE_EFFECTS.has(cmd) ? { uncertain: true } : {}) });
      }, timeoutMs);
      this.pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
      this.sent.set(id, cmd);
      try {
        const output = this.socket ?? this.proc?.stdin;
        if (!output?.writable) throw new Error("native input is not writable");
        output.write(JSON.stringify({ id, cmd, ...args }) + "\n", (err) => {
          if (err) this.failRequest(id, cmd, err);
        });
      } catch (err) { this.failRequest(id, cmd, err); }
    });
  }

  // The Claude app, without fixed pauses. Check the app with checkStep({ cmd: "text", args: { app } }) before calling these.
  // The place to write, as a ref for set_value or press; new: the one of the session cmd+n just opened.
  messageField(app: string | number, o: { focus?: boolean; new?: boolean; waitMs?: number } = {}): Promise<Reply> {
    return this.call("field", { app, focus: o.focus, new: o.new, wait: o.waitMs ?? 0 }, (o.waitMs ?? 0) + 2000);
  }
  // Returns once Claude has finished: text is the end of the conversation, finished is false if maxMs ran out first.
  waitForAnswer(app: string | number, maxMs = 40_000): Promise<Reply> {
    return this.call("wait_for", { app, for: "answer", max: maxMs }, maxMs + 3000);
  }

  // "listening" and "command" show the user's own words: those are never renamed.
  hud(text: string, state = "") { void this.call("hud", { text: islandText(text, state), state }); }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.lines?.close();
    this.failPending("Native connection closed");
    if (!this.readySettled) {
      this.readySettled = true;
      this.failReady(new Error("Native connection closed"));
    }
    if (this.socket) this.socket.end();
    else this.proc?.stdin?.end();
  }
}
