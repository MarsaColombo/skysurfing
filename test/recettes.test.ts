import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fastPlan } from "../src/commands/fastpath.ts";
import { executePlan } from "../src/commands/fastrun.ts";
import { forget, recipeAsk, recipePlan, recipes, save } from "../src/commands/recettes.ts";

const neuf = () => path.join(mkdtempSync(path.join(tmpdir(), "recettes-")), "recettes.json");
const suite = (s: string) => fastPlan(s)!.steps;

test("enregistrer, rejouer, oublier", () => {
  const f = neuf();
  assert.deepEqual(recipeAsk("Enregistre ça comme mode travail"), { save: "mode travail" });
  assert.deepEqual(recipeAsk("Sky, retiens ça sous le nom de matin."), { save: "matin" });
  assert.deepEqual(recipeAsk("Oublie la recette mode travail"), { forget: "mode travail" });
  for (const s of ["enregistre", "enregistre ça comme facture.pdf", "enregistre le document", "n'enregistre pas ça comme travail", "enregistre ça", "retiens ça"]) assert.equal(recipeAsk(s), null, s);
  assert.equal(save("mode travail", suite("Ouvre Safari et va sur GitHub"), f), null);
  assert.deepEqual(recipePlan("Lance la recette mode travail", f)?.steps, suite("Ouvre Safari et va sur GitHub"));
  assert.deepEqual(recipePlan("Lance le mode travail", f)?.steps.length, 2);
  for (const s of ["mode travail", "Lance pas le mode travail", "Lance le mode travail et ferme Notes", "lance la recette inconnue"]) assert.equal(recipePlan(s, f), null, s);
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(forget("Mode Travail", f), true); assert.equal(recipePlan("Lance le mode travail", f), null);
});

test("aucune donnée sensible : texte dicté, recherche, adresse à jeton et repères d'écran sont refusés", () => {
  const f = neuf();
  for (const steps of [suite("Écris coucou secret dans Claude Admin"), suite("Cherche un symptôme gênant"), [{ cmd: "open_url", args: { url: "https://a.fr/?token=x" } }],
    [{ cmd: "open_url", args: { url: "https://moi:mdp@a.fr" } }], [{ cmd: "open_url", args: { url: "file:///etc/passwd" } }], [{ cmd: "press", args: { ref: "a1" } }], [{ cmd: "key", args: { combo: "return", app: "Claude" } }], [{ cmd: "open_url", args: { url: "https://a.fr/reset/eyJhbGciOiJIUzI1NiIsInR5cCI" } }],
    [{ cmd: "applescript", args: { source: "do shell script \"ls\"" } }], []]) assert.match(String(save("essai", steps, f)), /\S/, JSON.stringify(steps));
  assert.deepEqual(recipes(f), {});
  assert.match(String(save("safari", suite("Descends"), f)), /ordre/, "un nom déjà pris par un ordre");
});

test("un fichier abîmé ou trafiqué ne lance rien, et les contrôles ordinaires s'appliquent au rejeu", async () => {
  const f = neuf();
  writeFileSync(f, "{ pas du json"); assert.deepEqual(recipes(f), {});
  assert.match(String(save("essai", suite("Descends"), f)), /abîmé/); assert.equal(readFileSync(f, "utf8"), "{ pas du json");
  writeFileSync(f, JSON.stringify({ piège: [{ cmd: "applescript", args: { source: "do shell script \"rm\"" } }], bon: [{ cmd: "key", args: { combo: "cmd+v" } }] }));
  assert.deepEqual(Object.keys(recipes(f)), ["bon"]);
  const appels: string[] = [];
  const r = await executePlan(recipePlan("lance la recette bon", f)!, { native: { call: async (c: string) => { appels.push(c); return { id: 0, ok: true, ms: 0 }; } } as never, focus: { ensure: async () => ({ ok: true }) }, verify: false, userCommand: "lance la recette bon" });
  assert.equal(r.outcome, "blocked"); assert.deepEqual(appels, []);
  assert.ok(readFileSync(f, "utf8").includes("bon"));
});
