// "What can be done here?", answered from this Mac itself: SkySurfing's own actions, the menus of the app, its scripting
// dictionary, what it offers to Shortcuts, the pages of System Settings, the keys macOS knows, the user's shortcuts and
// the commands installed. Nothing is stored: a new app is known as soon as it is there.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ACTIONS, sh } from "./actions.ts";
import { PANES, plainWords } from "./panes.ts";
import { HOME } from "./places.ts";
import type { Reply } from "./native.ts";

type Found = { what: string; how: string };
type NativeLike = { call(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<Reply> };

// macOS's own keys: what they do, in French and English, and the combo for a key step. From Apple's list of shortcuts.
export const KEYS_OF_MAC: [string, string][] = ([
  "cmd+space|chercher sur le Mac, Spotlight, search", "cmd+tab|passer à l'app suivante, next app", "cmd+`|fenêtre suivante de la même app, next window of the app", "cmd+h|masquer l'app, hide app", "opt+cmd+h|masquer les autres apps, hide others",
  "cmd+m|mettre la fenêtre dans le Dock, minimize", "cmd+w|fermer la fenêtre ou l'onglet, close window or tab", "opt+cmd+w|fermer toutes les fenêtres de l'app, close all windows", "ctrl+cmd+f|plein écran, full screen",
  "opt+cmd+escape|forcer à quitter, force quit window", "ctrl+cmd+q|verrouiller l'écran, lock screen", "ctrl+cmd+space|emojis et symboles, emoji and symbols", "cmd+,|réglages de l'app, app settings",
  "shift+cmd+3|capture de tout l'écran, screenshot of the whole screen", "shift+cmd+4|capture d'une zone, screenshot of an area", "shift+cmd+5|outils de capture et d'enregistrement vidéo, screenshot and recording tools",
  "ctrl+up|Mission Control, toutes les fenêtres, all windows", "ctrl+down|fenêtres de l'app, app windows, App Exposé", "ctrl+left|bureau de gauche, space on the left", "ctrl+right|bureau de droite, space on the right", "opt+cmd+d|afficher ou masquer le Dock, show or hide Dock",
  "cmd+z|annuler, undo", "shift+cmd+z|rétablir, redo", "cmd+a|tout sélectionner, select all", "cmd+c|copier, copy", "cmd+x|couper, cut", "cmd+f|rechercher dans la page, find", "cmd+g|résultat suivant, find next", "cmd+p|imprimer, print", "cmd+s|enregistrer, save", "shift+cmd+s|enregistrer sous, dupliquer, save as",
  "cmd+n|nouvelle fenêtre ou document, new", "cmd+o|ouvrir un fichier, open a file", "cmd+t|nouvel onglet, new tab", "shift+cmd+t|rouvrir l'onglet fermé, reopen tab", "cmd+l|barre d'adresse, address bar", "cmd+r|recharger, reload", "cmd+=|zoom avant, zoom in", "cmd+-|zoom arrière, zoom out", "cmd+0|taille réelle, actual size",
  "cmd+b|gras, bold", "cmd+i|italique, italic", "cmd+u|souligner, underline", "cmd+k|ajouter un lien, add link", "cmd+left|début de ligne, line start", "cmd+right|fin de ligne, line end", "cmd+up|début du document, document start", "cmd+down|fin du document, document end", "opt+delete|effacer le mot, delete word", "opt+shift+cmd+v|coller sans la mise en forme, paste and match style",
  "space|Finder: coup d'œil sur le fichier sélectionné, Quick Look", "shift+cmd+n|Finder: nouveau dossier, new folder", "cmd+d|Finder: dupliquer, duplicate", "cmd+i|Finder: lire les informations, get info", "shift+cmd+g|Finder: aller au dossier, go to folder", "shift+cmd+d|Finder: bureau, desktop folder", "shift+cmd+o|Finder: documents", "opt+cmd+l|Finder: téléchargements, downloads", "shift+cmd+h|Finder: dossier de départ, home", "shift+cmd+a|Finder: applications", "shift+cmd+u|Finder: utilitaires, utilities", "shift+cmd+r|Finder: AirDrop", "shift+cmd+i|Finder: iCloud Drive", "shift+cmd+.|Finder: fichiers cachés, hidden files",
  "cmd+1|Finder: icônes, icon view", "cmd+2|Finder: liste, list view", "cmd+3|Finder: colonnes, column view", "cmd+4|Finder: galerie, gallery view", "opt+cmd+p|Finder: barre du chemin, path bar", "cmd+up|Finder: dossier parent, parent folder", "cmd+k|Finder: se connecter à un serveur, connect to server", "cmd+e|Finder: éjecter, eject",
] as const).map((x) => x.split("|") as [string, string]);

const appBundle = (name: string) => ["/Applications", "/System/Applications", "/System/Applications/Utilities", "/System/Library/CoreServices", path.join(HOME, "Applications")].map((d) => path.join(d, `${name}.app`)).find((p) => existsSync(p));
const unxml = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

async function scripting(bundle: string, app: string): Promise<Found[]> {
  const r = await sh("/usr/bin/sdef", [bundle], { timeout: 8000 });
  const own = [...r.out.matchAll(/<(command|class|property) ([^>]*)>/g)].flatMap(([, kind, attrs]) => {
    const at = (k: string) => unxml(attrs.match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`))?.[1] ?? "");
    return at("name") && !/hidden="yes"/.test(attrs) ? [{ what: `${kind} "${at("name")}"${at("description") ? `: ${at("description")}` : ""}`, how: `applescript: tell application "${app}"` }] : [];
  });
  return own;
}
function intents(bundle: string): Found[] {
  const file = [`${bundle}/Contents/Resources/Metadata.appintents/extract.actionsdata`].find((f) => existsSync(f));
  if (!file) return [];
  try {
    const all = JSON.parse(readFileSync(file, "utf8")).actions as Record<string, { title?: { key?: string }; isDiscoverable?: boolean }>;
    return Object.values(all).filter((a) => a.isDiscoverable !== false && a.title?.key && !a.title.key.includes("${")).map((a) => ({ what: a.title!.key!, how: "an action of the Shortcuts app (add it to a shortcut, then mac run_shortcut)" }));
  } catch { return []; }
}

const STOP = new Set("le la les un une des du de l d a au aux et en dans sur pour avec mon ma mes ce cette the an of to in on for with my this it is and or".split(" "));
const words = (s: string) => plainWords(s).split(/[ ']/).filter((w) => w.length > 1 && !STOP.has(w));
// How many of the words asked are there, the beginning of a word counting too ("export" finds "Exporter").
const score = (asked: string[], what: string) => { const w = words(what); return asked.reduce((n, q) => n + (w.includes(q) ? 1 : w.some((x) => (q.length > 3 && x.startsWith(q.slice(0, Math.max(4, q.length - 2)))) || (x.length > 3 && q.startsWith(x))) ? 0.7 : 0), 0); };

export async function findActions(native: NativeLike, query: string, app?: string): Promise<{ app?: string; found: Found[]; total: number }> {
  // "Échecs" is Chess.app: the running app knows its file.
  const file = app ? ((await native.call("apps")).apps as { name: string; file?: string }[] | undefined)?.find((x) => x.name.toLowerCase() === app.toLowerCase())?.file : undefined;
  const asked = words(query), bundle = app ? appBundle(file || app) : undefined;
  const [menus, script, own] = await Promise.all([
    app ? native.call("menus", { app }, 6000) : undefined,
    bundle ? scripting(bundle, app!) : [],
    sh("/usr/bin/shortcuts", ["list"], { timeout: 5000 }),
  ]);
  const items = ((menus?.ok ? menus.items : []) as { name: string; keys?: string; off?: boolean; on?: boolean }[]);
  const all: Found[] = [
    ...Object.entries(ACTIONS).map(([name, x]) => ({ what: `${name.replace(/_/g, " ")}: ${x.about}`, how: `mac ${name}` })),
    ...items.map((i) => ({ what: `${i.name}${i.on ? " (on)" : ""}${i.off ? " (not available right now)" : ""}`, how: `do press name "${i.name}" app "${app}"${i.keys ? `, or key ${i.keys}` : ""}` })),
    ...script, ...(bundle ? intents(bundle) : []),
    ...Object.entries(PANES).map(([k, x]) => ({ what: `Settings page: ${x.fr}, ${x.en}, ${x.words}`, how: `mac settings name "${k}"` })),
    ...KEYS_OF_MAC.filter(([, what]) => !what.startsWith("Finder:") || !app || app === "Finder").map(([keys, what]) => ({ what, how: `do key ${keys}` })),
    ...own.out.split("\n").filter(Boolean).map((n) => ({ what: `shortcut "${n}"`, how: `mac run_shortcut name "${n}"` })),
  ];
  const scored = all.map((x) => ({ x, n: asked.length ? score(asked, x.what) : x.how.startsWith("do press") ? 1 : 0 })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const found = scored.slice(0, asked.length ? 25 : 120).map(({ x }) => ({ ...x, what: x.what.slice(0, 160) }));
  // Commands only when nothing better matches: the manual takes seconds to search.
  if (!app && found.length < 5 && asked.length) {
    const r = await sh("/usr/bin/man", ["-k", asked[asked.length - 1]], { timeout: 6000 });
    found.push(...r.out.split("\n").filter((l) => /\((?:1|8)\)/.test(l)).slice(0, 10).map((l) => ({ what: l.replace(/\s+/g, " ").slice(0, 160), how: "terminal" })));
  }
  return { ...(app ? { app } : {}), found, total: scored.length };
}
