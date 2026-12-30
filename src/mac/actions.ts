// What SkySurfing does on the Mac without clicking: files, screen, sound, network, system, time, clipboard, shortcuts.
// Each action is a fixed call to macOS's own tools, with its arguments passed as they are (never through a shell).
// The "mac" tool (src/brain/agent.ts) and the orders without a model (src/commands/mac-orders.ts) both run these.
import { backFile, changesSoFar, goBack, noteChange } from "./undo.ts";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { copyFile, cp, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { cpus, freemem, hostname, networkInterfaces, totalmem, uptime } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { HOME, placeProblem } from "./places.ts";
import { PANES, paneFor } from "./panes.ts";
import { count, fr, from, fromNative, appPath, lines, listOf, many, nap, no, place, Refused, script, setting, sh, short, size, t, yes, type Action, type MacArgs, type MacContext, type MacResult } from "./base.ts";
import { SYSTEM_ACTIONS } from "./system-actions.ts";
export { sh, size, type MacArgs, type MacContext, type MacResult };

// ---------- files ----------
// Never over something that is already there: "facture.pdf" becomes "facture 2.pdf".
export function freeName(p: string): string {
  if (!existsSync(p)) return p;
  const { dir, name, ext } = path.parse(p);
  for (let i = 2; ; i++) { const next = path.join(dir, `${name} ${i}${ext}`); if (!existsSync(next)) return next; }
}
async function moveTo(p: string, to: string): Promise<string> {
  const end = p.toLowerCase() === to.toLowerCase() ? to : freeName(to); // only the capitals change
  try { await rename(p, end); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e; // another disk: a copy, then the original goes to the Trash
    await cp(p, end, { recursive: true, errorOnExist: true, force: false }); await sh("/usr/bin/trash", [p]);
  }
  return end;
}
const remember = (what: string, back: () => Promise<void>) => noteChange(what, back, { file: true });
const movedBack = (done: [string, string][]) => async () => { for (const [was, now] of done.toReversed()) if (existsSync(now)) await moveTo(now, was); };

const KINDS: [string, string, RegExp][] = [
  ["Images", "Images", /\.(?:png|jpe?g|gif|heic|webp|tiff?|svg|bmp|raw|dng|psd|ai)$/i], ["Vidéos", "Videos", /\.(?:mp4|mov|mkv|avi|webm|m4v)$/i],
  ["Audio", "Audio", /\.(?:mp3|m4a|wav|aiff?|flac|ogg)$/i], ["Documents", "Documents", /\.(?:pdf|docx?|pages|txt|md|rtf|odt|epub|xlsx?|numbers|csv|pptx?|key)$/i],
  ["Archives", "Archives", /\.(?:zip|tar|gz|tgz|rar|7z|dmg|pkg|iso)$/i], ["Code", "Code", /\.(?:js|ts|tsx|jsx|py|swift|java|html|css|json|ya?ml|sh|go|rs|c|cpp|ipynb)$/i],
];
async function describe(p: string) { const s = await stat(p); return { path: short(p), kind: s.isDirectory() ? "folder" : "file", size: s.isDirectory() ? undefined : size(s.size), changed: s.mtime.toLocaleString(fr() ? "fr-FR" : "en-US", { dateStyle: "short", timeStyle: "short" }) }; }
async function textOf(p: string): Promise<{ ok: boolean; out: string; err: string }> {
  if (/\.(?:docx?|rtf|rtfd|odt|html?|webarchive|pages)$/i.test(p) && !/\.pages$/i.test(p)) return sh("/usr/bin/textutil", ["-convert", "txt", "-stdout", p]);
  if (/\.(?:pdf|pages|numbers|key|xlsx?|pptx?)$/i.test(p)) { // Spotlight already read these
    const r = await sh("/usr/bin/mdls", ["-raw", "-name", "kMDItemTextContent", p]);
    if (r.ok && r.out && r.out !== "(null)") return r;
    if (/\.pdf$/i.test(p)) return script(`use framework "PDFKit"\nuse scripting additions\nset d to current application's PDFDocument's alloc()'s initWithURL:(current application's NSURL's fileURLWithPath:(item 1 of argv))\nreturn (d's |string|()) as text`.replace(/^use .*\n/gm, ""), [p]);
    return { ok: false, out: "", err: t("Je ne peux pas lire ce format sans ouvrir l'app.", "This format can't be read without opening its app.") };
  }
  const b = await readFile(p);
  return b.subarray(0, 4000).includes(0) ? { ok: false, out: "", err: t("Ce n'est pas un fichier de texte.", "Not a text file.") } : { ok: true, out: b.toString("utf8"), err: "" };
}

// ---------- time ----------
type Timer = { id: number; ends: number; label: string; handle: NodeJS.Timeout };
const timers: Timer[] = []; let timerId = 0;
let awake: ChildProcess | null = null, recording: ChildProcess | null = null;
const when = (s: string | undefined): Date | null => { if (!s) return null; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T09:00` : s); return Number.isNaN(+d) ? null : d; };
const parts = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()].map(String);
// Built from numbers: AppleScript reads written dates differently in every language. Day 1 first, or 31 rolls over.
const DATE = (v: string, i: number) => `set ${v} to current date\nset day of ${v} to 1\nset year of ${v} to (item ${i} of argv) as integer\nset month of ${v} to (item ${i + 1} of argv) as integer\nset day of ${v} to (item ${i + 2} of argv) as integer\nset time of ${v} to (item ${i + 3} of argv) as integer`;
export const spokenDate = (d: Date) => {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), gap = Math.round((day(d) - day(new Date())) / 864e5);
  const hour = d.toLocaleTimeString(fr() ? "fr-FR" : "en-US", { hour: "2-digit", minute: "2-digit" });
  return `${gap === 0 ? t("aujourd'hui", "today") : gap === 1 ? t("demain", "tomorrow") : d.toLocaleDateString(fr() ? "fr-FR" : "en-US", { weekday: "long", day: "numeric", month: "long" })} ${t("à", "at")} ${hour}`;
};
const lasting = (ms: number) => { const m = Math.round(ms / 60000); return ms < 60000 ? t(`${Math.round(ms / 1000)} secondes`, `${Math.round(ms / 1000)} seconds`) : m < 60 ? `${m} minute${m > 1 ? "s" : ""}` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`; };

// ---------- system ----------
const wifiPort = async () => (await sh("/usr/sbin/networksetup", ["-listallhardwareports"])).out.match(/Wi-Fi\nDevice: (\w+)/)?.[1];
// An edition built on SkySurfing adds its own actions in extensions/index.ts, a folder this repository doesn't have (docs/extending.md).
// It is read beside src/ only, never from a user's folder: in the app, the signature covers it.
const EXTENSION = path.resolve(import.meta.dirname, "../../extensions/index.ts");
const EXTRA: Record<string, Action> = existsSync(EXTENSION) ? (await import(pathToFileURL(EXTENSION).href)).actions : {};
export const ACTIONS: Record<string, Action> = {
  ...EXTRA, // first: a built-in action can't be replaced
  ...SYSTEM_ACTIONS,
  // files
  find_files: { shows: "file", about: "query (words of the name or the text inside), path to look in; on: true shows the latest in the Finder", needs: ["query"], reads: true, run: async (a) => {
    const base = a.path ? place(a.path, "read") : HOME;
    const word = a.query!.replace(/["\\*]/g, " ").trim(), all = word.split(/\s+/).filter(Boolean);
    const find = (q: string) => sh("/usr/bin/mdfind", ["-onlyin", base, q]);
    let found = lines((await find(all.map((w) => `kMDItemFSName == "*${w}*"cd`).join(" && "))).out);
    if (!found.length) found = lines((await find(`kMDItemTextContent == "${all.join(" ")}"cd`)).out);
    const mine = found.filter((p) => !placeProblem(p, "read") && !/\/(?:node_modules|\.git|Library|\.[^/]+)\//.test(p));
    const dated = (await Promise.all(mine.slice(0, 200).map(async (p) => ({ p, at: (await stat(p).catch(() => null))?.mtimeMs ?? 0 })))).sort((x, y) => y.at - x.at);
    return yes(mine.length ? t(`${mine.length} trouvé${mine.length > 1 ? "s" : ""}, le plus récent : ${path.basename(dated[0].p)}`, `${mine.length} found, latest: ${path.basename(dated[0].p)}`) : t("Rien trouvé.", "Nothing found."), { count: mine.length, files: dated.slice(0, 20).map((x) => short(x.p)), ...(a.on && dated.length ? { path: dated[0].p } : {}) });
  } },
  list: { about: "path: what a folder holds, newest first", needs: ["path"], reads: true, run: async (a) => {
    const p = place(a.path, "read"), all = await listOf(p);
    const rows = (await Promise.all(all.slice(0, 400).map(async (e) => ({ e, s: await stat(path.join(p, e.name)).catch(() => null) })))).sort((x, y) => (y.s?.mtimeMs ?? 0) - (x.s?.mtimeMs ?? 0));
    return yes(t(`${count(all.length)} dans ${path.basename(p)}`, `${count(all.length)} in ${path.basename(p)}`), { count: all.length, items: rows.slice(0, 60).map(({ e, s }) => `${e.name}${e.isDirectory() ? "/" : ` (${size(s?.size ?? 0)})`}`) });
  } },
  info: { about: "path: size, dates, kind", needs: ["path"], reads: true, run: async (a) => {
    const p = place(a.path, "read"), d = await describe(p);
    if (d.kind === "folder") d.size = size(Number((await sh("/usr/bin/du", ["-sk", p], { timeout: 30_000 })).out.split(/\s/)[0] || 0) * 1024);
    return yes(`${path.basename(p)} : ${d.size}, ${t("modifié le", "changed")} ${d.changed}`, d);
  } },
  read_file: { about: "path: the text of a document (txt, pdf, docx, rtf, csv…)", needs: ["path"], reads: true, run: async (a) => {
    const p = place(a.path, "read"), r = await textOf(p);
    return r.ok ? { ok: true, path: short(p), text: r.out.slice(0, 12_000), truncated: r.out.length > 12_000 } : { ok: false, error: r.err };
  } },
  selection: { about: "the files selected in the Finder", reads: true, run: async () => {
    const r = await script(`tell application "Finder" to set s to selection as alias list\nset o to ""\nrepeat with f in s\nset o to o & POSIX path of f & linefeed\nend repeat\nreturn o`);
    return from(r, count(lines(r.out).length), { files: lines(r.out).map(short) });
  } },
  open_file: { about: "path, app: opens a file or folder", needs: ["path"], run: async (a, c) => {
    const p = place(a.path, "read");
    // Opening one of these runs it. An app is opened with open_app, which only knows installed ones.
    if (/\.(?:app|command|tool|terminal|workflow|scpt|scptd|applescript|jar|shortcut|mobileconfig|inetloc|fileloc)$/i.test(p) || (!path.extname(p) && (await stat(p)).isFile() && (await stat(p)).mode & 0o111)) return no(`${path.basename(p)} est un programme : ouvre-le toi-même.`, `${path.basename(p)} is a program: open it yourself.`);
    return fromNative(await c.native.call("open_url", { url: pathToFileURL(p).href, app: a.app }), () => t(`${path.basename(p)} est ouvert.`, `${path.basename(p)} is open.`));
  } },
  reveal: { shows: "file", about: "path: shows it in the Finder", needs: ["path"], run: async (a) => { const p = place(a.path, "read"); return yes(t(`Voilà ${path.basename(p)}.`, `Here is ${path.basename(p)}.`), { path: short(p) }); } },
  new_folder: { shows: "file", about: "path", needs: ["path"], run: async (a) => {
    const p = freeName(place(a.path, "change")); await mkdir(p, { recursive: true });
    remember(t("le dossier créé", "the new folder"), async () => { await sh("/usr/bin/trash", [p]); });
    return yes(t(`Dossier « ${path.basename(p)} » créé.`, `Folder “${path.basename(p)}” created.`), { path: short(p) });
  } },
  new_file: { shows: "file", about: "path, text: a new text file (never over another one)", needs: ["path"], run: async (a) => {
    const p = freeName(place(a.path, "change")); await mkdir(path.dirname(p), { recursive: true }); await writeFile(p, a.text ?? "", { flag: "wx" });
    remember(t("le fichier créé", "the new file"), async () => { await sh("/usr/bin/trash", [p]); });
    return yes(t(`« ${path.basename(p)} » est créé.`, `“${path.basename(p)}” is created.`), { path: short(p) });
  } },
  rename: { shows: "file", about: "path, name (the new name; the ending is kept)", needs: ["path", "name"], run: async (a) => {
    const p = place(a.path, "trash"), name = a.name!.replace(/[/:]/g, "-").trim();
    if (!name || name.startsWith(".")) return no("Ce nom ne va pas.", "That name won't do.");
    const ext = path.extname(p), to = await moveTo(p, path.join(path.dirname(p), ext && !path.extname(name) ? name + ext : name));
    remember(t("le nouveau nom", "the new name"), movedBack([[p, to]]));
    return yes(t(`Renommé en « ${path.basename(to)} ».`, `Renamed “${path.basename(to)}”.`), { path: short(to) });
  } },
  move: { shows: "file", about: "path or paths, to (a folder, made if missing)", needs: ["to"], run: async (a, c) => {
    const files = many(a).map((x) => place(x, "trash")), dir = place(a.to, "change", false);
    if (!files.length) return no("Il manque les fichiers.", "Which files?");
    await mkdir(dir, { recursive: true });
    const done: [string, string][] = [];
    try { for (const f of files) { if (c.signal?.aborted) break; if (path.dirname(f) !== dir) done.push([f, await moveTo(f, path.join(dir, path.basename(f)))]); } }
    finally { if (done.length) remember(t("le déplacement", "the move"), movedBack(done)); }
    return yes(t(`${count(done.length)} dans ${path.basename(dir)}.`, `${count(done.length)} moved to ${path.basename(dir)}.`), { moved: done.length, path: short(done[0]?.[1] ?? dir) });
  } },
  copy: { shows: "file", about: "path or paths, to (a folder; same folder: a duplicate)", run: async (a) => {
    const files = many(a).map((x) => place(x, "read")), done: string[] = [];
    if (!files.length) return no("Il manque les fichiers.", "Which files?");
    const dir = a.to ? place(a.to, "change", false) : null; if (dir) await mkdir(dir, { recursive: true });
    for (const f of files) { const to = freeName(path.join(dir ?? place(path.dirname(f), "change"), path.basename(f)));
      if ((await stat(f)).isDirectory()) await cp(f, to, { recursive: true, errorOnExist: true, force: false }); else await copyFile(f, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE); done.push(to); }
    remember(t("la copie", "the copy"), async () => { await sh("/usr/bin/trash", done); });
    return yes(t(`${count(done.length)} copié${done.length > 1 ? "s" : ""}.`, `${count(done.length)} copied.`), { files: done.map(short), path: short(done[0]) });
  } },
  trash: { about: "path or paths: to the Trash (can be put back)", asks: /supprim|efface|jet(?:te|er)|corbeille|poubelle|enl[èe]v|vire|retire|d[ée]sinstall|nettoie|nettoy|delete|remove|trash|uninstall|clean/i, run: async (a) => {
    const files = many(a).map((x) => place(x, "trash"));
    if (!files.length) return no("Il manque les fichiers.", "Which files?");
    const r = await sh("/usr/bin/trash", files, { timeout: 60_000 });
    if (r.ok) remember(t("la mise à la corbeille", "what went to the Trash"), async () => {
      for (const f of files) { const there = path.join(HOME, ".Trash", path.basename(f)); if (!existsSync(there)) throw new Refused(t(`${path.basename(f)} a changé de nom dans la corbeille : remets-le depuis la corbeille.`, `${path.basename(f)} has another name in the Trash: put it back from there.`)); await moveTo(there, f); }
    });
    return from(r, t(`${files.length === 1 ? path.basename(files[0]) : count(files.length)} à la corbeille.`, `${files.length === 1 ? path.basename(files[0]) : count(files.length)} in the Trash.`));
  } },
  undo_files: { about: "puts back what the last file action changed", run: async () => {
    const last = await backFile();
    return last ? yes(t(`C'est annulé : ${last}.`, `Undone: ${last}.`)) : no("Je n'ai rien à annuler sur les fichiers.", "No file action to undo.");
  } },
  undo_last: { about: "takes back what the last order changed on this Mac; left: what you still have to take back another way. Again: the order before", run: () => back("undo") },
  redo_last: { about: "does again what undo_last just took back", run: () => back("redo") },
  empty_trash: { about: "for good", asks: /(?:vid|supprim|nettoi|nettoy|empty|clear).*(?:corbeille|poubelle|trash)|(?:corbeille|poubelle).*(?:vid)/i, run: async () => from(await script(`tell application "Finder"\nif (count of items of trash) > 0 then empty trash without security\nend tell`, [], 60_000), t("La corbeille est vide.", "The Trash is empty.")) },
  zip: { shows: "file", about: "path or paths, name", run: async (a) => {
    const files = many(a).map((x) => place(x, "read")); if (!files.length) return no("Il manque les fichiers.", "Which files?");
    const dir = path.dirname(files[0]), out = freeName(path.join(place(dir, "change"), `${(a.name ?? (files.length === 1 ? path.parse(files[0]).name : "Archive")).replace(/[/:]/g, "-").replace(/\.zip$/, "")}.zip`));
    if (files.some((f) => path.dirname(f) !== dir)) return no("Ces fichiers ne sont pas dans le même dossier.", "Those files are in different folders.");
    const r = await new Promise<{ ok: boolean; err: string }>((ok) => execFile("/usr/bin/zip", ["-r", "-q", "-X", out, ...files.map((f) => `./${path.basename(f)}`)], { cwd: dir, timeout: 120_000 }, (e, _o, err) => ok({ ok: !e, err: err || e?.message || "" })));
    if (r.ok) remember(t("l'archive", "the archive"), async () => { await sh("/usr/bin/trash", [out]); });
    return from(r, t(`« ${path.basename(out)} » est prêt.`, `“${path.basename(out)}” is ready.`), { path: short(out) });
  } },
  unzip: { shows: "file", about: "path", needs: ["path"], run: async (a) => {
    const p = place(a.path, "read"), out = freeName(path.join(place(path.dirname(p), "change"), path.parse(p).name)); await mkdir(out);
    const r = await sh("/usr/bin/ditto", ["-x", "-k", p, out], { timeout: 120_000 });
    if (!r.ok) { await sh("/usr/bin/trash", [out]); return no("Cette archive ne s'ouvre pas.", "That archive won't open."); }
    remember(t("le dossier décompressé", "the unzipped folder"), async () => { await sh("/usr/bin/trash", [out]); });
    return yes(t(`Décompressé dans « ${path.basename(out)} ».`, `Unzipped into “${path.basename(out)}”.`), { path: short(out) });
  } },
  tidy: { shows: "file", about: "path: sorts a folder's loose files into Images, Documents, Archives…", needs: ["path"], run: async (a, c) => {
    const p = place(a.path, "change", true), done: [string, string][] = [];
    try { for (const e of await listOf(p)) { const k = e.isFile() && KINDS.find(([, , re]) => re.test(e.name)); if (!k || c.signal?.aborted) continue;
      const dir = path.join(p, t(k[0], k[1])); await mkdir(dir, { recursive: true }); done.push([path.join(p, e.name), await moveTo(path.join(p, e.name), path.join(dir, e.name))]); } }
    finally { if (done.length) remember(t("le rangement", "the tidying"), movedBack(done)); }
    return yes(done.length ? t(`${count(done.length)} rangé${done.length > 1 ? "s" : ""}. Dis « annule le rangement » pour revenir.`, `${count(done.length)} sorted. Say “undo” to go back.`) : t("Rien à ranger.", "Nothing to sort."), { moved: done.length, path: short(done[0] ? path.dirname(done[0][1]) : p) });
  } },
  biggest: { about: "path: what takes the most room", reads: true, run: async (a) => {
    const p = a.path ? place(a.path, "read") : HOME, r = await sh("/usr/bin/du", ["-kxd", "1", p], { timeout: 60_000 }), files = (await listOf(p)).filter((e) => e.isFile());
    const rows = [...lines(r.out).map((l) => l.split("\t")).filter(([, d]) => d && d !== p).map(([k, d]) => [Number(k) * 1024, short(d)] as const),
      ...(await Promise.all(files.map(async (f) => [(await stat(path.join(p, f.name)).catch(() => null))?.size ?? 0, short(path.join(p, f.name))] as const)))].sort((x, y) => y[0] - x[0]).slice(0, 12);
    if (!rows.length) return no("Je n'ai pas pu mesurer ce dossier.", "Couldn't measure that folder.");
    return yes(t(`Le plus gros : ${path.basename(rows[0][1])}, ${size(rows[0][0])}`, `Biggest: ${path.basename(rows[0][1])}, ${size(rows[0][0])}`), { items: rows.map(([n, d]) => `${d} ${size(n)}`) });
  } },
  convert: { shows: "file", about: "path, to (jpg, png, heic, tiff, pdf; docx, rtf, txt, html; m4a, wav, aiff), value (widest side in pixels, images)", needs: ["path", "to"], run: async (a) => {
    const p = place(a.path, "read"), ext = a.to!.toLowerCase().replace(/^.*\./, "").replace("jpeg", "jpg"), out = freeName(path.join(place(path.dirname(p), "change"), `${path.parse(p).name}.${ext}`));
    const sips: Record<string, string> = { jpg: "jpeg", png: "png", heic: "heic", tiff: "tiff", pdf: "pdf", gif: "gif" }, sound: Record<string, string[]> = { m4a: ["-f", "m4af", "-d", "aac"], wav: ["-f", "WAVE", "-d", "LEI16"], aiff: ["-f", "AIFF", "-d", "BEI16"] };
    const image = /\.(?:png|jpe?g|gif|heic|webp|tiff?|bmp|pdf|psd)$/i.test(p);
    const r = image && sips[ext] ? await sh("/usr/bin/sips", ["-s", "format", sips[ext], ...(a.value ? ["-Z", String(Math.round(a.value))] : []), p, "--out", out], { timeout: 60_000 })
      : sound[ext] && /\.(?:mp3|m4a|wav|aiff?|flac|caf|aac)$/i.test(p) ? await sh("/usr/bin/afconvert", [...sound[ext], p, out], { timeout: 120_000 })
      : ["docx", "rtf", "txt", "html", "odt"].includes(ext) ? await sh("/usr/bin/textutil", ["-convert", ext, "-output", out, p]) : null;
    if (!r) return no(`Je ne sais pas faire un ${ext} de ce fichier.`, `Can't make a ${ext} from that file.`);
    if (!r.ok || !existsSync(out)) return { ok: false, error: r.err || "conversion failed" };
    remember(t("la conversion", "the converted file"), async () => { await sh("/usr/bin/trash", [out]); });
    return yes(t(`« ${path.basename(out)} » est prêt.`, `“${path.basename(out)}” is ready.`), { path: short(out) });
  } },
  // screen
  screenshot: { shows: "file", about: "place: screen (default), area (the user draws it), clipboard", run: async (a) => {
    const now = new Date(), stamp = `${now.toLocaleDateString("sv")} ${now.toLocaleTimeString("sv").replace(/:/g, ".")}`, out = freeName(path.join(HOME, "Desktop", `${t("Capture", "Screenshot")} ${stamp}.png`));
    const board = a.place === "clipboard", r = await sh("/usr/sbin/screencapture", [...(a.place === "area" ? ["-i"] : ["-x"]), ...(board ? ["-c"] : [out])], { timeout: 60_000 });
    if (!r.ok || (!board && !existsSync(out))) return no("La capture n'a pas marché. Vérifie l'autorisation Enregistrement de l'écran.", "No screenshot. Check the Screen Recording permission.");
    return yes(board ? t("Capture copiée.", "Screenshot copied.") : t("Capture sur le bureau.", "Screenshot on the desktop."), board ? {} : { path: short(out) });
  } },
  record_screen: { about: "on: false stops; value: seconds at most (default 60)", run: async (a) => {
    if (a.on === false) { if (!recording) return no("Je n'enregistre pas l'écran.", "Not recording."); recording.kill("SIGINT"); recording = null; await nap(800); return yes(t("Enregistrement sur le bureau.", "Recording on the desktop.")); }
    if (recording) return no("J'enregistre déjà l'écran.", "Already recording.");
    const now = new Date(), out = freeName(path.join(HOME, "Desktop", `${t("Enregistrement", "Recording")} ${now.toLocaleDateString("sv")} ${now.toLocaleTimeString("sv").replace(/:/g, ".")}.mov`)), s = Math.min(600, Math.max(1, Math.round(a.value ?? 60)));
    const p = recording = spawn("/usr/sbin/screencapture", ["-x", "-v", `-V${s}`, out], { stdio: "ignore" });
    p.on("exit", () => { if (recording === p) recording = null; });
    await nap(700); if (recording !== p) return no("L'enregistrement n'a pas démarré. Vérifie l'autorisation Enregistrement de l'écran.", "Recording didn't start. Check the Screen Recording permission.");
    return yes(t(`J'enregistre l'écran, ${lasting(s * 1000)} au plus.`, `Recording the screen, ${lasting(s * 1000)} at most.`), { path: short(out) });
  } },
  brightness: { about: "value 0 to 100, or change (+10, -10)", run: async (a, c) => fromNative(await c.native.call("brightness", { set: a.value === undefined ? undefined : Math.max(8, a.value), change: a.change }), (r) => t(`Luminosité à ${r.brightness} %`, `Brightness ${r.brightness}%`)) },
  wallpaper: { about: "path of a picture", needs: ["path"], run: async (a, c) => fromNative(await c.native.call("wallpaper", { path: place(a.path, "read") }), () => t("Fond d'écran changé.", "Wallpaper changed.")) },
  lock: { about: "locks the screen", run: async (_a, c) => fromNative(await c.native.call("key", { combo: "cmd+ctrl+q" }), () => t("Verrouillé.", "Locked.")) },
  sleep_screen: { about: "turns the screen off", run: async () => from(await sh("/usr/bin/pmset", ["displaysleepnow"]), t("Écran éteint.", "Screen off.")) },
  sleep: { about: "puts the Mac to sleep", asks: /veille|dors|dormir|endors|endormir|sleep/i, run: async () => from(await sh("/usr/bin/pmset", ["sleepnow"]), t("Bonne nuit.", "Good night.")) },
  keep_awake: { about: "value: minutes (none: until told); on: false ends it", run: async (a) => {
    awake?.kill(); awake = null; if (a.on === false) return yes(t("Le Mac peut se mettre en veille.", "The Mac may sleep again."));
    const p = awake = spawn("/usr/bin/caffeinate", ["-di", "-w", String(process.pid), ...(a.value ? ["-t", String(Math.round(a.value * 60))] : [])], { stdio: "ignore" }); p.on("exit", () => { if (awake === p) awake = null; });
    return yes(a.value ? t(`Le Mac reste allumé ${lasting(a.value * 60000)}.`, `Staying awake for ${lasting(a.value * 60000)}.`) : t("Le Mac reste allumé jusqu'à ce que tu dises stop.", "Staying awake until you say so."));
  } },
  window: { about: "place: left, right, top, bottom, top-left…, center, fill, fullscreen, windowed; app", needs: ["place"], run: async (a, c) => fromNative(await c.native.call("window", { place: a.place, app: a.app }), () => t("Fenêtre placée.", "Window placed.")) },
  // sound
  media: { about: "place: playpause, next, previous (whatever is playing)", needs: ["place"], run: async (a, c) => fromNative(await c.native.call("media_key", { key: a.place }), () => ({ next: t("Suivant.", "Next."), previous: t("Précédent.", "Previous.") })[a.place!] ?? t("C'est fait.", "Done.")) },
  play_music: { shows: "Music", about: "query: a song, album or artist of the Music app's library", needs: ["query"], run: async (a) => {
    const r = await script(`tell application "Music"\nset hits to (search library playlist 1 for (item 1 of argv))\nif hits is {} then return ""\nplay (item 1 of hits)\nreturn (name of current track) & " – " & (artist of current track)\nend tell`, [a.query!]);
    return r.ok && !r.out ? no(`Rien dans ta bibliothèque Musique pour « ${a.query} ».`, `Nothing in your Music library for “${a.query}”.`) : from(r, r.out);
  } },
  sound_output: { about: "name of a speaker or headset (none: lists them)", run: async (a, c) => fromNative(await c.native.call("audio", { name: a.name }), (r) => t(`Son sur ${r.current}.`, `Sound on ${r.current}.`)) },
  sound_input: { about: "name of a microphone (none: lists them)", run: async (a, c) => fromNative(await c.native.call("audio", { name: a.name, input: true }), (r) => t(`Micro : ${r.current}.`, `Microphone: ${r.current}.`)) },
  mic_level: { about: "value 0 to 100 (0 mutes the microphone)", needs: ["value"], run: async (a) => { const v = String(Math.max(0, Math.min(100, Math.round(a.value!)))); return from(await script("set volume input volume ((item 1 of argv) as integer)", [v]), v === "0" ? t("Micro coupé.", "Microphone muted.") : t(`Micro à ${v} %.`, `Microphone at ${v}%.`)); } },
  read_aloud: { about: "text: reads it out loud", needs: ["text"], run: async (a, c) => from(await sh("/usr/bin/say", ["-f", "-"], { timeout: 300_000, signal: c.signal, input: a.text!.slice(0, 4000) }), "") },
  // network
  wifi: { about: "on: true or false (none: its state)", run: async (a) => {
    const port = await wifiPort(); if (!port) return no("Ce Mac n'a pas de Wi-Fi.", "No Wi-Fi on this Mac.");
    if (a.on !== undefined) { const r = await sh("/usr/sbin/networksetup", ["-setairportpower", port, a.on ? "on" : "off"]); if (!r.ok || /error|unable/i.test(r.out)) return { ok: false, error: r.err || r.out }; }
    const on = /: On/.test((await sh("/usr/sbin/networksetup", ["-getairportpower", port])).out);
    if (a.on !== undefined && on !== a.on) return no("Le Wi-Fi n'a pas changé.", "Wi-Fi didn't change.");
    return yes(on ? t("Le Wi-Fi est allumé.", "Wi-Fi is on.") : t("Le Wi-Fi est coupé.", "Wi-Fi is off."), { on });
  } },
  bluetooth: { about: "on: true or false (none: its state)", run: async (a, c) => fromNative(await c.native.call("bluetooth", { on: a.on }), (r) => r.on ? t("Le Bluetooth est allumé.", "Bluetooth is on.") : t("Le Bluetooth est coupé.", "Bluetooth is off.")) },
  network: { about: "addresses, and whether the Internet answers", reads: true, run: async () => {
    const ips = Object.entries(networkInterfaces()).flatMap(([n, v]) => (v ?? []).filter((x) => x.family === "IPv4" && !x.internal).map((x) => `${n} ${x.address}`)), p = await sh("/sbin/ping", ["-c", "2", "-t", "4", "1.1.1.1"]);
    const ms = p.out.match(/= [\d.]+\/([\d.]+)/)?.[1];
    return yes(`${ms ? t(`Internet répond en ${Math.round(Number(ms))} ms`, `Internet answers in ${Math.round(Number(ms))} ms`) : t("Internet ne répond pas", "No answer from the Internet")}. ${t("Adresse", "Address")} : ${ips[0]?.split(" ")[1] ?? "—"}`, { online: !!ms, ips });
  } },
  // system
  battery: { about: "charge", reads: true, run: async () => { const r = await sh("/usr/bin/pmset", ["-g", "batt"]), m = r.out.match(/(\d+)%; (\w+)/);
    return m ? yes(t(`Batterie à ${m[1]} %${/^charg/.test(m[2]) ? ", en charge" : ""}.`, `Battery at ${m[1]}%${/^charg/.test(m[2]) ? ", charging" : ""}.`), { percent: Number(m[1]), state: m[2] }) : yes(t("Ce Mac n'a pas de batterie, il est sur secteur.", "This Mac has no battery.")); } },
  disk: { about: "free room", reads: true, run: async () => { const [, total, , free] = lines((await sh("/bin/df", ["-k", HOME])).out).at(-1)!.split(/\s+/); return yes(t(`${size(Number(free) * 1024)} libres sur ${size(Number(total) * 1024)}.`, `${size(Number(free) * 1024)} free of ${size(Number(total) * 1024)}.`)); } },
  system_info: { about: "model, macOS, chip, memory, uptime", reads: true, run: async () => {
    const [v, chip] = await Promise.all([sh("/usr/bin/sw_vers", ["-productVersion"]), sh("/usr/sbin/sysctl", ["-n", "machdep.cpu.brand_string"])]);
    return yes(t(`macOS ${v.out}, ${chip.out}, ${Math.round(totalmem() / 2 ** 30)} Go de mémoire, allumé depuis ${lasting(uptime() * 1000)}.`, `macOS ${v.out}, ${chip.out}, ${Math.round(totalmem() / 2 ** 30)} GB of memory, up ${lasting(uptime() * 1000)}.`), { name: hostname(), cores: cpus().length, freeMemory: size(freemem()) });
  } },
  busiest: { about: "apps using the most processor and memory", reads: true, run: async () => {
    const seen = new Map<string, { cpu: number; mem: number }>();
    for (const l of lines((await sh("/bin/ps", ["-axo", "pcpu=,rss=,comm="])).out)) { const m = l.match(/^([\d.,]+)\s+(\d+)\s+(.+)$/); if (!m) continue; const n = m[3].match(/\/([^/]+)\.app\//)?.[1] ?? path.basename(m[3]), x = seen.get(n) ?? { cpu: 0, mem: 0 }; seen.set(n, { cpu: x.cpu + Number(m[1].replace(",", ".")), mem: x.mem + Number(m[2]) * 1024 }); }
    const top = (k: "cpu" | "mem") => [...seen].sort((x, y) => y[1][k] - x[1][k]).slice(0, 6), [c, m] = [top("cpu"), top("mem")];
    return yes(t(`${c[0][0]} travaille le plus (${Math.round(c[0][1].cpu)} %), ${m[0][0]} prend ${size(m[0][1].mem)}.`, `${c[0][0]} works hardest (${Math.round(c[0][1].cpu)}%), ${m[0][0]} uses ${size(m[0][1].mem)}.`), { processor: c.map(([n, x]) => `${n} ${Math.round(x.cpu)}%`), memory: m.map(([n, x]) => `${n} ${size(x.mem)}`) });
  } },
  force_quit: { about: "app that no longer answers (unsaved work is lost)", needs: ["app"], asks: /forc|bloqu|plant|r[ée]pond (?:plus|pas)|tue|kill|frozen|stuck|not responding/i, run: async (a, c) => {
    const r = await c.native.call("apps"), hit = ((r.apps as { name: string; file?: string; pid?: number }[] | undefined) ?? []).find((x) => [x.name, x.file].some((n) => n?.toLowerCase() === a.app!.toLowerCase()));
    if (!hit?.pid) return no(`${a.app} ne tourne pas.`, `${a.app} isn't running.`);
    if (/^(?:finder|dock|loginwindow|skysurfing)$/i.test(hit.file || hit.name)) return no(`${hit.name} doit rester ouvert.`, `${hit.name} has to stay.`);
    process.kill(hit.pid, "SIGKILL"); return yes(t(`${hit.name} est fermé de force.`, `${hit.name} was forced to quit.`));
  } },
  restart: { about: "restarts the Mac", asks: /red[ée]marr|restart|reboot/i, run: async () => from(await script(`tell application "System Events" to restart`), t("Je redémarre le Mac.", "Restarting.")) },
  shut_down: { about: "turns the Mac off", asks: /[ée]tei(?:ns|ndre|gne).*(?:mac|ordi)|shut ?down|turn off (?:the |my )?(?:mac|computer)/i, run: async () => from(await script(`tell application "System Events" to shut down`), t("J'éteins le Mac.", "Shutting down.")) },
  log_out: { about: "closes the session", asks: /(?:ferme|quitte).*session|d[ée]connecte.*session|log ?out/i, run: async () => from(await script(`tell application "System Events" to log out`), t("Je ferme la session.", "Logging out.")) },
  settings: { about: `name of a page of System Settings (${Object.keys(PANES).join(", ")})`, run: async (a, c) => {
    const p = a.name ? paneFor(a.name) : null; if (a.name && !p) return no(`Je ne connais pas la page « ${a.name} » des réglages.`, `No “${a.name}” page in System Settings.`);
    return fromNative(await c.native.call("open_url", { url: `x-apple.systempreferences:${p?.id ?? ""}` }), () => t(`Réglages ouverts${p ? ` : ${p.fr}` : ""}.`, `Settings open${p ? `: ${p.en}` : ""}.`));
  } },
  dock_autohide: { about: "on: the Dock hides by itself", needs: ["on"], run: async (a) => from(await setting("com.apple.dock", "autohide", a.on!, "Dock"), a.on ? t("Le Dock se cache tout seul.", "The Dock hides itself.") : t("Le Dock reste affiché.", "The Dock stays.")) },
  hidden_files: { about: "on: the Finder shows hidden files", needs: ["on"], run: async (a) => from(await setting("com.apple.finder", "AppleShowAllFiles", a.on!, "Finder"), a.on ? t("Les fichiers cachés sont visibles.", "Hidden files are shown.") : t("Les fichiers cachés sont masqués.", "Hidden files are hidden.")) },
  file_endings: { about: "on: the Finder shows every file's ending (.pdf…)", needs: ["on"], run: async (a) => from(await setting("NSGlobalDomain", "AppleShowAllExtensions", a.on!, "Finder"), a.on ? t("Les extensions sont visibles.", "File endings are shown.") : t("Les extensions sont masquées.", "File endings are hidden.")) },
  disks: { about: "disks and keys plugged in", reads: true, run: async () => { const all = (await listOf("/Volumes")).map((e) => e.name); return yes(all.join(", "), { disks: all }); } },
  eject: { about: "name of a disk (none: all of them)", run: async (a) => {
    const all = (await readdir("/Volumes", { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name), want = all.filter((n) => !a.name || n.toLowerCase().includes(a.name.toLowerCase()));
    if (!want.length) return no("Aucun disque à éjecter.", "No disk to eject.");
    for (const n of want) { const r = await sh("/usr/sbin/diskutil", ["eject", path.join("/Volumes", n)], { timeout: 30_000 }); if (!r.ok) return no(`${n} est encore utilisé.`, `${n} is still in use.`); }
    return yes(t(`${want.join(", ")} : tu peux débrancher.`, `${want.join(", ")}: safe to unplug.`));
  } },
  installed_apps: { about: "names of the installed apps, to check one; to SHOW the apps, use view apps", reads: true, run: async () => { const all = (await Promise.all(["/Applications", "/System/Applications", path.join(HOME, "Applications")].map((d) => readdir(d).catch(() => [])))).flat().filter((n) => n.endsWith(".app")).map((n) => n.slice(0, -4)).sort(); return yes(t(`${all.length} apps.`, `${all.length} apps.`), { apps: all }); } },
  app_info: { about: "app: version, size, where it is", needs: ["app"], reads: true, run: async (a) => {
    const p = await appPath(a.app!); if (!p) return no(`${a.app} n'est pas installée.`, `${a.app} isn't installed.`);
    const [v, d] = await Promise.all([sh("/usr/bin/defaults", ["read", `${p}/Contents/Info`, "CFBundleShortVersionString"]), sh("/usr/bin/du", ["-sk", p], { timeout: 30_000 })]);
    return yes(`${a.app} ${v.out}, ${size(Number(d.out.split(/\s/)[0]) * 1024)}`, { path: p, version: v.out });
  } },
  // time
  date: { about: "today's date and the time", reads: true, run: async () => { const d = new Date(); return yes(`${d.toLocaleDateString(fr() ? "fr-FR" : "en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${d.toLocaleTimeString(fr() ? "fr-FR" : "en-US", { hour: "2-digit", minute: "2-digit" })}`, { iso: d.toISOString() }); } },
  timer: { about: "value: minutes; text: what it is for", needs: ["value"], run: async (a, c) => {
    const ms = Math.round(a.value! * 60000); if (!(ms >= 1000 && ms <= 864e5)) return no("Un minuteur va d'une seconde à 24 heures.", "A timer runs from one second to 24 hours.");
    const x: Timer = { id: ++timerId, ends: Date.now() + ms, label: a.text ?? "", handle: setTimeout(() => {
      timers.splice(timers.indexOf(x), 1); const text = x.label ? t(`C'est l'heure : ${x.label}`, `Time's up: ${x.label}`) : t(`Ton minuteur de ${lasting(ms)} est fini.`, `Your ${lasting(ms)} timer is done.`);
      c.native.hud?.(text, "done"); void sh("/usr/bin/afplay", ["/System/Library/Sounds/Glass.aiff"]); void script(`display notification (item 1 of argv) with title "SkySurfing"`, [text]); c.notify?.(text);
    }, ms) };
    timers.push(x); return yes(t(`Minuteur lancé : ${lasting(ms)}.`, `Timer set: ${lasting(ms)}.`));
  } },
  timers: { about: "what is running", reads: true, run: async () => yes(timers.length ? timers.map((x) => `${x.label || t("minuteur", "timer")} : ${t("encore", "")} ${lasting(x.ends - Date.now())}`).join(", ") : t("Aucun minuteur.", "No timer.")) },
  cancel_timer: { about: "ends every timer", run: async () => { const n = timers.length; for (const x of timers.splice(0)) clearTimeout(x.handle); return n ? yes(t("Minuteur annulé.", "Timer cancelled.")) : no("Aucun minuteur en cours.", "No timer running."); } },
  reminder: { shows: "Reminders", about: "text, when (2026-01-31T18:00, local time)", needs: ["text"], run: async (a) => {
    const d = when(a.when); if (a.when && !d) return no("Je n'ai pas compris la date.", "That date isn't clear.");
    const r = await script(`${d ? DATE("d", 2) : ""}\ntell application "Reminders"\nset r to make new reminder with properties {name:(item 1 of argv)}\n${d ? "set due date of r to d\nset remind me date of r to d" : ""}\nshow r\nend tell\nreturn "ok"`, [a.text!, ...(d ? parts(d) : [])]);
    return from(r, d ? t(`Je te le rappelle ${spokenDate(d)}.`, `I'll remind you ${spokenDate(d)}.`) : t("Rappel ajouté.", "Reminder added."));
  } },
  reminders: { about: "what is left to do", reads: true, run: async () => { const r = await script(`tell application "Reminders" to set n to name of (reminders whose completed is false)\nset AppleScript's text item delimiters to linefeed\nreturn n as text`, [], 60_000), l = lines(r.out); return from(r, l.length ? t(`${l.length} rappel${l.length > 1 ? "s" : ""} : ${l.slice(0, 5).join(", ")}`, `${l.length} left: ${l.slice(0, 5).join(", ")}`) : t("Rien à faire.", "Nothing left."), { items: l.slice(0, 60) }); } },
  complete_reminder: { about: "text: words of the reminder that is done", needs: ["text"], run: async (a) => { const r = await script(`tell application "Reminders"\nset hits to (reminders whose completed is false and name contains (item 1 of argv))\nif (count of hits) is not 1 then return (count of hits) as text\nset completed of (item 1 of hits) to true\nreturn "ok"\nend tell`, [a.text!], 60_000); return r.ok && r.out !== "ok" ? no(`${r.out} rappels avec « ${a.text} ».`, `${r.out} reminders match “${a.text}”.`) : from(r, t("C'est coché.", "Ticked off.")); } },
  event: { shows: "Calendar", about: "text, when, until (default one hour), name of the calendar", needs: ["text", "when"], run: async (a) => {
    const d = when(a.when), e = when(a.until) ?? (d && new Date(+d + 36e5)); if (!d || !e || e <= d) return no("Je n'ai pas compris la date.", "That date isn't clear.");
    const r = await script(`${DATE("d", 2)}\n${DATE("e", 6)}\nset wanted to item 10 of argv\ntell application "Calendar"\nset c to missing value\nrepeat with x in calendars\nif c is missing value and (writable of x) and (wanted is "" or name of x is wanted) then set c to contents of x\nend repeat\nif c is missing value then error "no calendar"\ntell c to set ev to make new event with properties {summary:(item 1 of argv), start date:d, end date:e}\nshow ev\nreturn name of c\nend tell`, [a.text!, ...parts(d), ...parts(e), a.name ?? ""], 40_000);
    return from(r, t(`C'est noté ${spokenDate(d)}, dans ${r.out}.`, `Booked ${spokenDate(d)}, in ${r.out}.`));
  } },
  events: { about: "when: a day (default today)", reads: true, run: async (a) => {
    const d = when(a.when) ?? new Date(); d.setHours(0, 0, 0, 0); const e = new Date(+d + 864e5);
    const r = await script(`${DATE("d", 1)}\n${DATE("e", 5)}\nset o to ""\ntell application "Calendar"\nrepeat with c in calendars\nset hits to (every event of c whose start date ≥ d and start date < e)\nrepeat with x in hits\nset s to start date of x\nset o to o & ((time of s) as integer) & tab & (summary of x) & linefeed\nend repeat\nend repeat\nend tell\nreturn o`, [...parts(d), ...parts(e)], 60_000);
    const all = lines(r.out).map((l) => l.split("\t")).sort((x, y) => Number(x[0]) - Number(y[0])).map(([s, n]) => `${String(Math.floor(Number(s) / 3600)).padStart(2, "0")}:${String(Math.floor(Number(s) / 60) % 60).padStart(2, "0")} ${n}`);
    return from(r, all.length ? all.slice(0, 6).join(", ") : t("Rien de prévu dans Calendrier.", "Nothing in Calendar."), { events: all });
  } },
  note: { shows: "Notes", about: "text, name (title): a new note in Notes", needs: ["text"], run: async (a) => {
    const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
    return from(await script(`tell application "Notes"\nset n to make new note with properties {body:(item 1 of argv)}\nshow n\nend tell\nreturn "ok"`, [`${a.name ? `<h1>${html(a.name)}</h1>` : ""}<div>${html(a.text!)}</div>`]), t("C'est dans Notes.", "It's in Notes."));
  } },
  contact: { about: "query: a person's phone and email", needs: ["query"], reads: true, run: async (a) => {
    const r = await script(`set o to ""\ntell application "Contacts"\nrepeat with p in (people whose name contains (item 1 of argv))\nset o to o & name of p\nrepeat with x in phones of p\nset o to o & tab & value of x\nend repeat\nrepeat with x in emails of p\nset o to o & tab & value of x\nend repeat\nset o to o & linefeed\nend repeat\nend tell\nreturn o`, [a.query!], 40_000), l = lines(r.out);
    return r.ok && !l.length ? no(`Personne à ce nom dans Contacts : ${a.query}.`, `No contact called ${a.query}.`) : from(r, l[0]?.replace(/\t/g, ", ") ?? "", { people: l.slice(0, 10).map((x) => x.split("\t")) });
  } },
  // clipboard, shortcuts, words
  clipboard: { about: "what is copied", reads: true, asks: /presse-papiers?|copi[ée]|colle|clipboard|copied|paste/i, run: async (_a, c) => fromNative(await c.native.call("clipboard"), (r) => String(r.text || (r.files as string[]).join(", ") || t("Rien n'est copié.", "Nothing is copied.")).slice(0, 200)) },
  copy_text: { about: "text: puts it on the clipboard", needs: ["text"], run: async (a, c) => fromNative(await c.native.call("clipboard", { text: a.text }), () => t("C'est copié.", "Copied.")) },
  shortcuts: { about: "the user's own shortcuts (Shortcuts app)", reads: true, run: async () => { const l = lines((await sh("/usr/bin/shortcuts", ["list"])).out); return yes(l.join(", ") || t("Aucun raccourci.", "No shortcut."), { shortcuts: l }); } },
  run_shortcut: { about: "name, text given to it", needs: ["name"], asks: /raccourci|shortcut/i, run: async (a, c) => {
    const all = lines((await sh("/usr/bin/shortcuts", ["list"])).out), hit = all.find((n) => n.toLowerCase() === a.name!.toLowerCase()) ?? all.find((n) => n.toLowerCase().includes(a.name!.toLowerCase()));
    if (!hit) return no(`Aucun raccourci « ${a.name} ». Tu as : ${all.join(", ")}.`, `No “${a.name}” shortcut. You have: ${all.join(", ")}.`);
    const r = await sh("/usr/bin/shortcuts", ["run", hit, ...(a.text ? ["-i", "-"] : [])], { timeout: 120_000, input: a.text, signal: c.signal }); return from(r, r.out.slice(0, 300) || t(`« ${hit} » est lancé.`, `“${hit}” ran.`));
  } },
  define: { about: "query: a word, in the Dictionary", needs: ["query"], run: async (a, c) => fromNative(await c.native.call("open_url", { url: `dict://${encodeURIComponent(a.query!)}` }), () => t(`Voilà « ${a.query} ».`, `Here is “${a.query}”.`)) },
};
export const actionNames = Object.keys(ACTIONS) as [string, ...string[]];

// "en arrière-plan": the only time a result stays behind.
export const BEHIND = /en arrière[- ]plan|sans (?:changer|quitter|bouger)|reste (?:ici|sur|dans)|in the background|don't (?:switch|move)/i;

// What the question names, in French.
const ASKED: Record<string, string> = { trash: "mettre à la corbeille", empty_trash: "vider la corbeille", sleep: "mettre le Mac en veille", force_quit: "forcer à quitter", restart: "redémarrer le Mac", shut_down: "éteindre le Mac",
  log_out: "fermer la session", clipboard: "lire ce que tu as copié", run_shortcut: "lancer le raccourci", save_workspace: "enregistrer l'espace", teach_phrase: "retenir la phrase" };
async function back(way: "undo" | "redo"): Promise<MacResult> {
  const r = await goBack(way);
  if (!r) return no(way === "undo" ? "Je n'ai rien changé récemment : ce qu'ils veulent retrouver, c'est leur propre geste. Lis le menu Édition de l'app devant (il dit ce qu'il annulerait) et sers-t'en, cmd+z." : "Il n'y a rien à refaire.", way === "undo" ? "I changed nothing recently: what they want back is their own doing. Read the Edit menu of the app in front (it names what it would undo) and use its undo, cmd+z." : "Nothing to do again.");
  const done = r.done.join(", ");
  if (!r.left.length) return yes(way === "undo" ? t(`C'est annulé : ${done}.`, `Undone: ${done}.`) : t("C'est refait.", "Done again."), { done: r.done });
  return { ok: false, error: `${done ? `Taken back: ${done}. ` : ""}Still to take back, find a safe way: ${r.left.join("; ")}` };
}
// Which words of the user already say yes. Anything else that deletes, stops or runs something asks once, plainly.
export async function runMac(name: string, args: MacArgs, c: MacContext): Promise<MacResult> {
  const x = ACTIONS[name];
  if (!x) return { ok: false, error: `Unknown action ${name}: use one of ${actionNames.join(", ")}` };
  const missing = (x.needs ?? []).filter((k) => args[k] === undefined || args[k] === "");
  if (missing.length) return { ok: false, error: `${name} needs ${missing.join(", ")}` };
  if (c.signal?.aborted) return { ok: false, error: "Stopped by the user" };
  if (x.asks && !x.asks.test(c.said) && !x.asks.test(c.said.normalize("NFC"))) {
    const what = `${t(ASKED[name] ?? name.replace(/_/g, " "), name.replace(/_/g, " "))} ${[...many(args).map((p) => path.basename(p)), args.name, args.app].filter(Boolean).slice(0, 4).join(", ")}`.trim();
    const answer = c.ask ? await c.ask(t(`Je le fais : ${what} ?`, `Go ahead: ${what}?`)) : "no";
    if (!/^(?:yes|oui)\b/i.test(answer.trim())) return { ok: false, error: c.ask ? "The user didn't agree. Stop." : `The user has to ask for this in so many words (${what}).`, safety: "blocked" };
  }
  try {
    const before = changesSoFar(), r = await x.run(args, c);
    // Nothing below noted a way back: a switch goes the other way, a timer stops, the rest is for the model to find.
    if (r.ok && !x.reads && changesSoFar() === before && !/^(?:undo|redo)_/.test(name)) noteChange(`${name.replace(/_/g, " ")} ${String(args.name ?? args.path ?? (/^(?:reminder|event|timer)$/.test(name) ? args.text : "") ?? "").slice(0, 60)}`.trim(),
      name === "timer" ? () => ACTIONS.cancel_timer.run({}, c) : typeof args.on === "boolean" ? () => x.run({ ...args, on: !args.on }, c) : null);
    // What was asked for ends up in front of the user: the file in the Finder, the note or the event in its app.
    if (r.ok && x.shows && !BEHIND.test(c.said)) {
      if (x.shows !== "file") await c.native.call("open_app", { name: x.shows });
      else if (r.path && (await sh("/usr/bin/open", ["-R", String(r.path).replace(/^~/, HOME)])).ok) await c.native.call("open_app", { name: "Finder" });
    }
    return r;
  }
  catch (e) { return { ok: false, error: e instanceof Refused ? e.message : String((e as Error).message ?? e).slice(0, 200) }; }
}
