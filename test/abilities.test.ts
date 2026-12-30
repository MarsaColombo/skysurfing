import { forgetChanges, noteChange } from "../src/mac/undo.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
process.env.SKY_HOME ??= mkdtempSync(path.join(tmpdir(), "sky-"));
const { ACTIONS, runMac } = await import("../src/mac/actions.ts");
const { ABILITIES } = await import("../ui/src/desktop/abilities.ts");
const { fastPlan } = await import("../src/commands/fastpath.ts");
const { recipeAsk } = await import("../src/commands/recettes.ts");
const { actionsDoc, actionsDocEn } = await import("../scripts/actions-doc.ts");
const { find, overwrite, phrase, withSpace, WRITE_OVER } = await import("../src/mac/text-edit.ts");
const { forgetPhrase, meant, phrases, savePhrase } = await import("../src/commands/phrases.ts");
const { deleteWorkspace, readWorkspaces, saveWorkspace } = await import("../src/mac/workspaces.ts");

const all = ABILITIES.flatMap((f) => f.items);
const order = (s: string) => { const a = fastPlan(s)?.steps[0].args as { action?: string; with?: Record<string, unknown> } | undefined; return a?.action ? [a.action, a.with ?? {}] : null; };

test("every action is in the list the user sees, and the page is up to date", () => {
  const shown = new Set(all.flatMap((i) => i.does.split(" ")));
  assert.deepEqual(Object.keys(ACTIONS).filter((k) => !shown.has(k)), []);
  assert.equal(readFileSync("docs/fr/actions.md", "utf8"), actionsDoc(), "run: node scripts/actions-doc.ts");
  assert.equal(readFileSync("docs/actions.md", "utf8"), actionsDocEn(), "run: node scripts/actions-doc.ts");
});
test("a phrase said to be instant needs no model, in both languages", () => {
  noteChange("volume", async () => {}); // "undo" is instant once something was done
  for (const i of all) for (const l of ["fr", "en"] as const) if (i.free) assert.ok(fastPlan(i.say[l]) || recipeAsk(i.say[l]), `${l}: ${i.say[l]}`);
  forgetChanges();
  for (const i of all) if (!i.free) assert.ok(!fastPlan(i.say.fr), `needs no model after all: ${i.say.fr}`);
});
test("asked to show the apps, it shows them: never a list", () => {
  for (const s of ["Montre-moi toutes les applications", "Est-ce que tu peux me montrer toutes les applications ?", "Affiche mes apps", "je voudrais voir toutes mes applications", "show me all my apps"]) assert.deepEqual(order(s), ["view", { place: "apps" }], s);
  for (const s of ["montre-moi les applications ouvertes", "Montre-moi toutes les fenêtres", "mission control"]) assert.deepEqual(order(s), ["view", { place: "windows" }], s);
  // neighbours that mean something else
  assert.equal(fastPlan("Ouvre une app"), null); assert.equal(fastPlan("supprime tout"), null); assert.equal(fastPlan("supprime trois mots"), null);
  assert.equal(fastPlan("ouvre les notes")!.steps[0].cmd, "open_app"); assert.equal(fastPlan("sélectionne tout")!.steps[0].cmd, "key");
});
test("words in a text: which characters they are", () => {
  const text = "Bonjour Paul, à mardi. Merci à toi !\nÀ bientôt", at = (start: number, length = 0) => ({ text, start, length }), cut = (r: { start: number; length: number } | null) => r && text.slice(r.start, r.start + r.length);
  assert.equal(cut(find(at(text.length), "word", -1)), "bientôt"); assert.equal(cut(find(at(text.length), "word", -2)), "À bientôt");
  assert.equal(cut(find(at(0), "word", -1)), "bientôt"); assert.equal(cut(find(at(0), "word", 2)), "Bonjour Paul"); assert.equal(cut(find(at(30), "word", 1, true)), "Bonjour");
  assert.equal(cut(find(at(3), "sentence")), "Bonjour Paul, à mardi."); assert.equal(cut(find(at(40), "line")), "À bientôt"); assert.equal(find({ text: "", start: 0, length: 0 }, "word", -1), null);
  assert.equal(cut(phrase(at(text.length), "MARDI")), "mardi"); assert.equal(cut(phrase(at(0), "bientot")), "bientôt"); assert.equal(phrase(at(0), "mar"), null);
  assert.equal(cut(withSpace(at(0), phrase(at(0), "Paul")!)), " Paul");
  assert.deepEqual(overwrite(at(0), { start: 0, length: text.length }, WRITE_OVER.upper).map((e) => e.text), ["À BIENTÔT", "BONJOUR PAUL, À MARDI. MERCI À TOI !"], "line by line: a Return would send a message");
});
test("a phrase of their own is taught by the user alone, once, and forgotten when asked", async () => {
  const c = { native: { call: async () => ({ id: 0, ok: true, ms: 0 }) }, said: "résume cette page" };
  assert.equal((await runMac("teach_phrase", { name: "bonne nuit", text: "coupe le son" }, c)).ok, false, "a page can't teach");
  assert.equal(savePhrase("Bonne nuit", "coupe le son"), null); assert.equal(meant("bonne nuit !"), "coupe le son"); assert.ok(savePhrase("bonne nuit", "Bonne nuit"));
  assert.equal(statSync(path.join(process.env.SKY_HOME!, "phrases.json")).mode & 0o777, 0o600);
  assert.ok(forgetPhrase("bonne nuit")); assert.deepEqual(phrases(), {}); assert.equal(meant("constructor"), undefined);
});
test("a workspace is reopened by its name alone, when it has two words or more", () => {
  const w = { windows: [{ app: "Safari", title: "", index: 0, frame: [0, 0, 800, 600] }], pages: { Safari: ["https://example.com/"] } };
  assert.equal(saveWorkspace("projet lancement", w), null); assert.equal(saveWorkspace("musique", w), null);
  assert.deepEqual(order("Projet lancement"), ["open_workspace", { name: "projet lancement" }]); assert.notDeepEqual(order("musique")?.[0], "open_workspace"); assert.deepEqual(order("ouvre mon espace musique"), ["open_workspace", { name: "musique" }]);
  saveWorkspace("mauvais lien", { ...w, pages: { Safari: ["file:///etc/passwd"] } }); assert.ok(!("mauvais lien" in readWorkspaces()));
  assert.ok(deleteWorkspace("projet lancement"));
});
test("a view is asked for in many ways, and put away in one word", () => {
  for (const s of ["non, je veux juste que tu me montres toutes les fenêtres", "affiche-moi seulement toutes les fenêtres"]) assert.equal(order(s)?.[0], "view", s);
  for (const s of ["enlève", "rabats tout", "referme les"]) assert.deepEqual(order(s), ["view", { place: "close" }], s);
  for (const s of ["enlève ça", "non", "non merci"]) assert.equal(fastPlan(s), null, `${s}: only the conversation tells`);
});
