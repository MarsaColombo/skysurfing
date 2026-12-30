// Ordres français, anglais et mêlés faits sans IA, et phrases pièges qui ne doivent rien lancer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fastPlan } from "../src/commands/fastpath.ts";
import { knownApp } from "../src/commands/french.ts";
import { executePlan, handOff, lastAnswer } from "../src/commands/fastrun.ts";

// "open_app safari | key cmd+n@notes": les étapes en une ligne.
const court = (s: string) => fastPlan(s)?.steps.map((x) => {
  const a = x.args ?? {};
  const v = a.name ?? a.url ?? a.combo ?? a.text ?? (a.apps as string[] | undefined)?.join("+") ?? a.ms ?? (x.cmd === "applescript" ? "media" : a.answer ? "answer" : JSON.stringify(a));
  return `${x.cmd} ${v}${a.app ? `@${a.app}` : ""}`;
}).join(" | ") ?? null;
const table = (t: Record<string, string>) => { for (const [dit, fait] of Object.entries(t)) assert.equal(court(dit), fait, dit); };

test("app Claude : bonne copie, nouvelle session, écrire, envoyer, descendre, lire", () => {
  table({
    "Ouvre Claude Admin": "open_app Claude Admin",
    "Est-ce que tu peux m'ouvrir Claude Privé s'il te plaît ?": "open_app Claude Privé",
    "Je veux que tu ouvres Claude Perso": "open_app Claude Perso",
    "Retourne dans Claude Privé": "open_app Claude Privé",
    "Ouvre une nouvelle session dans Claude Admin": "open_app Claude Admin | key cmd+n@Claude Admin",
    "Dans Claude Admin, ouvre une nouvelle session": "open_app Claude Admin | key cmd+n@Claude Admin",
    "dans Claude Admin ouvre une nouvelle session": "open_app Claude Admin | key cmd+n@Claude Admin",
    "Open a new session in Claude Perso": "open_app Claude Perso | key cmd+n@Claude Perso",
    "Nouvelle session": "key cmd+n@Claude",
    "Écris bonjour tout le monde dans Claude Admin": "open_app Claude Admin | type bonjour tout le monde@Claude Admin",
    "Écrit bonne nuit dans le champ de message de Claude Admin": "open_app Claude Admin | type bonne nuit@Claude Admin",
    "Écris bonjour tout le monde dans Claude Admin et envoie": "open_app Claude Admin | type bonjour tout le monde@Claude Admin | key return@Claude Admin",
    "Dans Claude Privé, écris continue comme ça et tu lances": "open_app Claude Privé | type continue comme ça@Claude Privé | key return@Claude Privé",
    "Dans Claude Admin, écris merci beaucoup mais ne l'envoie pas": "open_app Claude Admin | type merci beaucoup@Claude Admin",
    "Ouvre une nouvelle session dans Claude Admin et écris bonjour à tous et envoie": "open_app Claude Admin | key cmd+n@Claude Admin | wait 1500 | type bonjour à tous@Claude Admin | key return@Claude Admin",
    "Écris continue et envoie": "type continue@Claude | key return@Claude",
    "Write keep going in Claude Admin and send it": "open_app Claude Admin | type keep going@Claude Admin | key return@Claude Admin",
    "Écris slash clear et envoie": "type /clear@Claude | key return@Claude",
    "Écris slash remote control dans Claude Admin": "open_app Claude Admin | type /remote-control@Claude Admin",
    "Envoie": "key return@Claude",
    "Vas-y envoie": "key return@Claude",
    "Dans Claude, descends tout en bas de la conversation": "open_app Claude | key cmd+down@Claude",
    "Lis-moi sa réponse": "text answer@Claude",
    "Lis-moi la dernière réponse de Claude Admin": "text answer@Claude Admin",
    "Écris continue et envoie, puis lis-moi sa réponse": "type continue@Claude | key return@Claude | text answer@Claude",
  });
  assert.equal(fastPlan("Écris Ça va, Paul ? dans Claude Admin.")?.steps[1].args?.text, "Ça va, Paul ?", "le texte garde sa ponctuation");
  for (const s of ["Nouvelle session", "Envoie", "Écris continue et envoie", "Lis-moi sa réponse"]) assert.equal(fastPlan(s)?.only, "claude", s);
});

test("ordres enchaînés, en français, en anglais et mêlés", () => {
  table({
    "Ouvre Notes et crée une nouvelle note": "open_app notes | key cmd+n@notes",
    "Ouvre TextEdit et crée un nouveau document": "open_app textedit | key cmd+n@textedit",
    "Ouvre Calendrier puis reviens sur Safari": "open_app calendar | open_app safari",
    "Mets Safari à gauche et Notes à droite": "open_app safari | open_app notes | tile safari+notes",
    "Mets Safari à droite et Notes à gauche": "open_app notes | open_app safari | tile notes+safari",
    "Put Safari on the left and Notes on the right": "open_app safari | open_app notes | tile safari+notes",
    "Open Safari puis va sur GitHub": "open_app safari | open_url https://github.com@safari",
    "Ouvre Safari and go to GitHub": "open_app safari | open_url https://github.com@safari",
    "Ouvre Safari. Va sur YouTube.": "open_app safari | open_url https://www.youtube.com@safari",
    "Ouvre Safari et cherche la météo à Cotonou": "open_app safari | open_url https://www.google.com/search?q=la%20m%C3%A9t%C3%A9o%20%C3%A0%20cotonou@safari",
    "Va sur YouTube et cherche Angélique Kidjo": "open_url https://www.youtube.com/results?search_query=ang%C3%A9lique%20kidjo",
    "Cherche la météo et ouvre Notes": "open_url https://www.google.com/search?q=la%20m%C3%A9t%C3%A9o | open_app notes",
    "Ouvre un nouvel onglet et va sur GitHub": "open_url https://github.com",
    "Open la calculatrice": "open_app calculator",
    "Ouvre Safari et Notes": "open_app safari | open_app notes",
    "Monte le son et descends": "volume {\"change\":10} | key pagedown",
    "Passe en plein écran": "key ctrl+cmd+f",
    "Mets la musique en pause": "applescript media",
    "Pause the music": "applescript media",
    "Ouvre Mail": "open_app mail",
    "Ouvre Safari, non, Notes": "open_app notes",
    "Ouvre Safari euh non plutôt Calendrier": "open_app calendar",
  });
});

// Rien de tout cela ne doit agir : à moitié compris, négation, reprise, condition, conversation à côté, rédaction.
export const PIEGES = [
  // négations et envoi
  "Écris bonjour dans Claude Admin et envoie dans cinq minutes", "N'envoie pas", "Ne l'envoie pas encore", "Envoie pas", "Surtout n'envoie rien",
  "N'ouvre pas Safari", "Ne ferme pas l'onglet", "Ferme pas l'onglet", "Ouvre pas Safari", "Don't open Safari", "Don't send it", "Ne descends pas",
  "Écris bonjour et envoie-le à Paul", "Envoie un message à Paul", "Envoie-lui un mail", "Écris bonjour mais attends avant d'envoyer",
  "Écris bonjour et ne lance rien", "Écris bonjour dans Notes et envoie", "Écris bonjour et envoie si c'est bon", "Send bonjour to Paul",
  // rédaction : c'est à Claude
  "Demande-lui un conseil sur le sommeil", "Demande à Claude de résumer mes notes", "Dis-lui que je serai en retard", "Écris un mail à Paul pour décaler la réunion",
  "Écris une phrase pour remercier Paul dans Claude Admin et envoie", "Écris-moi un poème", "Écris quelque chose de gentil et envoie", "Écris-lui que la réunion est annulée",
  "Écris bonjour en anglais dans Claude Admin", "Write a poem in Claude Admin and send it", "Écris bonjour à Paul", "Dans Claude Admin, demande-lui de vérifier le stockage",
  "Ouvre une nouvelle session dans Claude Admin et demande-lui trois idées", "Écris dans la conversation prototypage bonjour",
  // reprises
  "Ouvre Safari, non, laisse", "Ouvre Safari non attends", "Écris bonjour non plutôt bonsoir et envoie", "Écris bonjour euh non pardon bonsoir", "Ouvre Safari, enfin non, l'autre",
  // conditions et délais
  "Ouvre Safari quand Claude a fini", "Ouvre Safari dans dix minutes", "Si Paul appelle, monte le son", "Ferme Safari après le téléchargement", "When he's done open Safari",
  // à moitié compris
  "Ouvre Safari et mets le mode sombre", "Mets le mode sombre dans Slack", "Ouvre Safari et réserve un hôtel", "Ouvre Notes et écris une liste de courses", "Ouvre TextEdit et écris bonjour",
  "Ouvre Safari et clique sur le premier résultat", "Va sur Amazon et cherche un casque", "Ouvre Notes et cherche facture", "Descends et dis-moi ce que tu vois",
  "Cherche des vols et ouvre le moins cher", "Cherche un hôtel à Ouidah sur Booking", "Écris bonjour et ouvre Safari", "Mets Safari à gauche",
  "Mets Safari à gauche et le reste à droite", "Ouvre la conversation prototypage", "Ouvre la session de prototypage dans Claude Admin", "Ouvre Claude Code",
  "Ouvre un nouvel onglet et va sur le site du Monde", "Passe la vidéo en plein écran", "Écris compile et lance", "Lis-moi la réponse de Paul",
  // conversation à côté
  "Ouvre la porte", "Ferme la porte", "Ouvre la fenêtre s'il te plaît", "Ferme la bouche", "Ferme les yeux et dors", "Lance la machine à laver", "Va sur le balcon et ferme la porte",
  "Descends chercher le pain", "Monte dans la voiture", "Monte le chauffage", "Baisse le chauffage et ferme la fenêtre", "Cherche pas", "Cherche pas à comprendre", "Cherche encore",
  "On va sur YouTube ce soir", "J'ai ouvert Safari hier", "Tu ouvres la porte ?", "Il m'a dit ouvre Safari", "Je t'envoie ça demain", "Paul écrit bien et envoie vite", "Mets la table et ouvre le vin",
  "Coupe le son de ta voix et écoute", "Reviens sur ta décision", "Retourne dans ta chambre", "Va sur la gauche", "Passe à gauche et moi à droite", "Lance", "Tu lances la balle",
  "Open the door and close the window", "Écris", "Ouvre", "Non c'est bon", "Lis la réponse à ton frère", "Il écrit bonjour et envoie",
  // Trouvées par le testeur : texte coupé, mauvaise copie, destination ou délai pris pour du texte, consigne tapée telle quelle.
  "Écris je ne veux pas que tu lances", "Écris préviens-moi si tu lances", "Écris pourquoi tu envoies", "Write it breaks when you hit enter",
  "Dans Claude Admin, écris ouvre le plugin dans Claude Perso et envoie", "Écris connecte-toi à Claude Perso et envoie", "Write welcome to Claude",
  "Écris résume ce qu'on a fait dans la session et envoie", "Écris bonjour dans Claude Admin et dans Claude Privé et envoie",
  "Écris bonjour dans Claude Admin enfin dans Claude Perso et envoie", "Écris bonjour dans Claude Admin pas dans Claude Privé", "Écris bonjour dans TextEdit pas dans Notes",
  "Écris bonjour dans la session prototypage et envoie", "Écris bonjour dans une nouvelle session et envoie", "Écris bonjour dans Claude Machin et envoie",
  "Écris bonjour dans Claude Admin merci et envoie", "Écris bonjour dans Slack et envoie", "Écris bonjour sur LinkedIn et envoie", "Écris : bonjour dans Notes et envoie",
  "Écris bonjour à maman et envoie", "Écris bonjour pour Paul et envoie", "Dans Claude Code, écris bonjour et envoie",
  "Écris bonjour quand Claude a fini et envoie", "Écris bonjour dans cinq minutes et envoie", "Écris bonjour plus tard et envoie", "Écris bonjour laisse-moi relire et envoie",
  "Écris-lui de corriger le bug et envoie", "Écris-lui si elle peut venir demain", "Écris ça dans Claude Admin et envoie", "Écris cinq blagues et envoie", "Écris du code Python et envoie",
  "Write unit tests for this file and send it", "Écris bonjour en plus court", "Écris mieux", "Type it again", "Write Paul an email", "Write to Paul that I'm late",
  "Écris je relis et je n'envoie pas", "Écris Paul m'a dit ne l'envoie pas", "Écris bonjour et ne valide pas maintenant", "Écris pas ça et envoie",
  "Écris bonjour stop annule et envoie", "Écris exactement bonjour non plutôt bonsoir et envoie", "Écris le texte est trop long et envoie", "Écris le mot de passe",
  "Dans Claude Admin, écris et envoie", "Écris bonjour virgule comment ça va", "Écris bonjour et corrige les fautes", "Mets ça à la corbeille",
  "Close Safari no", "Close Safari later", "Open Safari not now", "Open Safari no Chrome", "Quit playing games", "Open the window", "Switch to the other Claude", "Press the button",
  "Ouvre le film", "Ferme la photo", "Va sur Free", "Cherche la météo mais pas sur Google", "Cherche rien", "Cherche un vol et réserve le moins cher", "Search for a hotel and book it",
  "Cherche le numéro de Paul", "Cherche Paul dans WhatsApp", "Cherche un restaurant sur Google Maps", "Google Chrome ne marche pas", "Google m'a envoyé un mail", "Search my mail for Paul",
  "Write a haiku", "Write some code", "Type hello in ten minutes", "Écris dans Claude Admin ou Perso bonjour", "Cherche sur Amazon un casque", "Cherche la météo et choisis le premier", "Cherche un vol et classe-les",
  "Donc tu envoies", "Tu envoies ?", "Ouvre la discussion",
  // une tâche Cowork part dès qu'elle est écrite : aucun doute permis
  "Demande à Cowork de préparer un devis mais ne l'envoie pas", "Demande à Cowork de préparer un devis, ne l'envoie surtout pas", "Demande à Cowork de préparer un devis sans l'envoyer",
  "Demande à Cowork de préparer un devis, non attends", "Demande à Cowork de trier mes factures, non, mes photos", "Ask Cowork to sort my invoices but don't send it",
  "Écris bonjour dans Claude Admin et envoie, mais ne l'envoie pas", "Écris bonjour et envoie, non attends", "Écris bonjour et envoie. Non, ne l'envoie pas.", "Mais ne l'envoie pas",
  // reprises où rien de sûr ne reste
  "Ferme cet onglet, non", "Monte le son, non, baisse le son", "Ouvre Safari et puis en fait non laisse tomber", "Cherche la météo euh non le trafic à Paris", "Ouvre Safari, pas Notes",
  // le mode sombre d'autre chose, ou une remarque
  "Mais le son est trop fort", "Mais la porte est ouverte", "Ouvre la note", "Le mode sombre me fatigue", "Ne mets pas le mode sombre", "Mets le mode sombre ce soir", "Pourquoi le mode sombre est moche",
];

test(`${PIEGES.length} phrases pièges : aucun réflexe`, () => {
  assert.ok(PIEGES.length >= 60);
  const lancees = PIEGES.filter((s) => fastPlan(s)).map((s) => `${s} => ${court(s)}`);
  assert.deepEqual(lancees, []);
});

test("un nom de la vie courante n'est pas une app", () => {
  for (const s of ["porte", "bouche", "machine à laver", "plein écran", "vin"]) assert.equal(knownApp(s), false, s);
  for (const s of ["safari", "notes", "calendar", "settings", "claude"]) assert.equal(knownApp(s), true, s);
});

// ---------- exécution, sans rien toucher ----------
const CHAMP = (v = "") => `[cl1] Button "Envoyer"\n[cl2] TextArea "Écrivez à Claude"${v ? ` ="${v}"` : ""}`;
function faux(o: { champ?: string; texte?: string; ecrit?: boolean; natif?: boolean; nouvelle?: boolean; ouvre?: string } = {}) {
  const appels: string[] = []; let valeur = o.champ ?? "";
  const native = { call: async (cmd: string, a: Record<string, unknown> = {}) => {
    if (cmd === "field") return o.natif && !(a.new && o.nouvelle === false) ? { id: 0, ok: true, ms: 0, ref: "f1", focused: true, chars: valeur.length } : { id: 0, ok: false, ms: 0, error: o.natif ? "the new session's field didn't appear" : "unknown cmd field" };
    if (cmd === "wait_for") return o.natif ? { id: 0, ok: true, ms: 0, text: o.texte ?? "", finished: true } : { id: 0, ok: false, ms: 0, error: "unknown cmd wait_for" };
    if (!["snapshot", "front_window", "present"].includes(cmd)) appels.push(`${cmd} ${a.name ?? a.combo ?? a.text ?? a.ref ?? ""}${a.app ? `@${a.app}` : ""}`);
    if (cmd === "set_value" && o.ecrit !== false) valeur = String(a.text);
    return { id: 0, ok: true, ms: 0, tree: CHAMP(valeur), text: o.texte ?? "", title: "t", app: "Claude Admin", name: cmd === "open_app" ? o.ouvre ?? a.name : "Claude Admin" };
  } };
  return { appels, o: { native: native as never, focus: { ensure: async () => ({ ok: true }) }, verify: false } };
}
const lance = (dit: string, f: ReturnType<typeof faux>, app: string) => executePlan(fastPlan(dit)!, { ...f.o, app, userCommand: dit });

test("écrire et envoyer vont dans la copie de Claude à l'écran, par le champ de message", async () => {
  const f = faux(), r = await lance("Écris continue et envoie", f, "Claude Admin");
  assert.equal(r.error, undefined);
  assert.deepEqual(f.appels, ["set_value continue", "key return@Claude Admin"]);
});

test("hors de Claude, rien n'est fait et la demande passe au modèle", async () => {
  for (const dit of ["Écris continue et envoie", "Envoie", "Nouvelle session", "Lis-moi sa réponse"]) {
    const f = faux(), r = await lance(dit, f, "Mail");
    assert.deepEqual(f.appels, [], dit); assert.ok(handOff(r), dit);
  }
});

test("rien n'est envoyé quand le texte n'est pas arrivé dans le champ, ou que le champ est vide", async () => {
  const f = faux({ ecrit: false }), r = await lance("Écris continue et envoie", f, "Claude Admin");
  assert.ok(r.error && handOff(r)); assert.ok(!f.appels.some((x) => x.startsWith("key")));
  const g = faux(), r2 = await lance("Envoie", g, "Claude Admin");
  assert.ok(r2.error); assert.deepEqual(g.appels, []);
  const h = faux({ champ: "bonjour" }); await lance("Envoie", h, "Claude Admin");
  assert.deepEqual(h.appels, ["key return@Claude Admin"]);
});

test("un ordre enchaîné dont une app est inconnue ne commence pas", async () => {
  const f = faux();
  const r = await executePlan({ label: "x", steps: [{ cmd: "open_app", args: { name: "safari" } }, { cmd: "open_app", args: { name: "zzqwxv" } }] }, { ...f.o, app: "Mail", userCommand: "x" });
  assert.deepEqual(f.appels, []); assert.ok(handOff(r));
});

test("la dernière réponse seulement, coupée à la fin d'une phrase", async () => {
  const conv = "Vous avez dit : a\nClaude a répondu : vieux\nVous avez dit : b\nClaude a répondu : Voici la réponse. Elle est courte.\n[field] ";
  assert.equal(lastAnswer(conv), "Voici la réponse. Elle est courte.");
  assert.equal(lastAnswer("Vous avez dit : a\nClaude a répondu : b\nVous avez dit : c"), null, "pas encore de réponse");
  assert.equal(lastAnswer("Nouvelle session"), null);
  const long = lastAnswer(`Vous avez dit : a\nClaude a répondu : ${"Une phrase de taille moyenne. ".repeat(40)}`)!;
  assert.ok(long.length <= 380 && long.endsWith(". La suite est à l'écran."), long);
  const r = await lance("Lis-moi sa réponse", faux({ texte: conv }), "Claude Admin");
  assert.equal(r.say, "Voici la réponse. Elle est courte.");
});

test("« colle » est une demande de coller, même en français", async () => {
  const f = faux(), r = await lance("Colle", f, "Notes");
  assert.equal(r.error, undefined); assert.deepEqual(f.appels, ["key cmd+v"]);
});

test("Entrée n'est jamais pressée dans un champ vide, même après une autre étape", async () => {
  for (const natif of [false, true]) {
    const f = faux({ natif }), r = await lance("Ouvre Claude Admin et envoie", f, "Mail");
    assert.ok(r.error); assert.deepEqual(f.appels, ["open_app Claude Admin"]);
  }
});

test("nouvelle session : rien n'est écrit si l'ancienne conversation est toujours là", async () => {
  const dit = "Ouvre une nouvelle session dans Claude Admin et écris bonjour et envoie";
  for (const f of [faux({ texte: "Vous avez dit : vieux\nClaude a répondu : vieux" }), faux({ natif: true, nouvelle: false })]) {
    const r = await lance(dit, f, "Mail");
    assert.ok(r.error); assert.ok(!f.appels.some((x) => /set_value|return|^type/.test(x)), f.appels.join());
  }
  const g = faux({ natif: true }); assert.equal((await lance(dit, g, "Mail")).error, undefined);
  assert.deepEqual(g.appels, ["open_app Claude Admin", "key cmd+n@Claude Admin", "set_value bonjour", "key return@Claude Admin"]);
});

test("après un envoi, un échec ne repasse pas la phrase au modèle, et une vieille réponse n'est pas lue", async () => {
  const vieux = "Vous avez dit : ancien\nClaude a répondu : vieille réponse";
  const plan = { label: "x", steps: [{ cmd: "type", args: { text: "bonjour", app: "Claude Admin" } }, { cmd: "key", args: { combo: "return", app: "Claude Admin" } }, { cmd: "text", args: { app: "Claude Admin", answer: true } }] };
  const f = faux({ natif: true, texte: vieux });
  const bloque = { ...f.o, native: { call: async (c: string, a: Record<string, unknown>) => c === "wait_for" ? { id: 0, ok: false, ms: 0, error: "app not running" } : (f.o.native as never as { call: (c: string, a: unknown) => Promise<unknown> }).call(c, a) } as never };
  const r = await executePlan(plan, { ...bloque, app: "Claude Admin", userCommand: "écris bonjour et envoie" });
  assert.ok(r.error); assert.equal(r.say, undefined); assert.equal(handOff(r), false);
  let arret = false; setTimeout(() => { arret = true; }, 700);
  const r2 = await executePlan(plan, { ...f.o, app: "Claude Admin", userCommand: "écris bonjour et envoie", stopped: () => arret });
  assert.equal(r2.say, undefined); assert.equal(handOff(r2), false);
});

test("« écris » sans envoyer garde le brouillon ; la copie de Claude ouverte est gardée jusqu'au bout", async () => {
  const f = faux({ champ: "déjà là" }); await lance("Écris bonjour", f, "Claude Admin");
  assert.deepEqual(f.appels, ["type bonjour@Claude Admin"]);
  const g = faux({ ouvre: "Claude Privé" }); await lance("Ouvre Claude et écris bonjour et envoie", g, "Safari");
  assert.deepEqual(g.appels, ["open_app Claude", "set_value bonjour", "key return@Claude Privé"]);
  const h = faux(); await lance("Quitte Claude", h, "Claude Admin"); assert.deepEqual(h.appels, ["quit_app Claude Admin"]);
});

test("texte dicté : la fin de la phrase est gardée, YouTube cherche sur YouTube, les copies se quittent par leur nom", () => {
  const dit: Record<string, string> = {
    "Écris je pars maintenant": "type je pars maintenant", "Type yes please": "type yes please", "Dans Claude Admin, écris bonjour à tous": "open_app Claude Admin | type bonjour à tous@Claude Admin",
    "Écris je suis en route et tu l'envoies pas": "type je suis en route@Claude", "Écris bonjour dans Claude Perso et tu l'envoies pas": "open_app Claude Perso | type bonjour@Claude Perso",
    "Go to youtube and search for cats": "open_url https://www.youtube.com/results?search_query=cats", "Cherche sur internet la météo": "open_url https://www.google.com/search?q=la%20m%C3%A9t%C3%A9o",
    "Quitte Claude Perso": "quit_app Claude Perso", "Monte un peu le son": 'volume {"change":10}', "Type hello but don't send": "type hello@Claude",
  };
  for (const [s, plan] of Object.entries(dit)) assert.equal(court(s), plan, s);
});

test("mode sombre et mode clair, en français, en anglais et mêlés", () => {
  const sombre = 'appearance {"dark":true}', clair = 'appearance {"dark":false}';
  table({
    "Mets le mode sombre": sombre, "Passe en mode sombre": sombre, "Active le mode sombre": sombre, "Mets le dark mode": sombre, "Turn on dark mode": sombre, "Dark mode": sombre,
    "Mets le mode clair": clair, "Désactive le mode sombre": clair, "Turn off dark mode": clair, "Switch to light mode": clair,
    "Open Settings et mets le mode sombre": `open_app settings | ${sombre}`, "Ouvre les réglages et mets dark mode": `open_app system settings | ${sombre}`,
  });
});

test("un skyd sans la commande du mode sombre : la phrase passe à Claude", async () => {
  const native = { call: async () => ({ id: 0, ok: false, ms: 0, error: "unknown cmd appearance" }) };
  const r = await executePlan(fastPlan("Mets le mode sombre")!, { native: native as never, focus: { ensure: async () => ({ ok: true }) }, verify: false, app: "Safari", userCommand: "Mets le mode sombre" });
  assert.ok(r.error && handOff(r));
});

test("reprises, hésitations, politesse et langues mêlées", () => {
  table({
    "Ouvre Safari… non, Notes": "open_app notes", "Ouvre Safari non attends, Notes": "open_app notes", "Ouvre Safari, non je veux dire Notes": "open_app notes",
    "Open Safari, no, Notes": "open_app notes", "Open Safari, I mean Notes": "open_app notes", "Va sur YouTube, non, GitHub": "open_url https://github.com",
    "Esquille sur Fing, descend.": "key pagedown", "Ski surfing, mais le son plus fort.": 'volume {"change":10}', "SkySurfing, ouvre-note.": "open_app notes", "Ouvre Safari, nom, note.": "open_app notes", "Mais le mode clair.": 'appearance {"dark":false}', "Mais Safari à gauche et Note à droite.": "open_app safari | open_app notes | tile safari+notes", "Ski sur Fing, ouvre note et crée une nouvelle note.": "open_app notes | key cmd+n@notes", // as the ear writes them
    "Ouvre euh Safari": "open_app safari", "Ouvre Safari euh et cherche euh la météo": "open_app safari | open_url https://www.google.com/search?q=la%20m%C3%A9t%C3%A9o@safari",
    "Ouvre Safari, merci": "open_app safari", "SkySurfing, ouvre Safari s'il te plaît merci": "open_app safari",
    "Switch sur Safari": "open_app safari", "Go sur YouTube": "open_url https://www.youtube.com", "Scroll un peu": "key pagedown", "Mute le son": 'volume {"mute":true}',
    "Ouvre Claude Admin, écris bonjour, mais ne l'envoie pas": "open_app Claude Admin | type bonjour@Claude Admin",
    "Écris bonjour dans Claude Admin mais ne l'envoie surtout pas": "open_app Claude Admin | type bonjour@Claude Admin",
    "Write hello in Claude Admin mais ne l'envoie pas": "open_app Claude Admin | type hello@Claude Admin",
  });
});
