// Orders about the Mac that need no model: "lance un minuteur de 5 minutes", "coupe le Wi-Fi", "range mon bureau".
// Whole sentences only, in French and English; the action itself is in src/mac/actions.ts.
import { canGoBack } from "../mac/undo.ts";
import { paneFor } from "../mac/panes.ts";
import { readWorkspaces } from "../mac/workspaces.ts";
import { nameKey } from "../core/named.ts";
import type { MacArgs } from "../mac/actions.ts";
import type { Plan } from "./fastpath.ts";

const NUM: Record<string, number> = { un: 1, une: 1, a: 1, an: 1, one: 1, deux: 2, two: 2, trois: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, sept: 7, seven: 7, huit: 8, eight: 8, neuf: 9, nine: 9, dix: 10, ten: 10, onze: 11, eleven: 11, treize: 13, thirteen: 13, quatorze: 14, fourteen: 14, seize: 16, sixteen: 16, "dix-sept": 17, seventeen: 17, "dix-huit": 18, eighteen: 18, "dix-neuf": 19, nineteen: 19, douze: 12, twelve: 12, quinze: 15, fifteen: 15, vingt: 20, twenty: 20, "vingt-cinq": 25, trente: 30, thirty: 30, quarante: 40, forty: 40, "quarante-cinq": 45, cinquante: 50, soixante: 60, sixty: 60 };
const N = `(?:\\d{1,3}|${Object.keys(NUM).sort((a, b) => b.length - a.length).join("|")})`;
const num = (s: string) => NUM[s] ?? Number(s);
const DURATION = `(?:une demi[- ]heure|half an hour|un quart d'heure|${N} ?(?:secondes?|seconds?|sec|s|minutes?|mins?|mn|heures?|hours?|h)(?: (?:et demie?|and a half)| ?(?:et |and )?${N}(?: ?(?:secondes?|seconds?|minutes?|mins?))?)?)`;
// In minutes. "1 h 30", "2 minutes 30", "une heure et demie".
export function minutes(s: string): number | null {
  if (/^(?:une demi[- ]heure|half an hour)$/.test(s)) return 30;
  if (s === "un quart d'heure") return 15;
  const m = s.match(new RegExp(`^(${N}) ?(\\p{L}+)(?: (et demie?|and a half)| ?(?:et |and )?(${N}).*)?$`, "u"));
  if (!m) return null;
  const unit = /^h/.test(m[2]) ? 60 : /^s/.test(m[2]) ? 1 / 60 : 1;
  return num(m[1]) * unit + (m[3] ? unit / 2 : m[4] ? num(m[4]) * unit / 60 : 0);
}
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const HOUR = "(?:à|at) (\\d{1,2}) ?(?:h|heures?|:)? ?(\\d{2})?";
const WHEN = `(?:dans ${DURATION}|in ${DURATION}|(?:(?:demain|tomorrow|aujourd'hui|today|ce soir|tonight|${DAYS.join("|")})(?: (?:matin|soir))?)(?: ${HOUR})?|${HOUR})`;
// Local time without a zone, as src/mac/actions.ts reads it.
export function moment(s: string, now = new Date()): string | null {
  const d = new Date(now), inside = s.match(new RegExp(`^(?:dans|in) (${DURATION})$`));
  if (inside) d.setTime(+now + minutes(inside[1])! * 60000);
  else {
    const at = s.match(new RegExp(HOUR)), day = DAYS.findIndex((x) => s.startsWith(x));
    if (/^(?:demain|tomorrow)/.test(s)) d.setDate(d.getDate() + 1);
    else if (day >= 0) d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7));
    let h = at ? Number(at[1]) : /soir|tonight/.test(s) ? 19 : 9;
    if (h > 23 || Number(at?.[2] ?? 0) > 59) return null;
    if (at && h < 12 && /soir|tonight/.test(s)) h += 12;
    d.setHours(h, Number(at?.[2] ?? 0), 0, 0);
    if (d <= now) { if (!at || day >= 0 || /^(?:demain|tomorrow|aujourd|today|ce soir|tonight)/.test(s)) return null; d.setDate(d.getDate() + 1); } // "à 8 h", said at noon: tomorrow
  }
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const ON = "(?:allume|active|mets|remets|rallume|réactive|turn on|enable|switch on)", OFF = "(?:éteins|désactive|coupe|enlève|turn off|disable|switch off)";
const MAC = "(?:le mac|mon mac|l'ordi(?:nateur)?|mon ordi(?:nateur)?|the mac|my mac|the computer|my computer)";
const FOLDER = "(?:bureau|téléchargements?|documents|images|vidéos|musique|desktop|downloads|pictures|movies|music)";
const SIDE: Record<string, string> = { gauche: "left", droite: "right", haut: "top", bas: "bottom", left: "left", right: "right", top: "top", bottom: "bottom" };

const does = (label: string, action: string, args: MacArgs = {}): Plan => ({ label, steps: [{ cmd: "mac", args: { action, with: args } }] });
// The Mac's views, settings, windows, text and pointer. SHOW means on screen: "montre-moi mes apps" is never a list of names.
const SHOW = "(?:(?:montres?|affiches?|ouvres?|fais voir|fais[- ]moi voir|donnes?)(?:[- ]moi)? |(?:je (?:veux|voudrais) )?voir |fais apparaître |show (?:me )?|open |display )(?:que |juste |seulement |vraiment |absolument |just )*";
const ALL = "(?:toutes? (?:mes|les|nos) |tous (?:mes|les) |la liste (?:de (?:toutes )?(?:mes|les) |des )|mes |les |l'ensemble (?:de mes|des) |all (?:of )?(?:my |the )?|my |the |every )";
const APP = "(?:app(?:li)?s?|applis|applications?|logiciels|programmes|programs)", OPENED = "(?: (?:qui sont )?(?:ouvert(?:e)?s?|en cours|lancé(?:e)?s|open|running))";
const VIEW: [string, string, string][] = [
  ["Tes fenêtres", "windows", `${SHOW}?(?:${ALL})?(?:fenêtres|windows)(?:${OPENED})?|${SHOW}(?:${ALL})?${APP}${OPENED}|${SHOW}?(?:tout ce qui est ouvert|everything (?:that is )?open)|(?:ouvre |lance |open )?mission control|vue d'ensemble`],
  ["Les fenêtres de l'app", "app-windows", `${SHOW}(?:${ALL})?(?:fenêtres|windows) (?:de (?:cette|l')\\s?${APP}|of this app)|(?:app )?exposé`],
  ["Tes apps", "apps", `${SHOW}(?:${ALL})${APP}(?: (?:installées|disponibles|du mac|de mon mac|sur mon mac|que j'ai|installed|on my mac))?|(?:ouvre |open )?(?:le )?launchpad|(?:toutes (?:mes|les) |all (?:my )?)(?:apps|applications)`],
  ["Le bureau", "desktop", `${SHOW}(?:le |mon |the |my )(?:bureau|desktop)|(?:cache|masque|enlève|hide) (?:toutes les fenêtres|tout|all (?:the )?windows|everything)`],
  ["Centre de contrôle", "control-center", `(?:${SHOW})?(?:le |the )?(?:centre de contr[ôo]le|control cent(?:er|re))`],
  ["Notifications", "notifications", `(?:${SHOW})(?:(?:le )?centre de notifications?|${ALL}notifications|the notification cent(?:er|re))|(?:j'ai|est-ce que j'ai) des notifications`],
  ["Spotlight", "spotlight", `(?:${SHOW}|lance )?spotlight`],
  ["Emojis", "emoji", `${SHOW}(?:${ALL})?(?:émojis?|emojis?|smileys?|symboles?|symbols)|mets un (?:émoji|emoji|smiley)`],
  ["Forcer à quitter", "force-quit", `${SHOW}?(?:la fenêtre )?(?:pour )?forcer (?:une app(?:lication)? )?à quitter|${SHOW}force quit`],
  ["Outils de capture", "capture", `${SHOW}(?:les )?(?:outils?|options) de capture(?: d'écran)?|${SHOW}(?:the )?(?:screenshot|capture) tools?`],
  ["Note rapide", "quick-note", `(?:${SHOW}|crée |fais |prends )(?:une |a )?(?:note rapide|quick note)`],
  ["Économiseur d'écran", "screensaver", `(?:${SHOW}|lance |mets |démarre |start )(?:l'|un |the )?(?:économiseur d'écran|screen ?saver)`],
  ["Siri", "siri", `(?:${SHOW}|lance )siri`],
];
const TOGGLE: [string, string, string?][] = [
  ["night-shift", "(?:night ?shift|mode nuit|filtre (?:de )?lumière bleue|(?:les )?couleurs chaudes|blue light filter)"], ["true-tone", "true ?tone"],
  ["invert", "(?:les )?couleurs inversées|(?:l')?inversion des couleurs|inverted colou?rs"], ["grayscale", "(?:les )?niveaux de gris|(?:le |l'écran en )?noir et blanc|gr[ae]yscale", "(?:mets|passe) (?:l'écran |le mac )?en (?:noir et blanc|niveaux de gris)"],
  ["contrast", "(?:le )?contraste élevé|high contrast", "augmente le contraste"], ["reduce-motion", "(?:la )?réduction des animations|reduced? motion", "(?:réduis|réduire) les animations"],
  ["reduce-transparency", "(?:la )?réduction de (?:la )?transparence|reduced? transparency", "(?:réduis|réduire|enlève) la transparence"], ["voiceover", "voice ?over|(?:le )?lecteur d'écran"], ["zoom", "(?:le )?zoom (?:de l'écran|d'écran)|screen zoom|(?:la )?loupe"],
  ["sticky-keys", "(?:les )?touches (?:à )?auto-?maintien|sticky keys"], ["stage-manager", "stage manager"], ["dock-magnification", "(?:l')?agrandissement du dock|(?:la )?loupe du dock|dock magnification"],
  ["desktop-widgets", "(?:les )?widgets(?: (?:du|sur le) bureau)?|(?:the )?(?:desktop )?widgets"], ["desktop-icons", "(?:les )?ic[ôo]nes (?:du|sur le) bureau|(?:the )?desktop icons"], ["menu-bar-hide", "(?:le )?masquage de la barre (?:des|de) menus?"],
];
const UNIT: [string, string][] = [["char", "caract[èe]res?|lettres?|characters?|letters?"], ["word", "mots?|words?"], ["sentence", "phrases?|sentences?"], ["line", "lignes?|lines?"], ["paragraph", "paragraphes?|paragraphs?"]];
const ALL_TEXT = "tout(?: le texte)?|le texte|le document|(?:all|the)(?: the)? text|everything";
const EDIT: [string, string, string?][] = [
  ["select", "sélectionne|select"], ["delete", "supprime|efface|enlève|delete|remove"], ["cut", "coupe|cut"], ["copy", "copie|copy"], ["upper", "mets|met|put|make", "en majuscules?|in (?:upper ?case|capitals)|upper ?case"], ["lower", "mets|met|put|make", "en minuscules?|in lower ?case|lower ?case"],
  ["bold", "mets|met|make", "en gras|bold"], ["italic", "mets|met|make", "en italique|italic"], ["underline", "souligne|underline"], ["quote", "mets|met|put", "entre guillemets|in quotes"], ["parens", "mets|met|put", "entre parenthèses|in (?:parentheses|brackets)"],
];
type Is = (re: string) => boolean; type M = (re: string) => RegExpMatchArray | null;
function systemOrder(said: string, t: string, is: Is, m: M): Plan | null {
  let x: RegExpMatchArray | null;
  for (const [label, place, re] of VIEW) if (is(re)) return does(label, "view", { place });
  if (is("(?:enlève|rabats?|referme|replie)(?:[- ](?:les?|la|tout))?|(?:ferme|quitte|cache|sors de) (?:mission control|launchpad|(?:le )?centre de (?:contr[ôo]le|notifications)|(?:les )?notifications|spotlight|la vue(?: d'ensemble)?)|close (?:mission control|(?:the )?control cent(?:er|re))")) return does("Fermer la vue", "view", { place: "close" });
  if (is("(?:ramène|remets|réaffiche|fais revenir) (?:toutes )?(?:les|mes) (?:fenêtres|apps|applications)|bring (?:back )?(?:all )?(?:my|the) windows back")) return does("Tout revient", "view", { place: "desktop", on: false });
  // desktops
  if (is("(?:va (?:sur |au )|passe (?:sur |au )|(?:change|changer) de )?(?:le )?bureau(?: (?:suivant|d'après|de droite))?|next (?:desktop|space)") && !/^(?:le )?bureau$/.test(t)) return does("Bureau suivant", "space", { place: "next" });
  if (is("(?:va (?:sur |au )|passe (?:sur |au )|reviens (?:sur |au ))?(?:le )?bureau (?:précédent|d'avant|de gauche)|previous (?:desktop|space)")) return does("Bureau précédent", "space", { place: "previous" });
  if ((x = m(`(?:va (?:sur |au )|passe (?:sur |au ))?(?:le )?bureau (?:numéro )?(${N})|(?:go to )?(?:desktop|space) (${N})`))) return does(`Bureau ${x[1] ?? x[2]}`, "space", { value: num((x[1] ?? x[2]).toLowerCase()) });
  if (is("(?:crée|ouvre|ajoute|fais) un (?:nouveau |autre )?bureau|(?:new|add a|create a) (?:new )?(?:desktop|space)")) return does("Nouveau bureau", "space", { place: "new" });
  if (is("(?:supprime|ferme|enlève) (?:ce|le) bureau|(?:remove|close) this (?:desktop|space)")) return does("Bureau supprimé", "space", { place: "remove" });
  if ((x = m("(?:envoie|mets|déplace|passe) (?:la|cette) fenêtre (?:sur|dans|vers|au) (?:le |l')?(?:bureau (suivant|précédent)|autre bureau)|move (?:this|the) window to the (next|previous) (?:desktop|space)"))) return does("Fenêtre déplacée", "space", { place: /préc|prev/i.test(x[1] ?? x[2] ?? "") ? "previous" : "next", on: true });
  // windows
  if (is("(?:cache|masque) (?:toutes )?les autres (?:apps?|applications?|fenêtres)|hide (?:the )?others?(?: apps| windows)?")) return does("Masquer les autres", "windows", { place: "hide-others" });
  if (is("(?:réduis|minimise) (?:toutes les|toutes mes) fenêtres|minimi[sz]e all (?:the )?windows")) return does("Réduire tout", "windows", { place: "minimize-all" });
  if (is("(?:(?:passe à la |va à la )?fenêtre suivante|l'autre fenêtre|next window)(?: de (?:l'app|cette app)(?:lication)?)?")) return does("Fenêtre suivante", "windows", { place: "next-window" });
  if (is("(?:reviens (?:à|sur) |retourne (?:à|sur) |passe à )?l'app(?:li|lication)? (?:précédente|d'avant)|(?:switch to (?:the )?)?(?:last|previous) app")) return does("App précédente", "windows", { place: "next-app" });
  if (is("(?:ferme|quitte) (?:tout(?:es)? )(?:mes |les )?(?:apps?|applications?|logiciels)|(?:close|quit) (?:all|every) (?:my |the )?apps?")) return does("Tout fermer", "windows", { place: "quit-all" });
  // on and off
  for (const [name, what, plus] of TOGGLE) {
    if (is(`(?:${ON}|montre|affiche|show|passe en|mets en) (?:le |la |les |l'|the )?(?:${what})${plus ? `|${plus}` : ""}`)) return does(name, "toggle", { name, on: true });
    if (is(`(?:${OFF}|cache|masque|arrête|quitte|hide|stop) (?:le |la |les |l'|the )?(?:${what})`)) return does(name, "toggle", { name, on: false });
  }
  if (is("(?:cache|masque)(?: automatiquement)? la barre (?:des|de) menus?|hide the menu bar")) return does("Barre des menus", "toggle", { name: "menu-bar-hide", on: true });
  if (is("(?:montre|affiche|remets) la barre (?:des|de) menus?|show the menu bar")) return does("Barre des menus", "toggle", { name: "menu-bar-hide", on: false });
  if (is(`(?:ne me dérange(?:z)? (?:pas|plus)|${ON} (?:le mode )?ne pas déranger|(?:mets|passe)(?:-toi| toi|-moi)? en (?:mode )?ne pas déranger|do not disturb(?: on)?|${ON} do not disturb|coupe (?:les|mes) notifications)`)) return does("Ne pas déranger", "focus", { on: true });
  if (is(`${OFF} (?:le mode )?ne pas déranger|(?:remets|rallume|réactive) (?:les|mes) notifications|tu peux me déranger|${OFF} do not disturb`)) return does("Ne pas déranger", "focus", { on: false });
  if ((x = m("(?:active|mets|lance) (?:la |le |ma )?(?:mode )?concentration (.+)|turn on (?:the )?(.+) focus"))) return does(`Concentration ${x[1] ?? x[2]}`, "focus", { name: x[1] ?? x[2], on: true });
  // Dock, screen, keyboard
  if ((x = m("(?:mets|met|place|déplace) le dock (?:à |en |sur la )?(gauche|droite|bas)|(?:put|move) the dock (?:on |to )?(?:the )?(left|right|bottom)"))) return does("Dock", "dock", { place: SIDE[(x[1] ?? x[2]).toLowerCase()] });
  if (is("(?:agrandis|grossis) (?:tout )?(?:l'affichage|ce qui est à l'écran|l'écran)|(?:écris|affiche) (?:tout )?plus gros|make everything (?:bigger|larger)")) return does("Plus gros", "screen_size", { change: -1 });
  if (is("(?:plus de place (?:sur|à) l'écran|affiche plus de choses|(?:affiche )?tout plus petit)|make everything smaller|more space on (?:the |my )?screen")) return does("Plus de place", "screen_size", { change: 1 });
  if (is("(?:passe|mets) (?:le |mon )?clavier en .+|switch (?:the )?keyboard to .+")) return does("Clavier", "keyboard_language", { name: said.replace(/^.*?\s(?:en|to)\s/i, "") });
  // Finder
  if ((x = m("(?:mets|met|affiche|passe)(?: le finder| les fichiers| ça)? en (?:mode |vue )?(liste|colonnes?|ic[ôo]nes?|galerie)|(?:show )?(?:as )?(list|column|icon|gallery) view"))) { const v = (x[1] ?? x[2]).toLowerCase(); return does("Finder", "finder_view", { place: /^l/.test(v) ? "list" : /^c/.test(v) ? "columns" : /^i/.test(v) ? "icons" : "gallery" }); }
  if ((x = m("(?:trie|classe|range) (?:les fichiers |ça |le finder )?par (nom|date|taille|type|genre)|sort (?:the files |this )?by (name|date|size|kind)"))) return does("Trier", "finder_view", { to: ({ nom: "name", taille: "size", type: "kind", genre: "kind" } as Record<string, string>)[(x[1] ?? x[2]).toLowerCase()] ?? (x[1] ?? x[2]).toLowerCase() });
  if ((x = m("(?:mets|met|ajoute) (?:un |le )?tag (.+?)(?: (?:à|sur) (?:ce fichier|ces fichiers|ce dossier|la sélection|ça))?|tag (?:this|these)(?: files?)? (.+)"))) return does(`Tag ${x[1] ?? x[2]}`, "tag", { name: x[1] ?? x[2] });
  if (is("(?:envoie|partage)(?: (?:ça|ce fichier|ces fichiers|la sélection))? (?:par|en|avec|via) airdrop|(?:share|send) (?:this|these)(?: files?)? (?:with|by|via) airdrop|airdrop this")) return does("AirDrop", "share", { to: "airdrop" });
  if (is("(?:montre(?:-moi)? )?(?:un )?aperçu (?:de |du )?(?:ce |cette )?(?:fichier|document|image|photo)|coup d'œil(?: sur ce fichier)?|quick look|preview this file")) return does("Aperçu", "preview");
  if (is("(?:lis|montre|affiche|donne)(?:-moi)? les (?:informations|infos) (?:de |du |sur )(?:ce |cette |la )?(?:fichier|dossier|sélection)|get info")) return does("Informations", "file_details");
  if (is("imprime(?:r)?(?: (?:ça|cette page|ce document|la page|le document))?|print(?: (?:this|it|the page))?")) return does("Imprimer", "print");
  // pointer
  if (is(`${SHOW}(?:les |des |the )?(?:numéros|chiffres|numbers)|numérote (?:l'écran|les boutons|tout)`)) return does("Numéros", "numbers");
  if (is("(?:cache|enlève|retire|masque) les (?:numéros|chiffres)|hide (?:the )?numbers")) return does("Numéros", "numbers", { on: false });
  if ((x = m(`(?:(double|triple)[- ]?)?(?:clique|clic|click|appuie|ouvre|choisis|press|pick)(?:e)?(?: (droit))? (?:sur )?(?:le )?(?:numéro |number )(${N})|(?:(double|triple)[- ]?)?(?:clique|clic|click)(?:e)?(?: (droit))? (?:sur |on )?(?:le )?(\\d{1,3})`))) {
    const how = (x[1] ?? x[4])?.toLowerCase() ?? (x[2] ?? x[5] ? "right" : "click"); return does(`Numéro ${x[3] ?? x[6]}`, "pointer", { place: how, value: num((x[3] ?? x[6]).toLowerCase()) });
  }
  if ((x = m("(?:fais (?:un )?)?cli(?:c|que) droit sur (?:le |la |l'|les )?(.+)|right[- ]click (?:on )?(?:the )?(.+)")) && !/ (?:et|puis|and|then) /i.test(x[1] ?? x[2])) return does(`Clic droit sur ${x[1] ?? x[2]}`, "pointer", { place: "right", query: x[1] ?? x[2] });
  if ((x = m("(?:double[- ]?cli(?:c|que)) sur (?:le |la |l'|les )?(.+)|double[- ]click (?:on )?(?:the )?(.+)")) && !/ (?:et|puis|and|then) /i.test(x[1] ?? x[2])) return does(`Double-clic sur ${x[1] ?? x[2]}`, "pointer", { place: "double", query: x[1] ?? x[2] });
  if ((x = m("(?:défile|fais défiler|va|scroll) (?:un peu )?(?:vers |à )?(?:la )?(gauche|droite|left|right)"))) return does(`Défiler à ${x[1]}`, "scroll", { place: SIDE[x[1].toLowerCase()] });
  // text
  if ((x = m("(?:remplace|change) [\"«“]?\\s?(.+?)\\s?[\"»”]? par [\"«“]?\\s?(.+?)\\s?[\"»”]?|replace [\"“]?(.+?)[\"”]? (?:with|by) [\"“]?(.+?)[\"”]?")) && !/^(?:le|la|les|l'|the|mon|ma|ce|cette) (?:fichier|image|photo|file|logo)/i.test(x[1] ?? x[3])) return does(`Remplacer « ${x[1] ?? x[3]} »`, "edit_text", { place: "replace", query: x[1] ?? x[3], text: x[2] ?? x[4] });
  for (const [place, verb, tail] of EDIT) {
    const wrap = (what: string) => `(?:${verb}) ${what}${tail ? ` (?:${tail})` : ""}`;
    if (is(wrap(`(?:${ALL_TEXT})`)) && !(place === "delete" && !/texte|text/.test(t)) && !(tail === undefined && /^(?:copie|copy|coupe|cut|sélectionne|select) tout$/.test(t))) return does("Texte", "edit_text", { place, to: "all" });
    if (is(wrap("(?:la sélection|ça|the selection|this)")) && tail) return does("Texte", "edit_text", { place });
    for (const [to, unit] of UNIT) {
      if ((x = m(wrap(`(?:le |la |les |l'|the )?(?:(${N}) )?(?:(premi(?:er|ère)s?|first|derni(?:er|ère)s?|précédente?s?|last|previous|prochaine?s?|suivante?s?|next) )?(?:(${N}) )?(?:${unit})(?: (précédente?s?|suivante?s?|d'avant|d'après))?`)))) {
        const many = x[1] ?? x[3], n = many ? num(many.toLowerCase()) : 1, way = (x[2] ?? x[4] ?? "").toLowerCase();
        if (!way && many) return null; // "supprime trois mots": which ones?
        return does("Texte", "edit_text", { place, to, ...(/^(?:prem|first)/.test(way) ? { value: n, name: "first" } : way ? { value: /suiv|proch|next|après/.test(way) ? n : -n } : {}) });
      }
    }
  }
  if ((x = m("(?:mets|place|va|vas) (?:le curseur )?(?:au|à la|à) (début|fin) (?:de la |du |de l')?(ligne|phrase|paragraphe|texte|mot)|(?:go to|move to) (?:the )?(start|end) of (?:the )?(line|sentence|paragraph|text|word)"))) {
    const u = (x[2] ?? x[4]).toLowerCase(); return does("Curseur", "edit_text", { place: /^(?:fin|end)$/i.test(x[1] ?? x[3]) ? "end" : "start", to: /^te/.test(u) ? "all" : UNIT.find(([, re]) => new RegExp(`^(?:${re})$`).test(u))![0] });
  }
  // workspaces and phrases
  if ((x = m("(?:enregistre|sauvegarde|retiens|mémorise|garde) (?:cet |mon |l')?(?:espace(?: de travail)?|(?:cette |ma )?disposition|mes fenêtres|ces fenêtres)(?: (?:actuel(?:le)?s?|en cours))? (?:sous le nom(?: de)?|comme|sous) [\"«]?(.+?)[\"»]?|(?:save|remember) (?:this|my) (?:workspace|setup|layout|windows) as (.+)"))) return does(`Espace ${x[1] ?? x[2]}`, "save_workspace", { name: x[1] ?? x[2] });
  const spaces = readWorkspaces(), key = nameKey(said), named = key.replace(/^(?:ouvre|lance|mets|remets|charge|restaure|prépare|open|load|restore|set ?up) (?:mon |ma |mes |l'|le |la |my |the )?(?:espace(?: de travail)? |workspace )?/, "");
  if (Object.hasOwn(spaces, key) && key.includes(" ")) return does(`Espace ${key}`, "open_workspace", { name: key }); // its name alone, when it is more than a word
  if (named !== key && Object.hasOwn(spaces, named)) return does(`Espace ${named}`, "open_workspace", { name: named });
  if ((x = m("(?:quand|lorsque|chaque fois que) je (?:te )?dis [\"«“]?\\s?(.+?)\\s?[\"»”]?\\s?(?:,|:) ?(?:tu |alors )?(.+)|(?:when|whenever) i say [\"“]?(.+?)[\"”]?, ?(.+)"))) return does(`« ${x[1] ?? x[3]} »`, "teach_phrase", { name: x[1] ?? x[3], text: x[2] ?? x[4] });
  if ((x = m("(?:oublie|supprime) (?:la )?phrase [\"«]?(.+?)[\"»]?|forget (?:the )?phrase (.+)"))) return does("Oublier", "phrases", { name: x[1] ?? x[2], on: false });
  return null;
}
// said: as spoken, without its final punctuation (names keep their capitals).
const ORDER: Record<string, string> = { ouvrir: "ouvre", mettre: "mets", remettre: "remets", faire: "fais", aller: "va", "réduire": "réduis" };
export function macOrder(heard: string): Plan | null {
  // "tu peux me montrer mes apps": the order is the same as "montre mes apps".
  const said = heard.replace(/^\p{L}+(?=\s)/u, (v) => ORDER[v.toLowerCase()] ?? (/^\p{L}{3,}er$/u.test(v) ? v.slice(0, -1) : v));
  const t = said.toLowerCase(), is = (re: string) => new RegExp(`^(?:${re})$`, "u").test(t);
  const m = (re: string) => said.match(new RegExp(`^(?:${re})$`, "iu"));
  let x: RegExpMatchArray | null;

  const own = systemOrder(said, t, is, m);
  if (own) return own;
  if (is(`(?:verrouille|bloque) (?:${MAC}|l'écran|ma session)|lock (?:the |my )?(?:screen|mac|computer)`)) return does("Verrouiller", "lock");
  if (is("(?:éteins|coupe) (?:l'écran|les écrans)|turn off (?:the |my )?(?:screen|display)")) return does("Éteindre l'écran", "sleep_screen");
  if (is(`(?:mets|met) ${MAC} en veille|(?:endors|fais dormir) ${MAC}|put (?:the |my )?(?:mac|computer) to sleep`)) return does("Mettre en veille", "sleep");
  if (is(`(?:redémarre|relance) ${MAC}|(?:restart|reboot) (?:the |my )?(?:mac|computer)`)) return does("Redémarrer le Mac", "restart");
  if (is(`éteins ${MAC}|shut down (?:the |my )?(?:mac|computer)`)) return does("Éteindre le Mac", "shut_down");
  if ((x = m(`(?:garde|laisse) ${MAC} (?:allumé|éveillé)(?: (?:pendant )?(${DURATION}))?|empêche ${MAC} de (?:dormir|se mettre en veille)(?: pendant (${DURATION}))?|keep (?:the |my )?(?:mac|computer) awake(?: for (${DURATION}))?`))) { const d = x[1] ?? x[2] ?? x[3]; return does("Garder le Mac allumé", "keep_awake", d ? { value: minutes(d.toLowerCase())! } : {}); }
  if (is(`(?:laisse ${MAC} (?:dormir|se mettre en veille))|let (?:the |my )?(?:mac|computer) sleep`)) return does("Veille permise", "keep_awake", { on: false });

  for (const [name, re] of [["wifi", "wi-?fi"], ["bluetooth", "bluetooth"]] as const) {
    if (is(`${ON} (?:le |the )?${re}`)) return does(`${name} on`, name, { on: true });
    if (is(`${OFF} (?:le |the )?${re}`)) return does(`${name} off`, name, { on: false });
  }
  if ((x = m("(?:(?:mets|règle|monte|baisse) )?(?:la )?luminosité (?:à |au )?(\\d{1,3}|maximum|max|minimum|moitié|fond)(?: ?%| pour ?cents?)?|(?:set )?(?:the )?brightness (?:to |at )?(\\d{1,3})(?: ?%| percent)?")))
    { const v = (x[1] ?? x[2]).toLowerCase(), n = { maximum: 100, max: 100, fond: 100, minimum: 5, "moitié": 50 }[v] ?? Number(v); return n <= 100 ? does(`Luminosité ${n} %`, "brightness", { value: n }) : null; }
  if (is("(?:monte|augmente)(?: un peu)? la luminosité(?: un peu)?|(?:mets l'écran |un peu )?plus lumineux|(?:turn up|raise|increase) (?:the )?brightness|brightness up")) return does("Plus lumineux", "brightness", { change: 12 });
  if (is("(?:baisse|diminue|réduis)(?: un peu)? la luminosité(?: un peu)?|(?:mets l'écran |un peu )?moins lumineux|(?:turn down|lower|decrease|dim) (?:the )?(?:brightness|screen)|brightness down")) return does("Moins lumineux", "brightness", { change: -12 });

  if (is("(?:fais |prends )?(?:une )?capture (?:d'une (?:zone|partie)(?: de l'écran)?|d'une partie)|take a screenshot of (?:an area|a part)(?: of the screen)?")) return does("Choisis la zone", "screenshot", { place: "area" });
  if (is("copie (?:une capture (?:d'écran|de l'écran)|l'écran)|copy a screenshot")) return does("Capture copiée", "screenshot", { place: "clipboard" });
  if (is("(?:enregistre|filme) (?:l'écran|mon écran)|(?:lance|démarre|commence) (?:un |l')enregistrement (?:d'écran|de l'écran)|record (?:the |my )?screen")) return does("J'enregistre l'écran", "record_screen");
  if (is("arrête (?:l'enregistrement|d'enregistrer)(?: (?:d'écran|de l'écran|l'écran))?|stop (?:the )?(?:screen )?recording")) return does("Fin de l'enregistrement", "record_screen", { on: false });

  if ((x = m(`(?:(?:mets|lance|démarre|programme|règle|fais)(?:-moi)? )?(?:un |le )?(?:minuteur|minuterie|timer|compte à rebours) (?:de |pour |sur )?(${DURATION})(?: pour (?:les? |la |l')?(.+))?|(?:set |start )?(?:a )?timer (?:for |of )?(${DURATION})|(?:set )?(?:a )?(${DURATION}) timer`))) { const d = x[1] ?? x[3] ?? x[4]; return does(`Minuteur ${d}`, "timer", { value: minutes(d.toLowerCase())!, ...(x[2] ? { text: x[2] } : {}) }); }
  if (is("(?:annule|arrête|stoppe|coupe) (?:le |mon |les )?(?:minuteurs?|timers?|minuterie)|(?:cancel|stop) (?:the |my )?timers?")) return does("Minuteur annulé", "cancel_timer");
  if (is("(?:il reste combien(?: de temps)?|combien de temps (?:il )?reste(?:-t-il)?)(?: (?:au|sur le|à mon) (?:minuteur|timer))?|how (?:long|much time) (?:is )?left(?: on (?:the|my) timer)?")) return does("Minuteur", "timers");
  if ((x = m(`(?:rappelle|rappelles)-?(?:moi| moi) (${WHEN}) (?:de |d'|que |qu')(.+)`) ?? m(`remind me (${WHEN}) to (.+)`))) { const w = moment(x[1].toLowerCase()); return w ? does("Rappel", "reminder", { text: x.at(-1)!, when: w }) : null; }
  if ((x = m(`(?:rappelle|rappelles)-?(?:moi| moi) (?:de |d'|que |qu')(.+?),? (${WHEN})`) ?? m(`remind me to (.+?) (${WHEN})`))) { const w = moment(x[2].toLowerCase()); return w ? does("Rappel", "reminder", { text: x[1], when: w }) : null; }
  if ((x = m("(?:ajoute|crée|mets) un rappel ?(?:pour |: |, |de |d')(.+)|add a reminder (?:to |: )(.+)")) && !new RegExp(`(?:${WHEN})`, "iu").test(x[1] ?? x[2])) return does("Rappel", "reminder", { text: x[1] ?? x[2] });
  if (is("(?:lis|montre|quels sont|c'est quoi)(?:-moi)? mes rappels|qu'est-ce que j'ai à faire|(?:what are|show) my reminders")) return does("Tes rappels", "reminders");
  if (is("qu'est-ce que j'ai (?:de prévu )?aujourd'hui|(?:c'est quoi |montre(?:-moi)? )?mon (?:agenda|programme|planning)(?: (?:d'aujourd'hui|du jour))?|what(?:'s| is) on my calendar(?: today)?")) return does("Aujourd'hui", "events");
  if (is("qu'est-ce que j'ai (?:de prévu )?demain|mon (?:agenda|programme|planning) (?:de |pour )?demain")) return does("Demain", "events", { when: moment("demain")!.slice(0, 10) });

  if (is("(?:il est )?quelle heure (?:est[- ]il|il est)|il est quelle heure|(?:on est|c'est|nous sommes) (?:quel jour|le combien)|quel jour (?:on est|sommes[- ]nous|est-on)|what time is it|what(?:'s| is) the (?:time|date)|what day is it")) return does("Date et heure", "date");
  if (is("(?:il (?:me )?reste )?combien (?:de|j'ai de) batterie(?: (?:il )?(?:me )?reste)?|(?:quel est )?(?:le )?niveau de (?:la )?batterie|battery(?: level)?|how much battery (?:do i have|is left)")) return does("Batterie", "battery");
  if (is("(?:il (?:me )?reste )?combien (?:de place|d'espace)(?: (?:il )?(?:me )?reste(?:-t-il)?)?(?: (?:sur|dans) (?:le |mon )?(?:mac|disque|ordi))?|(?:quel est )?l'espace (?:disque|libre)|how much (?:disk )?space (?:is left|do i have)")) return does("Espace disque", "disk");
  if (is("(?:quelle est |c'est quoi )?mon adresse ip|what(?:'s| is) my ip(?: address)?|(?:est-ce que )?(?:j'ai|ai-je) (?:internet|du réseau)|(?:teste|vérifie) (?:ma |la )?(?:connexion|internet)(?: internet)?")) return does("Réseau", "network");
  if (is("(?:qu'est-ce qui|quelle app(?:lication)?) (?:ralentit|prend de la (?:mémoire|place) sur|fait ramer|consomme sur) (?:le|mon) mac|pourquoi (?:le|mon) mac (?:rame|est lent)|what(?:'s| is) slowing (?:down )?my mac(?: down)?")) return does("Ce qui travaille", "busiest");

  if (is("(?:vide|vider|supprime|supprimer|efface|effacer|nettoie|nettoyer) (?:(?:tout )?ce qu'il y a dans |le contenu de )?(?:la |ma |mes )?(?:corbeille|poubelle)s?|empty (?:the |my )?trash")) return does("Vider la corbeille", "empty_trash");
  if ((x = m(`(?:crée|créer|fais)(?:-moi)? un (?:nouveau )?dossier (?:appelé |nommé |qui s'appelle )?["«]?(.+?)["»]?(?: (?:sur|dans) (?:le |mon |mes |les )?(${FOLDER}))?|(?:create|make) a (?:new )?folder (?:called |named )?(.+?)(?: (?:on|in) (?:the |my )?(${FOLDER}))?`))) {
    const name = (x[1] ?? x[3]).trim(), where = x[2] ?? x[4];
    return /^(?:sur|dans|on|in) |[/:]| (?:et|and|puis) | (?:sur|dans|on|in) /i.test(name) ? null : does(`Dossier « ${name} »`, "new_folder", { path: `${where ?? "Bureau"}/${name}` });
  }
  if ((x = m(`(?:ouvre|montre)(?:-moi)? (?:mes|les|le dossier(?: des?)?) (${FOLDER})|open (?:my|the) (${FOLDER}) folder|open my (${FOLDER})`))) return does(`Ouvrir ${x[1] ?? x[2] ?? x[3]}`, "open_file", { path: x[1] ?? x[2] ?? x[3] });
  if ((x = m(`(?:range|trie|organise|nettoie) (?:le |mon |mes |les )?(?:dossier )?(?:de |des )?(bureau|téléchargements?|desktop|downloads)|(?:tidy|clean|sort|organi[sz]e) (?:up )?(?:my |the )?(desktop|downloads)`))) return does("Ranger", "tidy", { path: x[1] ?? x[2] });
  // Only when everything can be taken back for sure; otherwise the model looks for a way.
  const undoes = "(?:annule|défais)(?: (?:ça|tout ça|tout|(?:la |ta )?dernière action|(?:tout )?ce que tu (?:viens de faire|as fait)))?|(?:remets|remet) (?:ça |tout )?comme (?:avant|c'était)|(?:c'était|je préférais) (?:mieux )?avant|undo(?: that| it| what you (?:just )?did)?|put it back(?: how it was)?";
  if (canGoBack() === "known" && is(undoes)) return does("Annuler", "undo_last");
  if (canGoBack("redo") === "known" && is("(?:refais|remets)(?:-?le| ça)?|rétablis(?:-?le| ça)?|redo(?: that| it)?|(?:non |finalement )+(?:remets|refais)(?:-?le| ça)?")) return does("Refaire", "redo_last");
  if (is("(?:annule|défais) (?:le |la )?(?:rangement|déplacement|mise à la corbeille|renommage)|remets les fichiers(?: (?:à leur place|comme avant))?|undo the (?:move|tidying|rename)")) return does("Annuler", "undo_files");
  if ((x = m("(?:cherche|trouve|retrouve|où est)(?:-moi)? (?:le |mon |un |mes |les )?(?:fichier|document|pdf|dossier)s? (?:appelé |nommé |qui s'appelle )?(.+)|(?:find|where is) (?:the |my )?(?:file|document|folder) (?:called |named )?(.+)")) && !/ (?:et|puis|and|dans|sur|in|on) /i.test(x[1] ?? x[2])) return does(`Chercher ${x[1] ?? x[2]}`, "find_files", { query: x[1] ?? x[2], on: true });
  if (is("éjecte(?: (?:le |les |la |mon |ma )?(?:disques?|clé(?: usb)?|tout))?|eject (?:the |all )?(?:disks?|drives?|usb(?: key| stick)?)")) return does("Éjecter", "eject");
  if (is("(?:montre|affiche) les fichiers cachés|show hidden files")) return does("Fichiers cachés", "hidden_files", { on: true });
  if (is("(?:cache|masque) les fichiers cachés|hide hidden files")) return does("Fichiers cachés", "hidden_files", { on: false });
  if (is("(?:cache|masque) le dock(?: automatiquement)?|hide the dock")) return does("Dock", "dock_autohide", { on: true });
  if (is("(?:montre|affiche|remets) le dock|show the dock")) return does("Dock", "dock_autohide", { on: false });

  if ((x = m("(?:ouvre|montre|va dans)(?:-moi)? (?:les )?(?:réglages|paramètres|préférences) (?:système )?(?:de |du |des |de la |de l'|d'|sur )(.+)|open (?:the )?(.+?) settings")) && paneFor(x[1] ?? x[2])) return does(`Réglages : ${x[1] ?? x[2]}`, "settings", { name: x[1] ?? x[2] });
  if ((x = m("(?:mets|met|place)(?: (?:la|cette) fenêtre| ça)? (?:à|en) (gauche|droite|haut|bas)|(?:put|move) (?:the |this )?window (?:on |to )?(?:the )?(left|right|top|bottom)"))) return does(`Fenêtre : ${x[1] ?? x[2]}`, "window", { place: SIDE[(x[1] ?? x[2]).toLowerCase()] });
  if (is("(?:agrandis|maximise) (?:la|cette) fenêtre|(?:mets|met) (?:la|cette) fenêtre en grand|maximi[sz]e (?:the |this )?window")) return does("Fenêtre en grand", "window", { place: "fill" });
  if (is("centre (?:la|cette) fenêtre|(?:mets|met) (?:la|cette) fenêtre au (?:centre|milieu)|cent(?:er|re) (?:the |this )?window")) return does("Fenêtre au centre", "window", { place: "center" });
  if (is("(?:sors|sortir|quitte|enlève) (?:du |le )?(?:mode )?plein écran|exit full ?screen")) return does("Fenêtre normale", "window", { place: "windowed" });

  if ((x = m("(?:mets|met|passe|envoie|bascule) le son (?:sur|dans) (?:le |la |les |mon |ma |mes )?(.+)|(?:switch|send|play) (?:the )?sound (?:to|on) (?:the |my )?(.+)")) && !/\d|^(?:muet|fond|maximum|minimum)$/.test(x[1] ?? x[2])) return does(`Son sur ${x[1] ?? x[2]}`, "sound_output", { name: x[1] ?? x[2] });
  if ((x = m("(?:lance|exécute|démarre) (?:le |mon )?raccourci (.+)|run (?:the |my )?(.+?) shortcut"))) return does(`Raccourci ${x[1] ?? x[2]}`, "run_shortcut", { name: x[1] ?? x[2] });
  if (is("(?:qu'est-ce que j'ai|c'est quoi ce que j'ai) copié|(?:lis|montre)(?:-moi)? (?:le |mon )?presse-papiers?|what did i copy|(?:show|read) (?:me )?(?:the |my )?clipboard")) return does("Presse-papiers", "clipboard");
  return null;
}
export const MAC_ORDERS_DITS = ["Montre-moi toutes mes applications", "Montre-moi toutes les fenêtres", "Montre le bureau", "Bureau suivant", "Ouvre le centre de contrôle", "Montre mes notifications", "Active ne pas déranger", "Active Night Shift", "Affiche les numéros", "Clique sur le numéro", "Clic droit sur", "Remplace", "Supprime le dernier mot", "Sélectionne la phrase", "Mets en gras", "Enregistre cet espace sous le nom", "Quand je dis", "Lance un minuteur de cinq minutes", "Annule le minuteur", "Rappelle-moi dans dix minutes de", "Coupe le Wi-Fi", "Allume le Bluetooth", "Monte la luminosité", "Verrouille le Mac", "Éteins l'écran", "Range mon bureau", "Vide la corbeille", "Crée un dossier", "Mets la fenêtre à gauche", "Enregistre l'écran", "Il est quelle heure"];
