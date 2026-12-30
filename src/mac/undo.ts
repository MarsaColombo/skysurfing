// Going back, and forward again. Every change to this Mac goes through Native.call or runMac: each notes here how to take
// it back, whoever asked for it. What has no known way back is noted too, so the model knows what is left for it to find.
import type { Reply } from "./native.ts";
import { t } from "./base.ts";

type Caller = { call(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<Reply> };
type Back = (() => Promise<unknown>) | null; // false or { ok: false }: it didn't work
type Change = { what: string; back: Back; opens?: boolean; file?: boolean };
type Order = { at: number; said: string; front: string; changes: Change[] };
const FRESH_MS = 10 * 60_000, KEPT = 20;
let past: Order[] = [], future: Order[] = [], current: Order = { at: 0, said: "", front: "", changes: [] }, goingBack: Order | null = null, total = 0;

export function newOrder(said: string, front = "") { current = { at: Date.now(), said, front, changes: [] }; }
export function noteChange(what: string, back: Back, o: { opens?: boolean; file?: boolean } = {}) {
  const into = goingBack ?? current;
  total++; into.at = Date.now(); into.changes.push({ what, back, ...o });
  if (goingBack) return;
  future = []; // something new was done: there is nothing to go forward to any more
  if (!past.includes(current)) past = [...past, current].slice(-KEPT);
}
// A dry run changes nothing, but the next order still has to know what would have been.
export const noteDry = (what: string, args: object = {}) => { if (!/^(?:snapshot|look|find_|read_|undo_|redo_|wait|text\b)/.test(what)) noteChange(what === "volume" ? "volume from 55" : `${what} ${Object.values(args).filter((v) => typeof v !== "object").join(" ")}`.trim().slice(0, 80), /^(?:type|set_value|press|key|applescript)/.test(what) ? null : async () => {}); };
export const changesSoFar = () => total;
const latest = (list: Order[]) => { const o = list.at(-1); return o && Date.now() - o.at < FRESH_MS ? o : undefined; };
// "known": everything the latest order did can be taken back without looking for a way.
export function canGoBack(way: "undo" | "redo" = "undo"): "known" | "partly" | null {
  const o = latest(way === "undo" ? past : future);
  return !o ? null : o.changes.every((c) => c.back) ? "known" : "partly";
}
export async function goBack(way: "undo" | "redo" = "undo"): Promise<{ done: string[]; left: string[] } | null> {
  const from = way === "undo" ? past : future, order = latest(from);
  if (!order) return null;
  from.splice(from.indexOf(order), 1);
  if (order === current) current = { ...order, changes: [] };
  const done: string[] = [], left = order.changes.filter((c) => !c.back).map((c) => c.what), other: Order = { ...order, changes: [] };
  const stranded = left.length > 0; // the app an unknown change was made in stays: the way back is in there
  goingBack = other;
  try {
    for (const c of order.changes.toReversed()) {
      if (!c.back || (stranded && c.opens)) continue;
      const r = await c.back().catch(() => false) as { ok?: boolean } | boolean | void;
      (r === false || (typeof r === "object" && r?.ok === false) ? left : done).push(c.what);
    }
  } finally { goingBack = null; }
  if (other.changes.length) { if (way === "undo") future.push(other); else past.push(other); }
  return { done, left };
}
// The last file action alone, whatever was done since.
export async function backFile(): Promise<string | null> {
  for (const o of past.toReversed()) for (let i = o.changes.length - 1; i >= 0; i--) {
    const c = o.changes[i]; if (!c.file || !c.back) continue;
    o.changes.splice(i, 1); if (!o.changes.length) past = past.filter((x) => x !== o);
    await c.back(); return c.what;
  }
  return null;
}
// For the model, with the conversation.
export function wayBack(): string {
  const o = latest(past), again = latest(future);
  const line = (c: Change) => `${c.what}${c.back ? "" : " (no known way back: find one)"}`;
  return [o && `The last order that changed something, newest change last: ${o.changes.slice(-8).map(line).join("; ")}. mac undo_last takes back what has a known way.`, again && "It was just undone: mac redo_last does it again."].filter(Boolean).join(" ");
}
export function forgetChanges() { past = []; future = []; newOrder(""); }

const PAIRS: Record<string, string> = { pagedown: "pageup", pageup: "pagedown", "cmd+t": "cmd+w", "cmd+down": "cmd+up", "cmd+up": "cmd+down", "cmd+z": "cmd+shift+z", "cmd+shift+z": "cmd+z", "shift+cmd+z": "cmd+z", "cmd+b": "cmd+b", "cmd+i": "cmd+i", "cmd+u": "cmd+u",
  "cmd++": "cmd+-", "cmd+=": "cmd+-", "cmd+-": "cmd++", "ctrl+right": "ctrl+left", "ctrl+left": "ctrl+right", "cmd+[": "cmd+]", "cmd+]": "cmd+[" };
const BROWSER = /safari|chrome|arc|dia|firefox|brave|edge|opera|vivaldi|comet/i;
type Frame = { app: string; title: string; index: number; frame: number[]; full?: boolean };
const NOTED = new Set(["volume", "brightness", "appearance", "switch", "display", "bluetooth", "view", "show_desktop", "media_key", "window", "tile", "open_app", "quit_app", "open_url", "key", "type", "set_value", "press", "press_text", "text_change", "mouse", "applescript", "switch_tab", "audio", "wallpaper", "input_source", "spaces"]);

export async function noting(n: Caller, cmd: string, args: Record<string, unknown>, run: () => Promise<Reply>): Promise<Reply> {
  if (!NOTED.has(cmd)) return run();
  const windows = cmd === "window" || cmd === "tile" ? ((await n.call("windows", {}, 1500)).windows ?? []) as Frame[] : [];
  const front = goingBack?.front || current.front, r = await run();
  if (!r.ok) return r;
  const app = args.app ? String(args.app) : undefined, again = (c: string, a: Record<string, unknown>) => () => n.call(c, a);
  const note = (what: string, back: Back, o?: { opens?: boolean }) => noteChange(what, back, o);
  switch (cmd) {
    case "volume":
      if (typeof args.mute === "boolean") note(args.mute ? t("son coupé", "sound off") : t("son remis", "sound on"), again("volume", { mute: !args.mute }));
      else if (r.before !== r.volume) note(t(`volume passé de ${r.before} à ${r.volume}`, `volume from ${r.before} to ${r.volume}`), again("volume", { set: r.before }));
      break;
    case "brightness": if (r.before !== r.brightness) note(t(`luminosité passée de ${r.before} à ${r.brightness}`, `brightness from ${r.before} to ${r.brightness}`), again("brightness", { set: r.before })); break;
    case "appearance": if (r.before !== r.dark) note(r.dark ? t("mode sombre", "dark mode") : t("mode clair", "light mode"), again("appearance", { dark: !r.dark })); break;
    case "switch": if (r.before !== r.on) note(`${args.name} ${r.on ? t("activé", "on") : t("désactivé", "off")}`, again("switch", { name: args.name, on: r.before })); break;
    case "display": { const width = parseInt(String(r.before)); if (r.before !== r.now) note(t("taille de l'affichage", "display size"), width ? again("display", { width }) : null); break; }
    case "bluetooth": if (typeof args.on === "boolean") note(`Bluetooth ${args.on ? t("allumé", "on") : t("coupé", "off")}`, again("bluetooth", { on: !args.on })); break;
    case "view": if (args.name !== "close") note(t("vue affichée", "view shown"), again("view", { name: "close" })); break;
    case "show_desktop": note(t("bureau affiché", "desktop shown"), again("show_desktop", { on: args.on === false })); break;
    case "media_key": { const other = ({ next: "previous", previous: "next", playpause: "playpause" } as Record<string, string>)[String(args.key)]; if (other) note(t("lecture", "playback"), again("media_key", { key: other })); break; }
    case "window": case "tile": {
      const named = [args.app, ...(Array.isArray(args.apps) ? args.apps : [])].map((x) => String(x ?? "").toLowerCase()).filter(Boolean), of = r.app ? [...named, String(r.app).toLowerCase()] : named;
      const was = windows.filter((w) => of.includes(w.app.toLowerCase()) && w.frame?.[2] > 0);
      if (args.place === "fullscreen") note(t("plein écran", "full screen"), again("window", { app: r.app, place: "windowed" }));
      else if (args.place === "windowed") note(t("sortie du plein écran", "left full screen"), again("window", { app: r.app, place: "fullscreen" }));
      else note(t("fenêtres placées", "windows placed"), was.length ? async () => { for (const w of was) { const x = await n.call("window_frame", { app: w.app, title: w.title, index: w.index, frame: w.frame }); if (!x.ok) return x; } } : null);
      break;
    }
    case "open_app": {
      const name = String(r.name ?? args.name);
      // Quit as from its menu: an app with unsaved work asks first.
      if (r.launched) note(t(`${name} ouvert`, `${name} opened`), again("quit_app", { name }), { opens: true });
      else if (front && front !== name) note(t(`${name} passé devant`, `${name} brought forward`), again("open_app", { name: front }), { opens: true });
      break;
    }
    case "quit_app": note(t(`${args.name} quitté`, `${args.name} quit`), again("open_app", { name: args.name })); break;
    case "open_url": note(t(`page ouverte : ${String(args.url).slice(0, 80)}`, `page opened: ${String(args.url).slice(0, 80)}`), async () => {
      // Only that very page is closed: they may have moved on in the same window.
      const f = await n.call("front_window", {}, 800), key = (u: unknown) => String(u ?? "").replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "");
      return BROWSER.test(String(f.app ?? "")) && f.url && key(f.url) === key(r.url ?? args.url) ? n.call("key", { combo: "cmd+w", app: f.app }) : false;
    }); break;
    case "key": {
      const combo = String(args.combo ?? "").toLowerCase(), back = combo === "cmd+w" && BROWSER.test(app ?? front) ? "cmd+shift+t" : PAIRS[combo];
      if (!/^(?:escape|esc|left|right|up|down|cmd\+[ca,f])$/.test(combo)) note(t(`raccourci ${combo}${app ? ` dans ${app}` : ""}`, `shortcut ${combo}${app ? ` in ${app}` : ""}`), back ? again("key", { combo: back, ...(app ? { app } : {}) }) : null);
      break;
    }
    case "type": case "set_value": case "text_change": note(t(`texte écrit ou changé${app ? ` dans ${app}` : ""}`, `text written or changed${app ? ` in ${app}` : ""}`), null); break;
    default: note(`${cmd.replace(/_/g, " ")}${args.name || args.text ? ` ${String(args.name ?? args.text).slice(0, 40)}` : ""}${app ? t(` dans ${app}`, ` in ${app}`) : ""}`, null);
  }
  return r;
}
