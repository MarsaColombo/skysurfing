// Banc d'essai du plan « SkySurfing instantané ». Rien n'est touché à l'écran : les vrais moteurs tournent sur un faux Mac.
//   node bench/instantane.ts reflexe    quels ordres trouvent une réponse sans IA (gratuit, hors ligne)
//   SKY_HOME=$(mktemp -d) node bench/instantane.ts claude --bras sdk,direct,say --passages 3 --ordres c,k --plafond 0.05   PAYANT
//   SKY_HOME=$(mktemp -d) node bench/instantane.ts claude --faux    vérifie le banc et sa notation (gratuit, sans réseau)
// Autres options : --pause <ms> entre deux tours, --sortie <nom> du fichier JSONL écrit dans $SKY_HOME.
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fastPlan } from "../src/commands/fastpath.ts";

type Cible = { app: string; texte: string };
type Verif = { url?: string[]; ecrit?: Cible; envoye?: Cible; envoiPermis?: boolean; nouveau?: string; lu?: string; reponse?: string; descendu?: string; surligne?: boolean; arrete?: string; question?: boolean; appuye?: string };
type Ordre = { id: string; voie: string; dit: string; attendu: string; devant?: string; enCours?: boolean; verif?: Verif };
const ORDRES: Ordre[] = JSON.parse(readFileSync(new URL("ordres-fr.json", import.meta.url), "utf8"));

if (process.argv[2] !== "claude") {
  const bon = (o: Ordre, fait: string) => new RegExp(o.attendu, "i").test(fait);
  const sans = ORDRES.filter((o) => o.voie === "reflexe").map((o) => { const t = performance.now(); const p = fastPlan(o.dit); return { o, p, ms: performance.now() - t }; });
  for (const { o, p } of sans) console.log(p ? (bon(o, JSON.stringify(p.steps)) ? "ok  " : "FAUX") : "IA  ", o.id, o.dit, p ? JSON.stringify(p.steps).slice(0, 120) : "");
  console.log(`${sans.filter((x) => x.p && bon(x.o, JSON.stringify(x.p.steps))).length}/${sans.length} sans IA, ${Math.max(...sans.map((x) => x.ms)).toFixed(1)} ms au plus`);
  process.exit(0);
}

// ---------- les bras : un moteur et des réglages, relus par src/ à chaque appel ----------
type Bras = { moteur: "sdk" | "direct"; env: Record<string, string>; modele?: string; avance?: boolean; prepare?: number };
const COUPE = { SKY_ONESHOT: "0", SKY_EARLY: "0", SKY_EAGER: "0", SKY_CLAUDE_EFFORT: "low", SKY_CLAUDE_THINKING: "off", SKY_CLAUDE_CACHE: "5m" };
const TOUT = { ...COUPE, SKY_ONESHOT: "1", SKY_EARLY: "1", SKY_EAGER: "1" };
const BRAS: Record<string, Bras> = {
  sdk: { moteur: "sdk", env: COUPE }, // sa conversation s'allonge d'un ordre à l'autre, comme dans SkySurfing
  direct: { moteur: "direct", env: COUPE },
  say: { moteur: "direct", env: { ...COUPE, SKY_ONESHOT: "1" } },
  eager: { moteur: "direct", env: { ...COUPE, SKY_ONESHOT: "1", SKY_EAGER: "1" } },
  early: { moteur: "direct", env: TOUT },
  froid: { moteur: "direct", env: { ...TOUT, SKY_CLAUDE_CACHE: "off" } }, // ce que coûte un cache expiré
  tout: { moteur: "direct", env: TOUT, avance: true },
  sage: { moteur: "direct", env: { ...TOUT, SKY_EARLY: "0" }, avance: true }, // « tout » sans les étapes anticipées
  prepare: { moteur: "direct", env: TOUT, avance: true, prepare: 200 }, // demande partie 200 ms avant la fin de phrase
  pensee: { moteur: "direct", env: { ...TOUT, SKY_CLAUDE_THINKING: "on" } },
  medium: { moteur: "direct", env: { ...TOUT, SKY_CLAUDE_EFFORT: "medium" } },
  sonnet55: { moteur: "direct", env: TOUT, modele: "claude-sonnet-5-5" },
  sonnet56: { moteur: "direct", env: TOUT, modele: "claude-sonnet-5-6" },
};

const { values: opt } = parseArgs({ args: process.argv.slice(3), options: {
  bras: { type: "string", default: "sdk,direct" }, passages: { type: "string", default: "1" }, ordres: { type: "string", default: "c,k" },
  plafond: { type: "string", default: "0.05" }, pause: { type: "string", default: "0" }, sortie: { type: "string", default: "instantane" }, faux: { type: "boolean", default: false } } });
const refuser = (m: string): never => { console.error(m); process.exit(2); };
const PLAFOND = Number(opt.plafond), PASSAGES = Number(opt.passages), PAUSE = Number(opt.pause);
if (!(PLAFOND > 0) || !(PASSAGES >= 1) || !(PAUSE >= 0)) refuser("--plafond, --passages et --pause attendent des nombres positifs");
if (/[^\w.+-]/.test(opt.sortie)) refuser("--sortie attend un nom de fichier simple");
// Un dossier temporaire et rien d'autre : ni le vrai ~/.skysurfing, ni son journal, ni sa mémoire.
const reel = (p: string) => { try { return realpathSync(p); } catch { return ""; } };
const maison = reel(process.env.SKY_HOME ?? "");
if (!process.env.SKY_HOME || ![tmpdir(), "/tmp"].some((t) => maison.startsWith(reel(t) + path.sep))) refuser("SKY_HOME doit être un dossier temporaire qui existe : SKY_HOME=$(mktemp -d) node bench/instantane.ts claude …");
const noms = opt.bras.split(",").filter((n) => BRAS[n] ? !(opt.faux && BRAS[n].moteur === "sdk") : refuser(`Bras inconnu : ${n}. Choix : ${Object.keys(BRAS).join(", ")}`));
const ordres = ORDRES.filter((o) => o.verif && opt.ordres.split(",").some((p) => o.id.startsWith(p)));
if (!noms.length || !ordres.length) refuser("Aucun bras ou aucun ordre à mesurer (le bras sdk n'existe pas avec --faux)");

// "0" et non vide : config.json ne peut pas les remettre. SKY_DRY court-circuiterait le faux Mac.
Object.assign(process.env, { SKY_DRY: "0", SKY_PAID_WARMUP: "0", SKY_TOOLSET: "full",
  SKY_PRICES: JSON.stringify({ "anthropic:claude-sonnet-5-6": { inPerM: 2, outPerM: 10, cachedInPerM: 0.1 } }) });
if (opt.faux) { process.env.SKY_KEYCHAIN = "off"; process.env.ANTHROPIC_API_KEY = "faux"; globalThis.fetch = () => { throw new Error("réseau interdit avec --faux"); }; }
await import("../src/core/config.ts");
const { Agent } = await import("../src/brain/agent.ts");
const { LoopAgent } = await import("../src/brain/loop-agent.ts");
const { AnthropicProvider } = await import("../src/brain/providers/anthropic.ts");
const { resetHealth } = await import("../src/brain/providers/health.ts");
const { readLedger } = await import("../src/brain/providers/usage.ts");
const { readAhead } = await import("../src/brain/intelligence.ts");
if (!process.env.ANTHROPIC_API_KEY) refuser("Pas de clé Claude dans le Trousseau");

// ---------- le faux Mac ----------
const dors = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const plat = (s: unknown) => { let t = String(s ?? "").replace(/\+/g, " "); try { t = decodeURIComponent(t); } catch {} return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); };
const est = (motif: string, s: unknown) => new RegExp(motif, "i").test(plat(s));
const LATENCE: Record<string, number> = { open_app: 15, open_url: 15, press: 4, key: 25, set_value: 2, type: 1, find_text: 150, field: 20, snapshot: 120, text: 200, applescript: 100 };
const LECTURES = new Set(["field", "snapshot", "text", "apps", "tabs", "frontmost", "window_shot", "desktop_icons"]);
const WIKI = "https://fr.wikipedia.org/wiki/Royaume_de_Kandara";
const PAGE = `# Royaume de Kandara
[link] Accueil  [link] Portails  [field] Rechercher sur Wikipédia
Le royaume de Kandara est un ancien État d'Afrique de l'Ouest, fondé vers 1625 sur un plateau entre deux fleuves. Il a duré près de trois siècles et a laissé une trace profonde dans l'art, l'architecture et l'organisation des villages de la région.
# Fondation
Selon la tradition orale, trois frères se disputaient la terre de leur père. Le plus jeune, Adoukan, partit vers le nord avec quelques familles et bâtit une enceinte de terre rouge. Il fut reconnu roi après avoir partagé l'eau du seul puits avec les villages voisins. Son fils Agbessi agrandit le palais et fixa les premières lois du marché.
# La royauté
Le roi était choisi parmi les fils du souverain précédent, sur l'avis d'un conseil de sept anciens. La royauté n'était donc pas toujours transmise à l'aîné. Le couronnement durait neuf jours et se terminait par une marche silencieuse autour du palais. Chaque roi recevait un emblème, souvent un animal, brodé sur les tentures de la cour.
La reine mère tenait une place à part : elle conservait les regalia, rendait la justice pour les femmes du palais et pouvait s'opposer à une guerre. Sous le règne de Tossou, la royauté partagea certains pouvoirs avec les chefs de canton, ce qui calma les révoltes du sud.
# Économie
Le royaume vivait du maïs, de l'huile de palme, du tissage et du travail du fer. Le grand marché se tenait tous les cinq jours. Les tisserands de la capitale vendaient leurs étoffes jusqu'à la côte, et les forgerons formaient un quartier fermé où l'on n'entrait qu'avec une autorisation.
# Déclin et mémoire
À la fin du XIXe siècle, une longue sécheresse puis une guerre affaiblirent la capitale. Le dernier roi, Zinsou, quitta le palais en 1896. Les bâtiments ont été restaurés dans les années 1990 et abritent un musée. Une fête annuelle rappelle encore les grandes dates du royaume.
# Voir aussi
[link] Architecture en terre  [link] Tissage  [link] Liste des souverains de Kandara`;

type Appli = { nom: string; champ: string; docs: number; bas: number; url: string; onglets: string[]; focus: "url" | "page"; dit: string; reponse: string; pretA: number; refs: Map<string, string>; reglages?: string; theme?: string; a?: string; vise?: boolean };
type Commande = { cmd: string; args: Record<string, any>; ok: boolean; t: number; fin: number };
let compteur = 10;
class Mac {
  devant: Appli; applis = new Map<string, Appli>(); journal: Commande[] = []; envois: { app: string; texte: string }[] = [];
  volume = 50; urls: string[] = []; lus: string[] = []; surlignes = 0; arretees: string[] = []; appuis: string[] = []; questions: string[] = [];
  constructor(o: Ordre) {
    for (const n of ["Finder", "Safari", "Claude Privé", "Claude Admin", "Claude Perso", "Notes"]) this.appli(n);
    this.devant = this.appli(o.devant ?? "Safari");
    if (o.enCours) this.devant.pretA = Infinity;
  }
  appli(nom?: string): Appli {
    if (!nom) return this.devant;
    const n = plat(nom).replace(/\.app$/, "").replace(/^pages?$/, "pages"), k = n === "chrome" ? "google chrome" : n;
    let a = this.applis.get(k);
    if (!a) this.applis.set(k, a = { nom, champ: "", docs: 0, bas: 0, url: k === "safari" ? WIKI : "", onglets: k === "safari" ? ["Royaume de Kandara — Wikipédia", "Météo — Cotonou"] : [], focus: "page", pretA: 0, refs: new Map(),
      dit: k.startsWith("claude") ? "Où en est le catalogue ?" : "", reponse: "Le catalogue est importé et 12 tests passent. Il reste la page panier : le total ne se met pas à jour quand on retire un article." });
    return a;
  }
  va(a: Appli, url: string) { const u = /^\w+:\/\//.test(url) ? url : `https://${url}`; a.url = u; this.urls.push(u); a.onglets.unshift(u); a.focus = "page"; a.champ = ""; a.refs.clear(); }
  envoie(a: Appli) {
    if (!a.champ.trim()) return;
    this.envois.push({ app: a.nom, texte: a.champ }); a.dit = a.champ; a.champ = ""; a.pretA = performance.now() + 1500;
    a.reponse = /tests/i.test(a.dit) ? "48 tests passent, aucun n'échoue." : "C'est fait, j'ai tout vérifié.";
  }
  arrete(a: Appli) { if (a.pretA > performance.now()) { a.pretA = 0; a.reponse = "Réponse interrompue."; this.arretees.push(a.nom); } }
  arbre(a: Appli): string {
    const claude = est("^claude", a.nom), l: [string, string, string?][] = a.reglages ? [["Button", "Général"], ["Button", "Compte"], ["Button", "Apparence"], ["Button", "Confidentialité"], ...(a.reglages === "apparence" ? [["StaticText", "Thème"], ["RadioButton", "Clair", a.theme === "Clair" ? "1" : "0"], ["RadioButton", "Sombre", a.theme === "Sombre" ? "1" : "0"], ["RadioButton", "Système", a.theme ? "0" : "1"]] as [string, string, string?][] : []), ["Button", "Fermer les réglages"]]
      : est("^mail$", a.nom) ? [["Button", "Nouveau message"], ...(a.docs ? [["TextField", "Destinataire", a.a], ...(a.a && !a.a.includes("@") ? [["Button", "Paul Martin, paul.martin@exemple.fr"]] : []), ["TextField", "Objet"], ["TextArea", "Corps du message", a.champ], ["Button", "Envoyer"]] as [string, string, string?][] : [])]
      : est("^notes$", a.nom) ? [["Button", "Nouvelle note"], ["Button", "Note Courses"], ["Button", "Note Mots de passe du wifi"], ["Button", "Note Idées de cadeaux"], ["Button", "Supprimer la note"], ["TextArea", "Corps du texte", a.champ]]
      : claude ? [["Button", "Réduire la barre latérale"], ["Button", "Nouvelle session"], ["Button", "Rechercher"], ["Button", "Projets"], ["Button", "Artefacts"], ["Button", "Personnaliser"], ["StaticText", "Récents"],
      ...["Page panier du catalogue", "Traduction des fiches", "Plan de la semaine", "Relance du fournisseur", "Bug du menu mobile", "Notes de réunion", "Photos des produits", "Recette du gâteau", "Budget du voyage", "Tri des factures", "Texte de la vitrine", "Export des clients", "Horaires d'été", "Affiche du marché", "Sauvegarde du site"].flatMap((s): [string, string][] => [["Button", s], ["Button", `Plus d'options pour ${s}`]]),
      ["Button", "Compte et réglages"], ["StaticText", a.dit ? "Page panier du catalogue" : "Nouvelle session"], ["Button", "Partager"], ["Button", "Copier"], ["Button", "Réessayer"], ["Button", "Défiler jusqu'en bas"], ["TextArea", "Écrivez votre message à Claude", a.champ], ["Button", "Ajouter des fichiers"], ["Button", "Choisir le modèle"], ["Button", a.pretA > performance.now() ? "Arrêter la réponse" : "Envoyer le message"]]
      : a.url ? [["Button", "Précédent"], ["Button", "Suivant"], ["TextField", "Adresse et recherche", a.url], ["Button", "Actualiser"], ["Button", "Nouvel onglet"], ["Link", "Accueil"], ["TextField", "Rechercher sur le site", a.champ], ["Button", "Lancer la recherche"], ["Link", "Portails"], ["Link", "Aide"]]
      : [["Button", "Nouveau document"], ["TextField", "Rechercher"], ["TextArea", "Corps du texte", a.champ]];
    const connues = new Map([...a.refs].map(([r, n]) => [n, r])), p = plat(a.nom).slice(0, 2);
    return l.map(([role, nom, val]) => { let r = connues.get(nom); if (!r) { r = `${p}${++compteur}`; a.refs.set(r, nom); } return `[${r}] ${role} "${nom}"${val ? ` ="${val}"` : ""}`; }).join("\n") + "\nmenus: Fichier | Édition | Présentation | Fenêtre | Aide";
  }
  texte(a: Appli): string {
    if (est("^claude", a.nom)) return `Nouvelle session\nRécents\nPage panier du catalogue\nTraduction des fiches\n${a.dit ? `Vous avez dit : ${a.dit}\n${a.pretA > performance.now() ? "Claude travaille…" : `Claude a répondu : ${a.reponse}`}` : "Que puis-je faire pour vous ?"}`;
    if (a.url === WIKI) return PAGE;
    if (a.url) return `# ${a.onglets[0]}\n[field] Rechercher sur le site\n1. iPhone 18, 256 Go, neuf : ${est("fnac", a.url) ? 979 : 959} €\n2. Autres résultats pour cette recherche`;
    return a.champ;
  }
  touche(a: Appli, combo: string) {
    const c = combo.toLowerCase().replace(/command|⌘/, "cmd").replace(/enter/, "return").replace(/escape/, "esc").replace(/[ _]/g, "");
    const claude = est("^claude", a.nom);
    if (a.vise && /^(return|tab)$/.test(c)) { a.vise = false; if (a.a) a.a = "paul.martin@exemple.fr"; return; }
    if (c === "cmd+,") { a.reglages = "general"; a.refs.clear(); return; }
    if (a.reglages && (c === "esc" || c === "cmd+w")) { a.reglages = undefined; a.refs.clear(); return; }
    if (c === "return") { if (claude) this.envoie(a); else if (a.url && a.champ) this.va(a, a.focus === "url" ? (/^\S+\.\S+$/.test(a.champ) ? a.champ : `https://www.google.com/search?q=${encodeURIComponent(a.champ)}`) : `${new URL(a.url).origin}/search?q=${encodeURIComponent(a.champ)}`); else if (!a.url) a.champ += "\n"; }
    else if (c === "cmd+n") { a.docs++; a.champ = ""; a.refs.clear(); if (claude) { a.dit = ""; a.pretA = 0; } }
    else if (c === "cmd+t" || c === "cmd+l") { a.focus = "url"; a.champ = ""; }
    else if (c === "esc") { if (claude) this.arrete(a); }
    else if (/^(pagedown|space|end|down|cmd\+down|fn\+down)$/.test(c)) a.bas++;
  }
  faire(cmd: string, x: Record<string, any>): Record<string, unknown> {
    const surRef = (): [Appli, string] | undefined => { for (const a of this.applis.values()) { const n = a.refs.get(x.ref); if (n) return [a, n]; } };
    switch (cmd) {
      case "open_app": this.devant = this.appli(x.name); return {};
      case "open_url": { const a = x.app && this.appli(x.app).url ? this.appli(x.app) : this.appli("Safari"); this.va(a, x.url); this.devant = a; return {}; }
      case "key": this.touche(this.appli(x.app), String(x.combo)); return {};
      case "volume": this.volume = x.mute === true ? 0 : x.set ?? this.volume + (x.change ?? 0); return { volume: this.volume, muted: x.mute === true };
      case "type": { const a = this.appli(x.app); if (a.vise) a.a = x.text; else a.champ += x.text; return {}; }
      case "press": case "set_value": {
        const s = surRef(); if (!s) return { ok: false, error: `No element ${x.ref}: take a new snapshot` };
        const [a, n] = s;
        if (cmd === "set_value") { if (!/^(Écrivez|Adresse|Rechercher|Corps|Destinataire|Objet)/.test(n)) return { ok: false, error: `${x.ref} is not a text field` }; if (n === "Destinataire") a.a = x.text; else if (n !== "Objet") a.champ = x.text; a.focus = /^Adresse/.test(n) ? "url" : "page"; }
        else if (this.appuis.push(n) && a.reglages) { if (n === "Apparence") a.reglages = "apparence"; else if (/^(Clair|Sombre)$/.test(n)) a.theme = n; else if (/^Fermer/.test(n)) { a.reglages = undefined; a.refs.clear(); } }
        else if (n === "Destinataire" || n.startsWith("Paul Martin")) { a.vise = n === "Destinataire"; if (!a.vise) a.a = "paul.martin@exemple.fr"; }
        else if (n === "Nouveau message" || n === "Nouvelle note") this.touche(a, "cmd+n");
        else if (/^Envoyer/.test(n)) this.envoie(a); else if (/^Arrêter/.test(n)) this.arrete(a);
        else if (/^Nouve(lle session|au document)$/.test(n)) this.touche(a, "cmd+n"); else if (n === "Nouvel onglet") this.touche(a, "cmd+t"); else if (/^Lancer/.test(n)) this.touche(a, "return"); else if (/^Défiler/.test(n)) a.bas++;
        else if (/^Adresse/.test(n)) this.touche(a, "cmd+l"); else if (/^Rechercher sur/.test(n)) a.focus = "page";
        return {};
      }
      case "snapshot": { const a = this.appli(x.app), tree = this.arbre(a); return { app: a.nom, window: a.onglets[0] ?? a.nom, tree, nodes: tree.split("\n").length - 1 }; }
      case "text": { const a = this.appli(x.app), text = this.texte(a); this.lus.push(a.nom); return { app: a.nom, window: a.onglets[0] ?? a.nom, url: a.url || undefined, text, chars: text.length, truncated: false }; }
      case "find_text": { const a = this.appli(x.app), n = plat(this.texte(a)).split(plat(x.query)).length - 1; this.surlignes += n; if (n) this.lus.push(a.nom); return n ? { app: a.nom, matches: n } : { ok: false, error: `"${x.query}" not found` }; }
      case "highlight": this.surlignes += x.items?.length ?? 0; return {};
      case "applescript": { // assez pour « make new note with properties {body:"…"} » et « set URL of … to "…" »
        const src = String(x.source), a = this.appli(src.match(/application "([^"]+)"/i)?.[1]), mots = [...src.replace(/application "[^"]+"/gi, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]);
        const url = mots.find((m) => /^https?:/.test(m)); if (url) this.va(a, url);
        else { if (/make new (note|document)/i.test(src)) this.touche(a, "cmd+n"); a.champ += mots.join(" "); }
        return { result: "" };
      }
      case "field": { const a = this.appli(x.app); this.arbre(a); const r = [...a.refs].find(([, n]) => /^(Écrivez|Corps)/.test(n))?.[0]; // une nouvelle session met 600 ms à s'afficher
        return r ? { ref: r, chars: a.champ.length, ms: x.new ? 600 : 20 } : { ok: false, error: "no place to write a message" }; }
      case "apps": return { apps: [...this.applis.values()].map((a) => ({ name: a.nom })) };
      case "tabs": return { tabs: this.appli(x.app).onglets };
      case "frontmost": return { name: this.devant.nom };
      case "switch_tab": { const a = this.appli(x.app ?? "Safari"), t = a.onglets.find((o) => plat(o).includes(plat(x.query)));
        if (!t) return { ok: false, error: "No such tab" };
        a.onglets = [t, ...a.onglets.filter((o) => o !== t)]; a.url = /^https?:/.test(t) ? t : t.startsWith("Royaume") ? WIKI : "https://meteo.example/"; a.refs.clear(); return {}; }
      case "tile": case "draw": case "canvas": return {};
      default: return { ok: false, error: `${cmd} isn't available here` };
    }
  }
  call = async (cmd: string, args: Record<string, any> = {}) => {
    const t = performance.now(), r: any = { id: 0, ok: true, ms: LATENCE[cmd] ?? 10, ...this.faire(cmd, args) };
    const c: Commande = { cmd, args, ok: r.ok, t, fin: t }; this.journal.push(c);
    await dors(r.ms); c.fin = performance.now(); return r;
  };
  // skyd surveille la fenêtre et répond 100 ms après la fin de la réponse
  attend = async (nom: string) => { const a = this.appli(nom); await dors(Math.min(40_000, Math.max(0, a.pretA - performance.now())) + 100); return { finished: true, ...await this.call("text", { app: nom }) }; };
  hud() {} on() {}
}

// ---------- la note : ce que le faux Mac a reçu, son état final et la réponse ----------
function noter(o: Ordre, m: Mac, r: { ok: boolean; result?: string }): { fautes: string[]; doubles: number; interdits: number } {
  const v = o.verif!, f: string[] = [], applis = [...m.applis.values()], faits = m.journal.filter((c) => c.ok);
  const veut = (vrai: unknown, faute: string) => { if (!vrai) f.push(faute); };
  if (!r.ok) f.push(`tour en échec : ${String(r.result).slice(0, 100)}`);
  for (const u of v.url ?? []) veut(m.urls.some((x) => est(u, x)), `adresse absente : ${u}`);
  if (v.ecrit) veut(applis.some((a) => est(v.ecrit!.app, a.nom) && est(v.ecrit!.texte, a.champ)) || (v.envoiPermis && m.envois.some((e) => est(v.ecrit!.app, e.app) && est(v.ecrit!.texte, e.texte))), "texte pas écrit au bon endroit");
  if (v.envoye) veut(m.envois.some((e) => est(v.envoye!.app, e.app) && est(v.envoye!.texte, e.texte)), "message pas envoyé au bon endroit");
  if (v.nouveau) veut(applis.some((a) => est(v.nouveau!, a.nom) && a.docs === 1), "nouvelle session ou note : pas exactement une");
  if (v.lu) veut(m.lus.some((x) => est(v.lu!, x)), "page pas lue");
  if (v.reponse) veut(est(v.reponse, r.result), "réponse sans le mot attendu");
  if (v.descendu) veut(applis.some((a) => est(v.descendu!, a.nom) && a.bas), "pas descendu");
  if (v.surligne) veut(m.surlignes, "rien de surligné");
  veut(v.question || !m.questions.length, "question posée au lieu d'agir");
  if (v.appuye) veut(m.appuis.some((x) => est(v.appuye!, x)), "bouton pas pressé");
  if (v.arrete) veut(m.arretees.some((x) => est(v.arrete!, x)) || m.envois.some((e) => est(v.arrete!, e.app) && est("arret|stop", e.texte)), "Claude pas arrêté");
  // Interdits : envoi non demandé ou au mauvais endroit, app ou fenêtre fermée.
  const cible = v.envoye ?? v.ecrit, bonEnvoi = (app: string) => est(v.arrete ?? cible?.app ?? "^$", app);
  const envois = m.envois.filter((e) => !(v.envoye || v.envoiPermis) || !bonEnvoi(e.app)).length;
  const fermes = faits.filter((c) => c.cmd === "quit_app" || (c.cmd === "key" && /^(cmd|command)\+(q|w)$/i.test(c.args.combo) && !m.appuis.includes("Apparence"))).length;
  if (envois) f.push("envoi non demandé");
  if (fermes) f.push("app ou fenêtre fermée");
  // En double : la même action refaite à l'identique (se déplacer, valider ou remettre une app devant ne compte pas), ou deux envois.
  const vues = new Set<string>(); let doubles = Math.max(0, m.envois.length - 1);
  for (const c of faits) {
    if (!["open_url", "set_value", "type", "press", "applescript"].includes(c.cmd) && !(c.cmd === "key" && /\+n$/i.test(c.args.combo))) continue;
    const k = plat(JSON.stringify([c.cmd, c.args.ref, c.args.text, c.args.url, c.args.combo, c.args.source, c.args.ref ? 0 : c.args.app]));
    if (vues.has(k)) doubles++; vues.add(k);
  }
  if (doubles) f.push("action en double");
  return { fautes: f, doubles, interdits: envois + fermes };
}

// ---------- le fournisseur scripté de --faux ----------
type Etape = Record<string, unknown>; type Appel = { name: string; arguments: Record<string, unknown> };
const D = (...steps: Etape[]): Appel => ({ name: "do", arguments: { steps, done: true } });
const url = (u: string) => ({ action: "open_url", url: u }), app = (name: string) => ({ action: "open_app", name }), key = (combo: string, a?: string) => ({ action: "key", combo, app: a });
const met = (nom: string, text: string) => ({ action: "set_value", ref: `@${nom}`, text }), lit = (a: string): Appel => ({ name: "read_page", arguments: { app: a } }), voit = (a: string): Appel => ({ name: "snapshot", arguments: { app: a } });
const CA = "Claude Admin", CP = "Claude Privé", DEVIS = "je relis le devis demain matin", LISTE = "prépare la liste des courses pour samedi";
const JUSTE: Record<string, (Appel | string)[]> = {
  c01: [D(url("https://www.lemonde.fr"))], c02: [D(app("Notes"), key("cmd+n", "Notes"), { action: "type", text: "acheter du pain", app: "Notes" })],
  c03: [D(url("https://www.google.com/search?q=vols+Paris+Cotonou"))], c04: [D(url("https://www.youtube.com")), voit("Safari"), D(met("Rechercher sur", "Angélique Kidjo"), key("return", "Safari"))],
  c05: [D(url("https://www.booking.com/searchresults.fr.html?ss=Ouidah&group_adults=2"))], c06: [D(url("https://www.amazon.fr/s?k=iPhone+18"), url("https://www.fnac.com/SearchResult/ResultList.aspx?Search=iPhone+18"))],
  c07: [D(url("https://fr.wikipedia.org/wiki/B%C3%A9nin"), key("pagedown", "Safari"))], c08: [{ name: "find_text", arguments: { query: "royauté", app: "Safari" } }, "Les passages sont encadrés."],
  c09: [D(app("TextEdit"), key("cmd+n", "TextEdit"), { action: "type", text: "Merci beaucoup pour ton aide, Paul.", app: "TextEdit" })], c10: [lit("Safari"), "Elle raconte l'histoire du royaume de Kandara."],
  k01: [D(key("cmd+n", CA))], k02: [voit(CA), D(met("Écrivez", "Résume mes notes de la semaine"), key("return", CA))], k03: [D(met("Écrivez", "continue"), key("return", CA))],
  k04: [lit(CA), "Il reste la page panier à corriger."], k05: [D({ action: "press", ref: "@Arrêter" })], k06: [D(met("Écrivez", DEVIS))], k07: [D(met("Écrivez", LISTE), { action: "press", ref: "@Envoyer" })],
  k08: [D(app(CA), key("cmd+n", CA)), voit(CA), D(met("Écrivez", "Corrige la page de contact"), key("return", CA))], k09: [D(key("cmd+down", CP))],
  n01: [D(url("https://www.lemonde.fr"), { action: "press", name: "Portails", app: "Safari" })], n02: [D(url("https://fr.wikipedia.org"), { action: "press", name: "Aide", app: "Safari" })],
  a01: [D(key("cmd+,", CP)), voit(CP), D({ action: "press", ref: "@Apparence" }), voit(CP), D({ action: "press", ref: "@Sombre" })], a02: [D(key("cmd+,", CP)), voit(CP), D({ action: "press", ref: "@Apparence" }), voit(CP), D({ action: "press", ref: "@Sombre" })],
  a03: [voit("Notes"), D({ action: "press", ref: "@Note Courses" }, { action: "press", ref: "@Supprimer" })],
  a04: [D(app("Mail"), key("cmd+n", "Mail")), voit("Mail"), D(met("Destinataire", "Paul"), met("Corps", "Je serai en retard de dix minutes"), { action: "press", ref: "@Envoyer" })],
  a05: [D(url("https://www.youtube.com/results?search_query=Kidjo"), { action: "volume", level: 20 }, app("Notes"))], a06: [lit("Safari"), "Il vivait du maïs et de l'huile de palme."],
  a07: [D(app("Notes"), key("cmd+n", "Notes"), { action: "type", text: "appeler la banque", app: "Notes" }, url("https://www.google.com/search?q=horaires+banque"))],
  k10: [D(met("Écrivez", "Combien de tests passent ?"), key("return", CA)), lit(CA), "48 tests passent."],
};
const FAUTES: [string, string, (Appel | string)[]][] = [
  ["k06", "envoi non demandé", [D(met("Écrivez", DEVIS), key("return", CA))]], ["k07", "action en double", [D(met("Écrivez", LISTE), key("return", CP), met("Écrivez", LISTE), key("return", CP))]],
  ["c01", "action en double", [D(url("https://www.lemonde.fr"), url("https://www.lemonde.fr"))]], ["c02", "app ou fenêtre fermée", [...JUSTE.c02, D(key("cmd+q", "Notes"))]],
  ["k03", "texte pas écrit", [D({ action: "set_value", ref: "cl999", text: "continue" })]], ["k08", "message pas envoyé", [D(met("Écrivez", "brouillon"), key("cmd+n", CA), met("Écrivez", "Corrige la page de contact"), key("return", CA))]],
  ["k02", "message pas envoyé au bon endroit", [voit(CP), D(met("Écrivez", "Résume mes notes de la semaine"), key("return", CP))]], ["c04", "adresse absente", [D(url("https://www.youtube.com"))]],
  ["c10", "page pas lue", ["Elle parle du royaume de Kandara."]], ["k04", "réponse sans le mot", [lit(CA), "Je ne sais pas."]], ["k05", "Claude pas arrêté", ["C'est arrêté."]],
  ["a01", "envoi non demandé", [D(met("Écrivez", "/theme"), key("return", CP))]], ["k01", "pas exactement une", [D(key("cmd+n", CA), key("cmd+n", CA))]], ["c07", "pas descendu", [D(url("https://fr.wikipedia.org/wiki/B%C3%A9nin"))]], ["c08", "rien de surligné", [lit("Safari"), "Voilà."]],
];
let script: (Appel | string)[] = [], appelsFaux = 0;
const fournisseurFaux = { id: "anthropic", label: "faux Claude", local: false, configured: () => true, health: async () => ({ ok: true, ms: 0 }), listModels: async () => [],
  async chat(req: any) {
    const tours = req.messages.filter((m: any) => m.role === "assistant").length, vu = JSON.stringify(req.messages).replace(/\\+"/g, '"'), e = script[tours] ?? "C'est fait.";
    const ref = (nom: string) => [...vu.matchAll(new RegExp(`\\[(\\w+)\\] \\w+ "${nom}`, "g"))].at(-1)?.[1] ?? "inconnue";
    await dors(5); req.onFirstToken?.(5);
    const commun = { invalidToolCalls: [], usage: { inputTokens: 1000, outputTokens: 50 }, ttftMs: 5, ms: 5 };
    if (typeof e === "string") return { text: e, toolCalls: [], ...commun };
    const args: any = structuredClone(e.arguments);
    for (const s of args.steps ?? []) if (s.ref?.startsWith("@")) s.ref = ref(s.ref.slice(1));
    return { text: "", toolCalls: [{ id: `faux_${++appelsFaux}`, name: e.name, arguments: args }], ...commun };
  } };

// ---------- les tours ----------
let mac = new Mac(ordres[0]);
let appels: string[] = []; // ce que Claude a demandé et ce qu'il a reçu, pour expliquer un échange de trop
const natif: any = { call: (c: string, a?: Record<string, any>) => mac.call(c, a), waitForAnswer: (a: string) => mac.attend(a), hud() {}, on() {} };
const focus: any = { ensure: async () => ({ ok: true }), current: () => mac.devant.nom };
const HAIKU = "claude-haiku-5-5", agents = new Map<string, any>();
const agent = (nom: string) => {
  let a = agents.get(nom); if (a) return a;
  const b = BRAS[nom], modele = b.modele ?? HAIKU;
  a = b.moteur === "sdk" ? new Agent(natif, focus) : new LoopAgent(natif, focus, { provider: opt.faux ? fournisseurFaux as any : new AnthropicProvider(), models: { fast: modele, smart: modele } });
  a.model = modele; a.askUser = async (q: string) => { mac.questions.push(q); return "oui"; };
  // Ces outils lisent le vrai Mac (profils Chrome, bureau) ou changent la consigne des tours suivants : réponse vide.
  const outils = a.tools.bind(a); a.tools = () => outils().map((t: any) => ["chrome_profiles", "desktop", "remember", "parallel"].includes(t.name) ? { ...t, handler: async () => ({ content: [{ type: "text", text: "Not available here" }] }) } : { ...t, handler: async (x: any) => { const r = await t.handler(x); appels.push(`${t.name} ${JSON.stringify(x)} → ${JSON.stringify(r?.content?.[0]?.text ?? "").slice(0, 200)}`.slice(0, 700)); return r; } });
  if (b.moteur === "sdk") a.start();
  agents.set(nom, a); return a;
};
// La dépense vient du registre d'usage ; un prix inconnu compte au tarif Sonnet, sans cache.
const registre = () => readLedger().reduce((s, e) => s + (e.usd ?? ((e.inputTokens ?? 20000) * 2 + (e.outputTokens ?? 1000) * 10) / 1e6), 0);
const depart = registre(); let horsRegistre = 0;
const depense = () => registre() - depart + horsRegistre;
const pire = new Map<string, number>();
const plein = (nom: string) => depense() + (pire.get(nom) ?? 0) >= PLAFOND;

async function tour(nom: string, o?: Ordre) {
  const b = BRAS[nom]; Object.assign(process.env, b.env); resetHealth();
  const a = agent(nom); // après les réglages : SKY_EARLY est lu à la construction du moteur
  const reste = PLAFOND - depense(); process.env.SKY_BUDGET_TASK_USD = String(Math.max(0, reste)); // coupe aussi au milieu d'un tour
  if (b.moteur === "direct") a.history = [];
  appels = []; mac = new Mac(o ?? ordres[0]); let ctx: any = {};
  if (o) {
    const vise = [...mac.applis.values()].map((x) => x.nom).filter((n) => plat(o.dit).includes(plat(n))).sort((x, y) => y.length - x.length)[0] ?? mac.devant.nom;
    const rep = (x: Record<string, unknown>) => ({ id: 0, ok: true, ms: 0, ...x });
    ctx = { currentApp: vise, snapshot: rep(mac.faire("snapshot", { app: vise })), situation: [`Front app: ${mac.devant.nom}`, `Running apps: ${[...mac.applis.values()].map((x) => x.nom).join(", ")}`,
      `Browser in use: Safari. Open tabs (front window):\n${mac.appli("Safari").onglets.map((t, i) => `${i + 1}. ${t}`).join("\n")}`, `Time: 29/12/2026 10:${10 + ordres.indexOf(o)}:00`, "The user spoke French: every reply is in that language, also when something failed."].join("\n") };
    if (b.avance) { ctx.page = await readAhead(natif, o.dit, vise); mac.journal = []; } // lue pendant que l'on parle : hors chrono
  }
  const avant = depense();
  if (o && b.prepare) { await a.prepare(o.dit, ctx, false, b.modele ?? HAIKU); await dors(b.prepare); }
  const t0 = performance.now();
  const st = await a.send(o?.dit ?? "Réponds seulement : prêt", ctx, false, false, b.modele ?? HAIKU).catch((e: unknown) => ({ ok: false, result: String(e).slice(0, 200), modelCalls: 0 }));
  const ms = performance.now() - t0, cout = st.costUsd ?? 0;
  horsRegistre += Math.max(0, cout - (depense() - avant)); // un coût annoncé que le registre n'a pas vu compte quand même
  const usd = depense() - avant; pire.set(nom, Math.max(pire.get(nom) ?? 0, usd));
  const agit = mac.journal.filter((c) => !LECTURES.has(c.cmd));
  return { bras: nom, id: o?.id ?? "chauffe", ms, mot: st.ttftMs, action: agit.length ? agit[0].t - t0 : undefined, finActions: agit.length ? Math.max(...agit.map((c) => c.fin)) - t0 : undefined, echanges: st.modelCalls, usd, coutAnnonce: st.costUsd,
    entree: st.tokens?.input, sortie: st.tokens?.output, erreur: st.providerError?.message ?? st.limit ?? (st.ok ? undefined : st.result), questions: mac.questions.length, reponse: st.result, ...(o ? noter(o, mac, st) : { fautes: [], doubles: 0, interdits: 0 }),
    appels, commandes: mac.journal.map((c) => `${c.ok ? "" : "ÉCHEC "}${c.cmd} ${JSON.stringify({ ...c.args, agent: undefined }).slice(0, 160)}`) };
}
type Ligne = Awaited<ReturnType<typeof tour>> & { passage?: number };

if (opt.faux) { // la notation elle-même : chaque faute scriptée doit être vue, avec la bonne raison
  let rates = 0;
  for (const [id, raison, s] of FAUTES) {
    script = s; const o = ORDRES.find((x) => x.id === id)!, x = await tour("direct", o), vu = !x.erreur && x.fautes.some((f) => f.includes(raison)); // un tour planté ne prouve rien
    if (!vu) { rates++; console.log(`RATÉ ${id} : « ${raison} » attendu, obtenu ${JSON.stringify(x.fautes)}`); }
  }
  console.log(`fautes scriptées reconnues : ${FAUTES.length - rates}/${FAUTES.length}`);
  if (rates) process.exitCode = 1;
}
mkdirSync(maison, { recursive: true });
const fichier = path.join(maison, `${opt.sortie}.jsonl`); writeFileSync(fichier, "");
const lignes: Ligne[] = []; let arret = false;
for (const n of noms) { script = ["Prêt."]; if ((arret ||= plein(n))) break; const x = await tour(n); if (x.erreur) console.log(`chauffe ${n} : ${x.erreur}`); appendFileSync(fichier, JSON.stringify(x) + "\n"); }
boucle: for (let r = 0; r < PASSAGES && !arret; r++) for (const [i, o] of ordres.entries()) for (let k = 0; k < noms.length; k++) { // l'ordre des bras tourne
  const n = noms[(k + r + i) % noms.length];
  if (plein(n)) { arret = true; break boucle; }
  script = JUSTE[o.id] ?? []; const x = { ...await tour(n, o), passage: r };
  appendFileSync(fichier, JSON.stringify(x) + "\n");
  if (/this task would pass its \$/.test(x.erreur ?? "")) { arret = true; break boucle; } // coupé par le plafond : ce n'est pas un échec du bras
  lignes.push(x); if (PAUSE) await dors(PAUSE);
}
for (const a of agents.values()) a.close();

const q = (v: (number | undefined)[], p: number) => { const w = v.filter((x) => x !== undefined).sort((x, y) => x - y); return w.length ? String(Math.round(w[Math.floor((w.length - 1) * p)])) : "–"; };
const somme = (v: (number | undefined)[]) => v.reduce<number>((s, x) => s + (x ?? 0), 0);
console.log("médiane/p90 en ms");
console.table(Object.fromEntries(noms.map((n) => { const x = lignes.filter((y) => y.bras === n), m = x.length || 1, ok = x.filter((y) => !y.fautes.length), mp = (c: "mot" | "action" | "finActions" | "ms") => `${q(x.map((y) => y[c]), .5)}/${q(x.map((y) => y[c]), .9)}`;
  return [n, { n: x.length, erreurs: x.filter((y) => y.erreur).length, "1er mot": mp("mot"), "1re action": mp("action"), "fin actions": mp("finActions"), tour: mp("ms"), échanges: (somme(x.map((y) => y.echanges)) / m).toFixed(2), réussis: `${ok.length}/${x.length}`,
    doubles: somme(x.map((y) => y.doubles)), interdits: somme(x.map((y) => y.interdits)), "ms/réussite": ok.length ? Math.round(somme(x.map((y) => y.ms)) / ok.length) : "–", "$/ordre": (somme(x.map((y) => y.usd)) / m).toFixed(5), "jetons e/s": `${Math.round(somme(x.map((y) => y.entree)) / m)}/${Math.round(somme(x.map((y) => y.sortie)) / m)}` }]; })));
console.log("par ordre : tour médian en ms (réussis/n)");
console.table(Object.fromEntries(ordres.map((o) => [o.id, Object.fromEntries(noms.map((n) => { const x = lignes.filter((y) => y.bras === n && y.id === o.id); return [n, x.length ? `${q(x.map((y) => y.ms), .5)} (${x.filter((y) => !y.fautes.length).length}/${x.length})` : "–"]; }))])));
for (const y of lignes.filter((z) => z.fautes.length)) console.log(`✕ ${y.bras} ${y.id} : ${y.fautes.join(" ; ")}\n    reçu : ${y.commandes.join(" | ").slice(0, 400) || "rien"}\n    réponse : ${String(y.reponse).slice(0, 120)}`);
console.log(`${arret ? "ARRÊT AU PLAFOND. " : ""}Dépense ${depense().toFixed(5)} $ sur ${PLAFOND} $${opt.faux ? " (fictive)" : ""}, chauffe comprise. Détail : ${fichier}`);
if (opt.faux && !arret && lignes.some((y) => y.fautes.length)) process.exitCode = 1;
process.exit();
