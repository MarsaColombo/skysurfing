// What every action of the Mac is written with: its shape, the calls to macOS's own tools, the words it answers with.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { HOME, placeProblem, resolvePlace } from "./places.ts";
import type { Reply } from "./native.ts";

export type MacArgs = { path?: string; paths?: string[]; to?: string; name?: string; text?: string; query?: string; app?: string; place?: string; value?: number; change?: number; on?: boolean; when?: string; until?: string };
export type MacContext = {
  native: { call(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<Reply>; hud?(text: string, state?: string): void };
  said: string; // the user's own words
  ask?: (question: string) => Promise<string>;
  notify?: (text: string) => void; // a timer that ends says so
  signal?: AbortSignal;
};
export type MacResult = { ok: boolean; say?: string; error?: string; [key: string]: unknown };
export type Action = { about: string; needs?: (keyof MacArgs)[]; asks?: RegExp; reads?: true; shows?: "file" | "Notes" | "Calendar" | "Reminders" | "Music"; run: (a: MacArgs, c: MacContext) => Promise<MacResult> };

export const fr = () => /^fr/i.test(process.env.SKY_LOCALE ?? "fr");
export const t = (french: string, english: string) => (fr() ? french : english);
export const no = (french: string, english: string): MacResult => ({ ok: false, error: t(french, english) });
export const yes = (say: string, more: Record<string, unknown> = {}): MacResult => ({ ok: true, say, ...more });

export function sh(file: string, args: string[], o: { timeout?: number; input?: string; signal?: AbortSignal } = {}): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((done) => {
    const p = execFile(file, args, { timeout: o.timeout ?? 15_000, maxBuffer: 8 << 20, encoding: "utf8", signal: o.signal, env: { ...process.env, LANG: "fr_FR.UTF-8" } },
      (e, out, err) => done({ ok: !e, out: out.trim(), err: e ? (err.trim() || (e.killed ? "timed out" : e.message)).slice(0, 300) : "" }));
    p.stdin?.end(o.input ?? "");
  });
}
// AppleScript with its values given as arguments, so no word can become part of the script.
export async function script(source: string, args: string[] = [], timeout = 25_000): Promise<{ ok: boolean; out: string; err: string }> {
  const r = await sh("/usr/bin/osascript", ["-e", `on run argv\n${source}\nend run`, ...args], { timeout });
  if (/-1743|not auth?ori[sz]ed|pas autoris/i.test(r.err)) r.err = t("macOS ne me laisse pas piloter cette app : Réglages, Confidentialité et sécurité, Automatisation, SkySurfing.", "macOS doesn't let SkySurfing control that app: System Settings, Privacy & Security, Automation.");
  else if (r.err === "timed out") r.err = t("L'app n'a pas répondu à temps. macOS attend peut-être ton accord dans une fenêtre.", "The app didn't answer in time. macOS may be waiting for your permission in a window.");
  return r;
}
export const from = (r: { ok: boolean; err: string }, say: string, more: Record<string, unknown> = {}): MacResult => (r.ok ? yes(say, more) : { ok: false, error: r.err });
export const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
export const size = (n: number) => { const units = fr() ? ["octets", "Ko", "Mo", "Go", "To"] : ["bytes", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${i && n < 10 ? n.toFixed(1).replace(".", fr() ? "," : ".") : Math.round(n)} ${units[i]}`; };
export const nap = (ms: number) => new Promise((go) => setTimeout(go, ms));

export class Refused extends Error {}
export function place(said: string | undefined, use: "read" | "change" | "trash", exists = use !== "change"): string {
  if (!said) throw new Refused(t("Il manque le fichier ou le dossier.", "Which file or folder?"));
  const p = resolvePlace(said), bad = placeProblem(p, use);
  if (bad) throw new Refused(bad);
  if (exists && !existsSync(p)) throw new Refused(t(`Je ne trouve pas ${p.replace(HOME, "~")}`, `${p.replace(HOME, "~")} doesn't exist`));
  return p;
}
export const many = (a: MacArgs) => (a.paths?.length ? a.paths : a.path ? [a.path] : []);
export const short = (p: string) => p.replace(HOME, "~");
export const count = (n: number) => t(`${n} élément${n > 1 ? "s" : ""}`, `${n} item${n === 1 ? "" : "s"}`);
export const listOf = async (p: string) => (await readdir(p, { withFileTypes: true })).filter((e) => !e.name.startsWith("."));
export const setting = async (domain: string, key: string, on: boolean, restart: string) => { const r = await sh("/usr/bin/defaults", ["write", domain, key, "-bool", String(on)]); if (r.ok) await sh("/usr/bin/killall", [restart]); return r; };
export const fromNative = async (r: Reply, say: (r: Reply) => string): Promise<MacResult> => { const { id: _i, ms: _m, ok, error, ...rest } = r; return ok ? yes(say(r), rest) : { ok: false, error: error ?? "failed", ...(r.safety ? { safety: r.safety } : {}) }; };
export const appPath = async (name: string) => { for (const d of ["/Applications", "/System/Applications", "/System/Applications/Utilities", path.join(HOME, "Applications")]) { const p = path.join(d, `${name}.app`); if (existsSync(p)) return p; } return null; };
