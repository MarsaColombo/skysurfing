// The Mac beyond files: its views, desktops, windows, Control Center, accessibility, Dock, Finder, keyboards, the text
// being written, the pointer, workspaces and the user's own phrases. Added to ACTIONS (actions.ts).
import path from "node:path";
import { appPath, count, from, fromNative, fr, lines, many, nap, no, place, script, sh, short, t, yes, type Action, type MacArgs, type MacContext, type MacResult } from "./base.ts";
import { find, overwrite, phrase, UNITS, withSpace, WRITE_OVER, type Field, type Unit } from "./text-edit.ts";
import { forgetPhrase, phrases, savePhrase } from "../commands/phrases.ts";
import { deleteWorkspace, readWorkspaces, saveWorkspace, type Workspace } from "./workspaces.ts";
import { fenced, isTerminal } from "../safety/policy.ts";

// ---------- what macOS shows by itself ----------
const VIEWS: Record<string, { cmd?: string; key?: string; app?: string; say: [string, string] }> = {
  windows: { cmd: "windows", say: ["Voilà toutes tes fenêtres.", "Here are all your windows."] },
  "app-windows": { cmd: "app-windows", say: ["Voilà les fenêtres de cette app.", "Here are this app's windows."] },
  apps: { cmd: "apps", say: ["Voilà toutes tes apps.", "Here are all your apps."] },
  desktop: { say: ["Voilà le bureau.", "Here is the desktop."] },
  "control-center": { key: "fn+c", say: ["Voilà le centre de contrôle.", "Here is Control Center."] },
  notifications: { key: "fn+n", say: ["Voilà tes notifications.", "Here are your notifications."] },
  spotlight: { key: "cmd+space", say: ["Voilà Spotlight.", "Here is Spotlight."] },
  emoji: { key: "ctrl+cmd+space", say: ["Voilà les emojis.", "Here are the emoji."] },
  "force-quit": { key: "opt+cmd+escape", say: ["Choisis l'app à forcer.", "Pick the app to force quit."] },
  capture: { key: "shift+cmd+5", say: ["Voilà les outils de capture.", "Here are the capture tools."] },
  "quick-note": { key: "fn+q", say: ["Voilà une note rapide.", "Here is a quick note."] },
  screensaver: { app: "/System/Library/CoreServices/ScreenSaverEngine.app", say: ["Économiseur d'écran.", "Screen saver."] },
  siri: { app: "/System/Applications/Siri.app", say: ["Voilà Siri.", "Here is Siri."] },
  close: { cmd: "close", say: ["C'est fermé.", "Closed."] },
};

// ---------- on and off ----------
const TOGGLES: Record<string, { fr: string; en: string; native?: string; dock?: string; domain?: [string, string, boolean] }> = {
  invert: { fr: "couleurs inversées", en: "inverted colours", native: "invert" }, grayscale: { fr: "niveaux de gris", en: "greyscale", native: "grayscale" },
  contrast: { fr: "contraste élevé", en: "high contrast", native: "contrast" }, "reduce-motion": { fr: "animations réduites", en: "reduced motion", native: "reduce-motion" },
  "reduce-transparency": { fr: "transparence réduite", en: "reduced transparency", native: "reduce-transparency" }, voiceover: { fr: "VoiceOver", en: "VoiceOver", native: "voiceover" },
  zoom: { fr: "zoom de l'écran", en: "screen zoom", native: "zoom" }, "sticky-keys": { fr: "touches à auto-maintien", en: "sticky keys", native: "sticky-keys" },
  "night-shift": { fr: "Night Shift", en: "Night Shift", native: "night-shift" }, "true-tone": { fr: "True Tone", en: "True Tone", native: "true-tone" },
  "stage-manager": { fr: "Stage Manager", en: "Stage Manager", domain: ["com.apple.WindowManager", "GloballyEnabled", false] },
  "menu-bar-hide": { fr: "barre des menus masquée", en: "hidden menu bar", dock: "autohide menu bar" }, "dock-magnification": { fr: "agrandissement du Dock", en: "Dock magnification", dock: "magnification" },
  // Stored the other way round: "hide the widgets".
  "desktop-widgets": { fr: "widgets du bureau", en: "desktop widgets", domain: ["com.apple.WindowManager", "StandardHideWidgets", true] },
  "desktop-icons": { fr: "icônes du bureau", en: "desktop icons", domain: ["com.apple.WindowManager", "StandardHideDesktopIcons", true] },
};
const dockPref = (key: string, value: string, kind: "boolean" | "real" | "text") => script(kind === "text"
  ? `tell application "System Events" to tell dock preferences to set ${key} to ${value}` : `tell application "System Events" to tell dock preferences to set ${key} to ((item 1 of argv) as ${kind})`, [value]);

// ---------- windows ----------
const hide = (others: boolean) => script(`tell application "System Events" to set visible of (every process whose visible is ${others} and frontmost is false and background only is false) to ${!others}`);
const WINDOWS: Record<string, { key?: string; run?: () => Promise<{ ok: boolean; err: string }>; say: [string, string] }> = {
  "hide-others": { run: () => hide(true), say: ["Les autres apps sont masquées.", "The other apps are hidden."] },
  "show-all": { run: () => hide(false), say: ["Tout est de retour.", "Everything is back."] },
  minimize: { key: "cmd+m", say: ["Réduite.", "Minimized."] }, "minimize-all": { key: "opt+cmd+m", say: ["Fenêtres réduites.", "Windows minimized."] },
  "next-window": { key: "cmd+`", say: ["Fenêtre suivante.", "Next window."] }, "previous-window": { key: "shift+cmd+`", say: ["Fenêtre précédente.", "Previous window."] },
  "next-app": { key: "cmd+tab", say: ["App précédente.", "The app before."] },
};

// ---------- Finder ----------
const FINDER = (body: string, args: string[] = []) => script(`tell application "Finder"\nactivate\nif (count of Finder windows) is 0 then make new Finder window\nset w to front Finder window\n${body}\nend tell\nreturn "ok"`, args);
const LOOKS: Record<string, string> = { icons: "icon view", list: "list view", columns: "column view", gallery: "flow view" };
const SORTS: Record<string, number> = { name: 1, kind: 2, opened: 3, added: 4, date: 5, size: 6, tags: 7 }; // ctrl+opt+cmd+digit, in the View menu
const TAGS: [RegExp, string, string][] = [[/^(?:rouge|red)$/i, "Rouge", "Red"], [/^orange$/i, "Orange", "Orange"], [/^(?:jaune|yellow)$/i, "Jaune", "Yellow"], [/^(?:vert|green)$/i, "Vert", "Green"], [/^(?:bleu|blue)$/i, "Bleu", "Blue"], [/^(?:violet|purple)$/i, "Violet", "Purple"], [/^(?:gris|gr[ae]y)$/i, "Gris", "Gray"]];
// The files named, or the ones selected in the Finder ("ce fichier").
async function chosen(a: MacArgs, use: "read" | "change" = "read"): Promise<string[]> {
  if (many(a).length) return many(a).map((p) => place(p, use, true));
  const r = await script(`tell application "Finder" to set s to selection as alias list\nset o to ""\nrepeat with f in s\nset o to o & POSIX path of f & linefeed\nend repeat\nreturn o`);
  return lines(r.out).map((p) => place(p, use, true));
}
const NONE = () => no("Aucun fichier choisi : dis son nom ou sélectionne-le dans le Finder.", "No file chosen: say its name or select it in the Finder.");

// ---------- text ----------
const STYLE: Record<string, string> = { bold: "cmd+b", italic: "cmd+i", underline: "cmd+u" };
const SAID_EDIT: Record<string, [string, string]> = { select: ["Sélectionné.", "Selected."], delete: ["Supprimé.", "Deleted."], cut: ["Coupé.", "Cut."], copy: ["Copié.", "Copied."] };
async function editText(a: MacArgs, c: MacContext): Promise<MacResult> {
  const r = await c.native.call("text_around", { app: a.app });
  if (!r.ok) return no("Je ne vois pas de texte où écrire ici.", "No text field has the cursor here.");
  const app = String(r.app), stop = isTerminal(app) ? "never in a terminal" : fenced(app, c.said || app);
  if (stop) return { ok: false, error: stop, safety: "blocked" };
  const f: Field = { text: String(r.text), start: Number(r.start), length: Number(r.length) }, verb = a.place!, unit = (a.to ?? "") as Unit;
  if (a.to && !UNITS.includes(unit)) return { ok: false, error: `to: ${UNITS.join(", ")}` };
  if (/[\r\n]/.test(a.text ?? "")) return { ok: false, error: "text can't hold a line break: it would press Return" };
  const at = a.query ? phrase(f, a.query) : a.to ? find(f, unit, a.value, a.name === "first") : find(f, "selection") ?? find(f, "word");
  if (!at) return a.query ? no(`Je ne vois pas « ${a.query} » dans ce texte.`, `“${a.query}” isn't in this text.`) : no("Il n'y a pas de texte à cet endroit.", "There is no text there.");
  let was = f.text;
  const put = async (x: { start: number; length: number; text?: string }) => {
    const done = await c.native.call("text_change", { app, was, start: x.start, length: x.length, text: x.text });
    if (done.ok && x.text !== undefined) was = String((await c.native.call("text_around", { app })).text ?? "");
    return done;
  };
  const key = async (combo: string) => { const s = await put(at); return s.ok ? c.native.call("key", { combo, app }) : s; };
  const said = SAID_EDIT[verb] ?? ["C'est fait.", "Done."], say = () => t(...said), end = at.start + at.length, gap = (i: number, side: string) => (i > 0 && i < f.text.length + 1 && side && !/\s/.test(side) ? " " : "");
  if (verb === "select") return fromNative(await put(at), say);
  if (verb === "delete") return fromNative(await put({ ...(unit === "selection" || unit === "char" ? at : withSpace(f, at)), text: "" }), say);
  if (verb === "start" || verb === "end") return fromNative(await put({ start: verb === "start" ? at.start : end, length: 0 }), say);
  if (verb === "cut" || verb === "copy") return fromNative(await key(verb === "cut" ? "cmd+x" : "cmd+c"), say);
  if (STYLE[verb]) return fromNative(await key(STYLE[verb]), say);
  if (["replace", "before", "after"].includes(verb)) {
    if (!a.text) return { ok: false, error: `${verb} needs text` };
    return fromNative(await put(verb === "replace" ? { ...at, text: a.text } : verb === "before" ? { start: at.start, length: 0, text: `${a.text}${gap(1, f.text[at.start] ?? "")}` } : { start: end, length: 0, text: `${gap(end, f.text[end - 1] ?? "")}${a.text}` }), say);
  }
  if (!WRITE_OVER[verb]) return { ok: false, error: `place: ${[...Object.keys(SAID_EDIT), "start", "end", "replace", "before", "after", ...Object.keys(WRITE_OVER), ...Object.keys(STYLE)].join(", ")}` };
  for (const e of overwrite(f, at, WRITE_OVER[verb])) { const d = await put(e); if (!d.ok) return fromNative(d, say); }
  return yes(say());
}

// ---------- workspaces ----------
const BROWSERS = ["Safari", "Google Chrome", "Brave Browser", "Microsoft Edge", "Arc", "Dia", "Vivaldi", "Opera"];
async function openPages(app: string): Promise<string[]> {
  // One question for all the tabs: asked one by one, a browser with 178 of them takes two minutes. The ones shown come first.
  const ask = async (what: string) => lines((await script(`with timeout of 4 seconds\ntell application "${app}" to set l to ${what}\nend timeout\nset AppleScript's text item delimiters to linefeed\nreturn l as text`, [], 5000)).out);
  const [shown, all] = await Promise.all([ask(`URL of ${app === "Safari" ? "current" : "active"} tab of windows`), ask("URL of tabs of windows")]);
  // An address that carries a key or a session isn't kept.
  return [...new Set([...shown, ...(all.length > 20 ? [] : all)])].filter((u) => /^https?:\/\//.test(u) && !/[?&#](?:[\w-]*(?:token|key|secret|code|auth|session|sig|password)[\w-]*)=/i.test(u) && !/\/\/[^/]*@/.test(u)).slice(0, 20);
}
async function takeWorkspace(c: MacContext): Promise<Workspace | null> {
  const r = await c.native.call("windows"), all = ((r.windows ?? []) as (Workspace["windows"][number] & { hidden: boolean })[]).filter((w) => !w.hidden && !fenced(w.app, "") && !isTerminal(w.app));
  if (!r.ok || !all.length) return null;
  const pages: Record<string, string[]> = {};
  for (const app of new Set(all.map((w) => w.app))) if (BROWSERS.includes(app)) { const u = await openPages(app); if (u.length) pages[app] = u; }
  return { windows: all.map(({ app, title, index, frame, full, document }) => ({ app, title, index, frame, full, ...(document ? { document } : {}) })), pages };
}
async function restoreWorkspace(w: Workspace, c: MacContext): Promise<{ apps: string[]; failed: string[] }> {
  const apps = [...new Set(w.windows.map((x) => x.app))], failed: string[] = [];
  for (const app of apps.toReversed()) { // the one that was in front is opened last
    if (c.signal?.aborted) break;
    if (!(await c.native.call("open_app", { name: app })).ok) { failed.push(app); continue; }
    const file = await appPath(app);
    for (const x of w.windows) if (x.app === app && x.document) { let p; try { p = place(x.document, "read"); } catch { continue; } await sh("/usr/bin/open", file ? ["-a", file, p] : [p]); }
    if (w.pages[app]) { const have = new Set(await openPages(app)); for (const url of w.pages[app]) if (!have.has(url)) await c.native.call("open_url", { url, app }); }
    for (const x of w.windows) if (x.app === app && !x.full && x.frame[2] > 0) await c.native.call("window_frame", { app, title: x.title, index: x.index, frame: x.frame });
  }
  return { apps: apps.filter((x) => !failed.includes(x)), failed };
}

export const SYSTEM_ACTIONS: Record<string, Action> = {
  view: { about: `place: ${Object.keys(VIEWS).join(", ")}. SHOWS it on screen: apps = every app, windows = everything open (Mission Control). "Montre-moi mes apps" is this, never a list of names`, needs: ["place"], run: async (a, c) => {
    const v = VIEWS[a.place!]; if (!v) return { ok: false, error: `place: ${Object.keys(VIEWS).join(", ")}` };
    if (v.app) return from(await sh("/usr/bin/open", [v.app]), t(...v.say));
    const r = await (v.cmd ? c.native.call("view", { name: v.cmd }) : v.key ? c.native.call("key", { combo: v.key }) : c.native.call("show_desktop", { on: a.on ?? true }));
    return fromNative(r, () => (a.on === false ? t("Tout est de retour.", "Everything is back.") : t(...v.say)));
  } },
  space: { about: "desktops: place next, previous, new, remove, or value (its number); on: true takes the front window along; nothing: which one is shown", run: async (a, c) => {
    const to = a.value ? { to: a.value } : a.place === "next" ? { by: 1 } : a.place === "previous" ? { by: -1 } : a.place === "new" ? { new: true } : a.place === "remove" ? { remove: true } : {};
    return fromNative(await c.native.call("spaces", { ...to, carry: a.on }), (r) => t(`Bureau ${r.now} sur ${r.count}.`, `Desktop ${r.now} of ${r.count}.`));
  } },
  windows: { about: `every window at once: place ${Object.keys(WINDOWS).join(", ")}, quit-all`, needs: ["place"], run: async (a, c) => {
    if (a.place === "quit-all") {
      if (!/(?:ferme|quitte|quit|close).*(?:tou(?:t|s|tes)|all|every)/i.test(c.said)) return { ok: false, error: "The user has to ask to quit everything.", safety: "blocked" };
      const all = ((await c.native.call("apps")).apps as { name: string; file?: string }[] ?? []).filter((x) => !/^(?:finder|skysurfing)$/i.test(x.file || x.name)), done: string[] = [];
      for (const x of all) if (!c.signal?.aborted && (await c.native.call("quit_app", { name: x.name })).ok) done.push(x.name);
      return yes(t(`${done.length} apps fermées. Celles qui ont du travail non enregistré te demandent.`, `${done.length} apps closed. Any with unsaved work will ask you.`), { closed: done });
    }
    const w = WINDOWS[a.place!]; if (!w) return { ok: false, error: `place: ${Object.keys(WINDOWS).join(", ")}, quit-all` };
    return w.run ? from(await w.run(), t(...w.say)) : fromNative(await c.native.call("key", { combo: w.key, app: a.app }), () => t(...w.say));
  } },
  toggle: { about: `name: ${Object.keys(TOGGLES).join(", ")}; on (none: the other way round)`, needs: ["name"], run: async (a, c) => {
    const x = TOGGLES[a.name!]; if (!x) return { ok: false, error: `name: ${Object.keys(TOGGLES).join(", ")}` };
    const said = (on: unknown) => t(`${x.fr} : ${on ? "activé" : "désactivé"}.`, `${x.en}: ${on ? "on" : "off"}.`).replace(/^./, (l) => l.toUpperCase());
    if (x.native) return fromNative(await c.native.call("switch", { name: x.native, ...(a.on === undefined ? { toggle: true } : { on: a.on }) }), (r) => said(r.on));
    if (x.dock) {
      const now = (await script(`tell application "System Events" to tell dock preferences to return ${x.dock}`)).out === "true", on = a.on ?? !now, r = await dockPref(x.dock, String(on), "boolean");
      return from(r, said(on), { on, before: now });
    }
    const [domain, key, inverse] = x.domain!, now = /^1$/.test((await sh("/usr/bin/defaults", ["read", domain, key])).out) !== inverse, on = a.on ?? !now;
    return from(await sh("/usr/bin/defaults", ["write", domain, key, "-bool", String(on !== inverse)]), said(on), { on, before: now });
  } },
  focus: { about: "Do Not Disturb and the other Focus modes: name (none: Do Not Disturb), on (default true)", run: async (a, c) => {
    const name = a.name && !/^(?:ne pas d[ée]ranger|do not disturb|dnd)$/i.test(a.name) ? a.name : t("Ne pas déranger", "Do Not Disturb"), on = a.on ?? true;
    return fromNative(await c.native.call("control_center", { name: "focus-modes", choice: name, on }, 9000), (r) => t(`${r.choice} : ${on ? "activé" : "désactivé"}.`, `${r.choice}: ${on ? "on" : "off"}.`));
  } },
  control_center: { about: "name of a control (AirDrop, recopie de l'écran, AirPlay… none: lists them); to: what to choose in it; on; place: show leaves it open", run: async (a, c) =>
    fromNative(await c.native.call("control_center", { name: a.name, choice: a.to, on: a.on, show: a.place === "show" }, 10_000), (r) => (r.controls as string[] | undefined)?.join(", ") ?? (r.choices as string[] | undefined)?.join(", ") ?? `${r.choice ?? r.control}${r.on === undefined ? "" : r.on ? t(" : activé", ": on") : t(" : désactivé", ": off")}.`) },
  dock: { about: "place: left, bottom, right; value: size 0 to 100", run: async (a) => {
    if (a.place && !["left", "bottom", "right"].includes(a.place)) return { ok: false, error: "place: left, bottom, right" };
    if (!a.place && a.value === undefined) return { ok: false, error: "dock needs place or value" };
    const r = a.place ? await dockPref("screen edge", a.place, "text") : { ok: true, err: "" };
    return from(r.ok && a.value !== undefined ? await dockPref("dock size", String(Math.max(0, Math.min(100, a.value)) / 100).replace(".", fr() ? "," : "."), "real") : r, t("Le Dock est réglé.", "The Dock is set."));
  } },
  screen_size: { about: "size of things on screen: change -1 (bigger things) or 1 (more room), value (width in points); nothing: the sizes", run: async (a, c) => fromNative(await c.native.call("display", { step: a.change ? Math.sign(a.change) : undefined, width: a.value }), (r) => t(`L'écran est en ${r.now}.`, `The screen is at ${r.now}.`)) },
  mirror_screens: { about: "on: the second screen shows the same thing", needs: ["on"], run: async (a, c) => fromNative(await c.native.call("mirror", { on: a.on }), () => (a.on ? t("Les écrans montrent la même chose.", "The screens are mirrored.") : t("Les écrans sont séparés.", "The screens are separate."))) },
  keyboard_language: { about: "name of a keyboard (none: lists them)", run: async (a, c) => fromNative(await c.native.call("input_source", { name: a.name }), (r) => t(`Clavier : ${r.current}.`, `Keyboard: ${r.current}.`)) },
  // Finder
  finder_view: { about: `place: ${Object.keys(LOOKS).join(", ")}; to: sort by ${Object.keys(SORTS).join(", ")}; name path-bar, status-bar, toolbar with on`, run: async (a, c) => {
    const bar = { "path-bar": "pathbar visible", "status-bar": "statusbar visible", toolbar: "toolbar visible" }[a.name ?? ""];
    if (a.name && !bar || a.place && !LOOKS[a.place] || a.to && !SORTS[a.to] || !(a.name || a.place || a.to)) return { ok: false, error: `place: ${Object.keys(LOOKS).join(", ")}; to: ${Object.keys(SORTS).join(", ")}; name: path-bar, status-bar, toolbar` };
    const body = [a.place && `set current view of w to ${LOOKS[a.place]}`, bar && `set ${bar} of w to ${a.on !== false}`].filter(Boolean).join("\n");
    const r = await FINDER(body || "get w"), done = t("C'est affiché comme ça.", "Shown that way.");
    return r.ok && a.to ? fromNative(await c.native.call("key", { combo: `ctrl+opt+cmd+${SORTS[a.to]}`, app: "Finder" }), () => done) : from(r, done);
  } },
  finder_home: { about: "path: the folder new Finder windows open on", needs: ["path"], run: async (a) => from(await script(`tell application "Finder" to set new window target of Finder preferences to (POSIX file (item 1 of argv) as alias)`, [place(a.path, "read")]), t(`Les nouvelles fenêtres s'ouvrent sur ${path.basename(place(a.path, "read"))}.`, `New windows open on ${path.basename(place(a.path, "read"))}.`)) },
  tag: { about: "path or paths (none: the Finder's selection), name of the tag (rouge, travail…); on: false removes it", needs: ["name"], run: async (a, c) => {
    const files = await chosen(a, "change"); if (!files.length) return NONE();
    const k = TAGS.find(([re]) => re.test(a.name!)), tag = k ? t(k[1], k[2]) : a.name!;
    for (const p of files) {
      const now = await c.native.call("tags", { path: p }); if (!now.ok) return { ok: false, error: now.error };
      const rest = (now.tags as string[]).filter((x) => x !== tag), r = await c.native.call("tags", { path: p, tags: a.on === false ? rest : [...rest, tag] }); if (!r.ok) return { ok: false, error: r.error };
    }
    return yes(a.on === false ? t(`Tag « ${tag} » retiré.`, `Tag “${tag}” removed.`) : t(`Tag « ${tag} » sur ${count(files.length)}.`, `Tagged “${tag}”: ${count(files.length)}.`), { path: short(files[0]) });
  } },
  alias: { shows: "file", about: "path, to (folder, default Desktop): makes an alias", run: async (a) => {
    const [p] = await chosen(a); if (!p) return NONE(); const to = place(a.to ?? "Bureau", "change", true);
    const r = await script(`tell application "Finder"\nset x to make new alias file at (POSIX file (item 2 of argv) as alias) to (POSIX file (item 1 of argv) as alias)\nreturn POSIX path of (x as alias)\nend tell`, [p, to]);
    return from(r, t("Alias créé.", "Alias made."), r.ok ? { path: r.out } : {});
  } },
  preview: { about: "path (none: the Finder's selection): Quick Look, without opening an app", run: async (a, c) => {
    const [p] = await chosen(a); if (!p) return NONE();
    if (a.path) { const r = await script(`tell application "Finder"\nreveal ((POSIX file (item 1 of argv)) as alias)\nactivate\nend tell`, [p]); if (!r.ok) return { ok: false, error: r.err }; await nap(500); }
    return fromNative(await c.native.call("key", { combo: "cmd+y", app: "Finder" }), () => t(`Voilà ${path.basename(p)}.`, `Here is ${path.basename(p)}.`));
  } },
  file_details: { about: "path (none: the Finder's selection): opens its information window", run: async (a) => {
    const [p] = await chosen(a); if (!p) return NONE();
    return from(await script(`tell application "Finder"\nactivate\nopen information window of ((POSIX file (item 1 of argv)) as alias)\nend tell`, [p]), t("Voilà ses informations.", "Here are its details."));
  } },
  share: { about: "path or paths (none: the Finder's selection), to: airdrop, mail, messages. Opens the window; the user picks who", run: async (a, c) => {
    const files = await chosen(a); if (!files.length) return NONE();
    return fromNative(await c.native.call("share", { paths: files, by: a.to?.toLowerCase() ?? "airdrop" }), () => t("Choisis à qui l'envoyer.", "Pick who gets it."));
  } },
  print: { about: "path (none: what is in front): opens the print window", run: async (a, c) => {
    if (a.path) { const r = await sh("/usr/bin/open", [place(a.path, "read")]); if (!r.ok) return { ok: false, error: r.err }; await nap(1800); }
    return fromNative(await c.native.call("key", { combo: "cmd+p" }), () => t("Voilà la fenêtre d'impression.", "Here is the print window."));
  } },
  connect_server: { about: "path: address of a server (smb://…, vnc://…)", needs: ["path"], run: async (a) => {
    const u = /:\/\//.test(a.path!) ? a.path! : `smb://${a.path}`; if (!/^(?:smb|afp|vnc|nfs|ftp):\/\/[\w.-]+(?:[/:][^\s]*)?$/i.test(u)) return no("Cette adresse de serveur n'est pas valable.", "That isn't a server address.");
    return from(await sh("/usr/bin/open", [u]), t("Je m'y connecte.", "Connecting."));
  } },
  // text and pointer
  edit_text: { about: "the text being written. place: select, delete, cut, copy, upper, lower, capital, bold, italic, underline, quote, parens, brackets, replace, before, after (with text), start, end (moves the cursor). Of what: query (its exact words) or to: char, word, sentence, line, paragraph, all, selection with value (how many; negative: before the cursor; name: first counts from the start of the text)", needs: ["place"], run: editText },
  pointer: { about: "mouse. place: click, right, double, triple, hold, hover; on what: query (its words on screen) or value (its number, after numbers)", needs: ["place"], run: async (a, c) => {
    const how = a.place!; if (!["click", "right", "double", "triple", "hold", "hover"].includes(how)) return { ok: false, error: "place: click, right, double, triple, hold, hover" };
    if (a.value === undefined && !a.query) return { ok: false, error: "pointer needs query or value" };
    const r = a.value !== undefined ? await c.native.call("numbered", { n: a.value }) : await c.native.call("point", { query: a.query, app: a.app });
    if (!r.ok) return a.value !== undefined ? no("Ce numéro n'est pas à l'écran.", String(r.error)) : no(`Je ne vois pas « ${a.query} ».`, String(r.error));
    if (a.value !== undefined) await c.native.call("numbers", { on: false });
    const front = String(r.app ?? a.app ?? (await c.native.call("frontmost")).name ?? ""), stop = isTerminal(front) ? "never in a terminal" : fenced(front, `${c.said} ${front}`);
    if (stop) return { ok: false, error: stop, safety: "blocked" };
    const did = await c.native.call("mouse", { action: how === "hover" ? "move" : how, x: r.x, y: r.y, app: r.pid ?? front, label: String(r.name ?? r.pointed ?? "") });
    return fromNative(did, () => t("C'est fait.", "Done."));
  } },
  numbers: { about: "numbers on everything that can be pressed in front, so the user can say « clique sur 12 »; on: false removes them", run: async (a, c) => fromNative(await c.native.call("numbers", { on: a.on, app: a.app }), (r) => (a.on === false ? t("Numéros retirés.", "Numbers removed.") : t(`Dis un numéro, de 1 à ${r.count}.`, `Say a number, 1 to ${r.count}.`))) },
  scroll: { about: "place: up, down, left, right; value: how much (1 a little, 3 default, 10 far)", needs: ["place"], run: async (a, c) => {
    const [dx, dy] = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as Record<string, number[]>)[a.place!] ?? []; if (dx === undefined) return { ok: false, error: "place: up, down, left, right" };
    const by = Math.max(1, Math.min(50, a.value ?? 3)) * 200; return fromNative(await c.native.call("scroll", { dx: dx * by, dy: dy * by, app: a.app }), () => "");
  } },
  // workspaces and phrases
  save_workspace: { about: "name: remembers the open apps, windows, documents and pages under it", needs: ["name"], asks: /enregistre|sauvegarde|retiens|m[ée]morise|garde|save|remember/i, run: async (a, c) => {
    const w = await takeWorkspace(c); if (!w) return no("Aucune fenêtre à retenir.", "No window to remember.");
    const bad = saveWorkspace(a.name!, w); if (bad) return { ok: false, error: bad };
    return yes(t(`Espace « ${a.name} » enregistré : ${[...new Set(w.windows.map((x) => x.app))].join(", ")}.`, `Workspace “${a.name}” saved.`));
  } },
  open_workspace: { about: "name: opens a saved workspace again", needs: ["name"], run: async (a, c) => {
    const w = readWorkspaces()[a.name!.toLowerCase()]; if (!w) return no(`Je n'ai pas d'espace « ${a.name} ». Tu as : ${Object.keys(readWorkspaces()).join(", ") || "aucun"}.`, `No “${a.name}” workspace.`);
    const { apps, failed } = await restoreWorkspace(w, c);
    return failed.length ? no(`Pas pu ouvrir ${failed.join(", ")}.`, `Couldn't open ${failed.join(", ")}.`) : yes(t(`« ${a.name} » est prêt : ${apps.join(", ")}.`, `“${a.name}” is ready: ${apps.join(", ")}.`));
  } },
  workspaces: { about: "the saved workspaces; name with on: false forgets one", run: async (a) => {
    if (a.name && a.on === false) return deleteWorkspace(a.name) ? yes(t("C'est oublié.", "Forgotten.")) : no("Je ne connais pas cet espace.", "No such workspace.");
    const all = Object.keys(readWorkspaces()); return yes(all.join(", ") || t("Aucun espace enregistré.", "No saved workspace."), { workspaces: all });
  } },
  teach_phrase: { about: "name: what the user will say; text: what to do then, in plain words", needs: ["name", "text"], asks: /(?:quand|lorsque|si|chaque fois que) je (?:te )?dis|(?:when|if|whenever) i say/i, run: async (a) => {
    const bad = savePhrase(a.name!, a.text!); return bad ? { ok: false, error: bad } : yes(t(`Compris : « ${a.name} » fera ${a.text}.`, `Got it: “${a.name}” will do that.`));
  } },
  phrases: { about: "the phrases the user taught; name with on: false forgets one", run: async (a) => {
    if (a.name && a.on === false) return forgetPhrase(a.name) ? yes(t("C'est oublié.", "Forgotten.")) : no("Je ne connais pas cette phrase.", "No such phrase.");
    const all = phrases(); return yes(Object.entries(all).map(([k, v]) => `« ${k} » : ${v}`).join(", ") || t("Aucune phrase apprise.", "No phrase taught."), { phrases: all });
  } },
};
