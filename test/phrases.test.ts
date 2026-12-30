// What people really say, polite, hesitant or misheard: each of these is done at once, without a model. "=" repeats the line above.
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.SKY_LOCALE = "fr-FR";
const { fastPlan } = await import("../src/commands/fastpath.ts");
const { saidSo } = await import("../src/safety/safety.ts");

const SAID: [string, string][] = [
  ["ouvre Safari", "open_app safari"], ["Est-ce que tu peux m'ouvrir Safari s'il te plaît ?", "="], ["ok, est-ce que tu peux m'ouvrir euh Safari ?", "="],
  ["vas-y ouvre Safari", "="], ["bon alors ouvre Safari", "="], ["j'aimerais que tu m'ouvres Safari", "="], ["il faudrait que tu ouvres Safari", "="], ["d'accord, ouvre-moi Safari", "="],
  ["ferme l'onglet", "key cmd+w"], ["ferme cet onglet s'il te plaît", "="], ["onglet d'après", "key ctrl+tab"], ["passe à l'onglet suivant", "="], ["reviens à l'onglet précédent", "key ctrl+shift+tab"],
  ["va à l'onglet 3", "key cmd+3"], ["va au dernier onglet", "key cmd+9"], ["le deuxième onglet", "key cmd+2"],
  ["monte le son", "volume 10"], ["monte un peu le son", "="], ["augmente le volume s'il te plaît", "="], ["encore plus fort", "="], ["remonte le son", "="],
  ["baisse le son", "volume -10"], ["il diminue le son", "="], ["tu peux baisser un peu le volume ?", "="], ["encore moins fort", "="],
  ["coupe le son", "volume true"], ["mute", "="], ["est-ce que tu peux le muter à nouveau ?", "="], ["remets le son", "volume false"], ["euh est-ce que tu peux remettre le volume ?", "="],
  ["mets le son à 30", "volume 30"], ["mets le volume à 50 %", "volume 50"], ["mets le son à fond", "volume 100"],
  ["mets le mode sombre", "appearance true"], ["Mets le mot sombre, s'il te plaît.", "="], ["change le thème", "="], ["désactive le mode sombre", "appearance false"], ["passe en mode clair", "="],
  ["descends", "key pagedown"], ["descends encore", "="], ["descends deux fois", "key pagedown + key pagedown"], ["dézoome un peu", "key cmd+-"],
  ["appuie sur Entrée", "key return"], ["appuie sur échap", "key escape"], ["réduis la fenêtre", "key cmd+m"], ["cache la fenêtre", "key cmd+h"],
  ["ouvre Safari et va sur GitHub", "open_app safari + open_url https://github.com safari"], ["baisse le son et mets le mode sombre", "volume -10 + appearance true"],
  ["ouvre Safari, ouvre Notes et monte le son", "open_app safari + open_app notes + volume 10"], ["ouvre Notes puis ouvre Calendrier puis coupe le son", "open_app notes + open_app calendar + volume true"],
];
test("everyday orders are done without a model", () => {
  let want = "";
  for (const [said, plan] of SAID) {
    if (plan !== "=") want = plan;
    assert.equal(fastPlan(said)?.steps.map((s) => [s.cmd, ...Object.values(s.args ?? {})].join(" ")).join(" + "), want, said);
  }
});

test("what only a model can understand is left to it, never half done", () => {
  for (const s of ["mets le mode sombre sur Claude", "change le thème de Claude", "supprime trois fois", "envoie deux fois le message", "ouvre la porte", "coupe la parole à Paul", "remets la réunion à demain",
    "ouvre Safari et trouve un hôtel pas cher", "monte le dossier du client", "le son de cette vidéo est bizarre", "valide la commande et paie"]) assert.equal(fastPlan(s), null, s);
});

// question → requests that settle it by themselves, and requests that don't
test("asked once, done: no question back, in any app", () => {
  const Q = ["Press Enter (may send or submit) in Safari?", "Submit or confirm in Système?", "Close tab or window in Finder?", "Activate unlabeled button in Claude?"];
  for (const s of ["change le thème de Claude", "mets la page en anglais", "range mes fenêtres", "crée un dossier Factures sur le bureau", "ajoute un rendez-vous demain à 9 heures", "connecte-toi au wifi du bureau", "renomme ce fichier"])
    for (const q of Q) assert.equal(saidSo(s, q), true, `${s} / ${q}`);
  for (const s of ["supprime ce fichier", "mets ça à la poubelle", "nettoie mes téléchargements", "tu peux jeter ces photos"]) assert.equal(saidSo(s, "Delete in Finder?"), true, s);
  for (const s of ["envoie-lui un mail", "réponds à Paul", "préviens Marie que j'arrive", "partage ce document avec Luc"]) assert.equal(saidSo(s, "Send or publish in Mail?"), true, s);
});
test("never on its own: deleting or sending nobody asked for, or what the request forbids", () => {
  for (const [s, q] of [["ouvre mes mails", "Delete in Mail?"], ["résume cette page", "Send or publish in Mail?"], ["écris un mail à Paul sans l'envoyer", "Send or publish in Mail?"], ["prépare un brouillon pour Marie", "Send or publish in Mail?"],
    ["ne supprime rien", "Delete in Finder?"], ["trie le dossier mais demande-moi avant de supprimer", "Delete in Finder?"], ["ouvre Notes", "Quit in Safari?"], ["écris bonjour dans Claude", "Press Enter (may send or submit) in Claude?"]]) assert.equal(saidSo(s, q), false, `${s} / ${q}`);
});
