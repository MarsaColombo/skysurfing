import { test } from "node:test";
import assert from "node:assert/strict";
import { anticipate, endpointMs, restOf, sameRequest } from "../src/voice/hearing.ts";
import { fastPlan } from "../src/commands/fastpath.ts";
process.env.SKY_LOCALE = "fr-FR";

const steps = (text: string, stableMs = 0, o = {}) => anticipate({ text, stableMs, ...o }).act?.map((s) => `${s.cmd} ${s.args?.name ?? s.args?.url ?? s.args?.combo}`).join(" | ");

test("agit avant la fin : app, onglet, défilement, page, dès que la suite commence ou que les mots sont stables", () => {
  assert.equal(steps("Sky ouvre Safari et ch"), "open_app safari");
  assert.equal(steps("ouvre Safari"), undefined);
  assert.equal(steps("ouvre Safari", 350), "open_app safari");
  assert.equal(steps("onglet suivant et ouvre"), "key ctrl+tab");
  assert.equal(anticipate({ text: "va sur GitHub et descends un", stableMs: 0 }).preferTab, "github");
  assert.equal(steps("va sur GitHub et descends un"), "open_url https://github.com");
  assert.equal(steps("open Safari then go"), "open_app safari");
});

test("attend la phrase entière : envoyer, supprimer, fermer, quitter, écrire, coller, chercher, nom peut-être incomplet", () => {
  for (const t of ["envoie", "ferme cet onglet", "quitte Safari", "colle", "écris bonjour", "cherche la météo", "supprime le fichier sélectionné", "crée une nouvelle note", "ouvre un nouvel onglet", "nouvelle session", "monte", "descends", "en bas", "va sur YouTube", "ouvre Safari et puis non", "ouvre Safari et en fait non", "va sur YouTube et fais une recherche"])
    assert.equal(steps(t, 5000), undefined, t);
  for (const t of ["ouvre Safari et stop", "ouvre Safari et annule", "ouvre Safari et attends", "ouvre Safari et oublie", "va sur GitHub et ne", "demande à Cowork de ranger mes photos", "mets le mode sombre"]) assert.equal(steps(t), undefined, t);
  assert.equal(steps("ouvre Safari euh", 350), "open_app safari", "« euh » n'est pas dans le nom");
  assert.equal(steps("ouvre Claude", 5000), undefined, "Claude Admin peut suivre");
  assert.equal(steps("va sur Google", 5000), undefined, "Google Maps peut suivre");
  assert.equal(steps("va sur YouTube et cherche Fally"), undefined, "la recherche ouvre sa propre page");
  assert.equal(steps("écris ouvre Safari et ferme la porte"), undefined, "un texte dicté n'est pas un ordre");
  assert.equal(steps("n'ouvre pas Safari et ferme"), undefined);
});

test("ce qui est déjà fait n'est pas refait ; une reprise repart de la phrase corrigée", () => {
  const a = anticipate({ text: "ouvre Safari et va sur", stableMs: 0 });
  assert.equal(anticipate({ text: "ouvre Safari et va sur GitHub", stableMs: 0, acted: a.act }).act, undefined);
  assert.deepEqual(restOf(fastPlan("ouvre Safari et va sur GitHub")!, a.act!).steps.map((s) => s.cmd), ["open_url"]);
  assert.equal(restOf(fastPlan("descends")!, fastPlan("descends")!.steps).steps.length, 0);
  const page = fastPlan("descends")!.steps;
  assert.deepEqual(restOf(fastPlan("descends et monte le son")!, [...page, ...fastPlan("monte")!.steps]).steps.map((s) => s.cmd), ["volume"], "jamais refait");
  assert.equal(restOf(fastPlan("va sur GitHub")!, fastPlan("va sur GitHub")!.steps).preferTab, undefined);
  assert.equal(steps("ouvre Safari non", 1000), undefined);
  assert.equal(steps("ouvre Safari non Notes", 350, { acted: fastPlan("ouvre Safari")!.steps }), "open_app notes");
  assert.deepEqual(restOf(fastPlan("ouvre Safari, non, Notes")!, fastPlan("ouvre Safari")!.steps).steps[0].args, { name: "notes" });
});

test("prépare la demande à Claude quand elle est stable, la garde ou la jette", () => {
  const q = "compare le prix de l'iPhone sur Amazon et sur la Fnac";
  assert.equal(anticipate({ text: q, stableMs: 100 }).prepare, undefined);
  assert.equal(anticipate({ text: `Sky, ${q}`, stableMs: 350 }).prepare, q);
  assert.equal(anticipate({ text: q, stableMs: 350, prepared: q }).prepare, undefined, "déjà prête");
  for (const t of ["ouvre Safari et va", "compare le prix de", "euh je", "monte le son", "demande-lui de vérifier le stockage et de"]) assert.equal(anticipate({ text: t, stableMs: 5000 }).prepare, undefined, t);
  assert.equal(anticipate({ text: `${q} et sur`, stableMs: 0, prepared: q }).drop, true, "la phrase continue");
  assert.equal(anticipate({ text: `${q} s'il te plaît`, stableMs: 0, prepared: q }).drop, undefined);
});

test("moins de demandes jetées : on patiente plus après chaque raté, puis on attend la fin ; un texte dicté attend plus", () => {
  const q = "compare le prix de l'iPhone sur Amazon et sur la Fnac";
  assert.equal(anticipate({ text: q, stableMs: 350, dropped: 1 }).prepare, undefined);
  assert.equal(anticipate({ text: q, stableMs: 700, dropped: 1 }).prepare, q);
  assert.equal(anticipate({ text: q, stableMs: 9000, dropped: 2 }).prepare, undefined);
  const d = "ouvre une nouvelle session dans Claude Admin et demande-lui de vérifier le stockage";
  assert.equal(anticipate({ text: d, stableMs: 400 }).prepare, undefined);
  assert.equal(anticipate({ text: d, stableMs: 800 }).prepare, d);
});

test("même demande : ponctuation, majuscules et politesse ne comptent pas, un mot de plus si", () => {
  assert.ok(sameRequest("compare les prix", "Compare les prix, s'il te plaît."));
  assert.ok(!sameRequest("compare les prix", "compare les prix demain"));
  assert.ok(!sameRequest("ouvre le mail", "n'ouvre pas le mail"));
});

test("fin de phrase : courte quand c'est clairement fini et sans conséquence, jamais pour une phrase qui continue", () => {
  assert.equal(endpointMs("monte le son"), 260);
  assert.equal(endpointMs("Sky onglet suivant"), 260);
  assert.equal(endpointMs("descends"), 350, "« descends… pas »");
  assert.equal(endpointMs("ferme cet onglet"), 350, "une conséquence garde la marge");
  assert.equal(endpointMs("envoie"), undefined, "« envoie… pas encore »");
  for (const t of ["écris bonjour", "supprime le fichier", "ouvre Notes", "ouvre une session et demande-lui de vérifier le stockage de mon Mac", "cherche la météo", "ouvre"]) assert.equal(endpointMs(t), undefined, t);
});

test("an accent escaped twice by the model is an accent again, before anything checks or runs it", async () => {
  const { completedSteps, readArgs } = await import("../src/brain/stream.ts");
  assert.equal(readArgs(String.raw`{"app":"Claude Priv\\u00e9"}`).app, "Claude Privé");
  assert.equal(readArgs(String.raw`{"app":"Claude Priv\u00e9"}`).app, "Claude Privé");
  assert.deepEqual(completedSteps(String.raw`{"steps":[{"app":"Claude Priv\\u00e9"}`), [{ app: "Claude Privé" }]);
  assert.equal(readArgs(String.raw`{"text":"C:\\users \\u0022"}`).text, String.raw`C:\users \u0022`, "plain ASCII is left as written");
});
