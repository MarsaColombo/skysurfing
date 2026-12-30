import { test } from "node:test";
import assert from "node:assert/strict";
import { fastPlan } from "../src/commands/fastpath.ts";
const first = (s: string) => { const p = fastPlan(s); return p && p.steps[0]; };

test("everyday French commands need no model", () => {
  assert.deepEqual(first("Ouvre Safari"), { cmd: "open_app", args: { name: "safari" } });
  assert.deepEqual(first("Est-ce que tu peux ouvrir la calculatrice s'il te plaît ?"), { cmd: "open_app", args: { name: "calculator" } });
  assert.deepEqual(first("Va sur YouTube"), { cmd: "open_url", args: { url: "https://www.youtube.com" } });
  assert.deepEqual(first("Descends"), { cmd: "key", args: { combo: "pagedown" } });
  assert.deepEqual(first("Ouvre un nouvel onglet"), { cmd: "key", args: { combo: "cmd+t" } });
  assert.deepEqual(first("Quitte la page"), { cmd: "key", args: { combo: "cmd+w" } });
  assert.deepEqual(fastPlan("Supprime le fichier sélectionné dans le Finder")?.steps[1], { cmd: "key", args: { combo: "cmd+delete", app: "Finder" } });
  assert.equal(fastPlan("Supprime le fichier facture.pdf"), null);
  assert.deepEqual(first("Monte le son"), first("volume up"));
  assert.deepEqual(first("Quitte TextEdit"), { cmd: "quit_app", args: { name: "textedit" } });
  assert.deepEqual(first("Écris Bonjour Paul dans TextEdit"), { cmd: "type", args: { text: "Bonjour Paul", app: "TextEdit" } });
  for (const s of ["Cherche la météo à Cotonou", "Fais une recherche Google sur la météo à Cotonou", "Fais une recherche sur la météo à Cotonou"])
    assert.deepEqual(first(s), { cmd: "open_url", args: { url: `https://www.google.com/search?q=${encodeURIComponent("la météo à cotonou")}` } }, s);
  assert.match(String(first("Cherche Fally Ipupa sur YouTube")?.args?.url), /youtube.*fally%20ipupa$/);
});

test("French with more in it goes to a model", () => {
  // "Ouvre TextEdit et crée un nouveau document" is now a reflex: both halves are understood whole, and cmd+n makes a
  // document in TextEdit. "Écris bonjour et envoie" is one only with Claude in front (Plan.only, checked in fastrun.ts).
  assert.equal(fastPlan("Écris bonjour et envoie")?.only, "claude");
  for (const s of ["Ouvre le premier résultat", "Écris un mail à Paul",
    "Écris bonjour dans le document Sans titre", "Cherche dans mes mails", "Cherche des chaussures et ouvre le premier résultat",
    "Ferme tout", "Écris le texte Bonjour dans TextEdit, sans appuyer sur Entrée"]) assert.equal(fastPlan(s), null, s);
});

test("the live words are kept when the second pass loses part of a long sentence", async () => {
  const { fuller, DANGLING } = await import("../src/voice/hearing.ts");
  assert.equal(fuller("ouvre une nouvelle session", "ouvre une nouvelle session et demande-lui de vérifier"), "ouvre une nouvelle session et demande-lui de vérifier");
  assert.equal(fuller("", "ouvre Notes"), "ouvre Notes");
  assert.equal(fuller("ouvre Safari", "ouvre ça"), "ouvre Safari");
  for (const s of ["ouvre une session d'", "envoie et", "demande-lui de"]) assert.ok(DANGLING.test(s), s);
  assert.ok(!DANGLING.test("monte le son"));
});

test("Claude has answered only when an answer follows the last message", async () => {
  const { claudeAnswered } = await import("../src/brain/agent.ts");
  assert.equal(claudeAnswered("Nouvelle session"), true);
  assert.equal(claudeAnswered("Vous avez dit : a\nClaude a répondu : b"), true);
  assert.equal(claudeAnswered("Vous avez dit : a\nClaude a répondu : b\nVous avez dit : c"), false);
});
