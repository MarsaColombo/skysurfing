// The scene that lost the thread: macOS asked its own question while the trash was being emptied, "j'autorise" was queued
// as an order, the trash was emptied twice, and the next two orders were taken for answers.
import { test } from "node:test";
import assert from "node:assert/strict";
const { consent, newRequest, saidSo, spokenAnswer } = await import("../src/safety/safety.ts");
const { fastPlan } = await import("../src/commands/fastpath.ts");
const { isOwner } = await import("../src/voice/ear.ts");
const { wakeCommand } = await import("../src/voice/voice.ts");
const trash = "Je le fais : vider la corbeille ?";
const order = (s: string) => !!fastPlan(s);

test("changing one's mind about the verb: only the last one counts", () => {
  for (const s of ["euh, ferme, non, supprime la corbeille", "vas-y, ferme, enfin, supprime ma corbeille", "ouvre non vide la corbeille", "supprime ma corbeille", "efface ce qu'il y a dans la corbeille", "vide ma corbeille"])
    assert.equal(fastPlan(s)?.steps[0].args?.action, "empty_trash", s);
  assert.notEqual(fastPlan("supprime ce fichier")?.steps[0].args?.action, "empty_trash");
});

test("“j'autorise” is a yes to a question, and nothing at all without one", () => {
  for (const s of ["J'autorise", "Autorisé", "oui, je t'autorise", "oui j'accepte", "Accordé"]) {
    assert.equal(spokenAnswer(s, trash).answer, "yes", s);
    assert.ok(consent(s), s);
  }
  for (const s of ["oui", "ouais c'est bon", "je confirme"]) assert.ok(consent(s), s);
  for (const s of ["je n'autorise pas", "vas-y", "continue", "fais-le", "ouvre Notes", "autorise Safari", "oui ouvre Notes", "", "ok"]) assert.ok(!consent(s), s);
  assert.ok(saidSo("j'autorise", "Delete in Finder?", "supprime ce fichier"));
});

test("with a yes or no question open, an order is an order, with or without its name", () => {
  for (const s of ["Est-ce que tu peux m'ouvrir Safari ?", "Ouvre-moi Safari", "monte le son"]) assert.ok(newRequest(s, trash, { order: order(s), yesNo: true }), s);
  assert.ok(newRequest("résume cette page en trois phrases", trash, { yesNo: true }));
  for (const s of ["oui", "oui vas-y", "non", "non laisse", "j'autorise", "euh", "la quoi", "je sais pas trop ce que c'est", "attends je regarde encore une fois"]) assert.ok(!newRequest(s, trash, { order: order(s), yesNo: true }), s);
  // "À qui ?": the words are the answer, unless they are an order that stands by itself.
  assert.ok(!newRequest("à Paul Durand du bureau de Cotonou", "À qui ?", {}));
  assert.ok(newRequest("ouvre Safari", "À qui ?", { order: true }));
});

test("the voice check: a short answer that is awaited, or a sentence said just after its owner, isn't turned down", () => {
  assert.ok(!isOwner(0.35, 520, 40_000));
  assert.ok(isOwner(0.35, 520, 40_000, true), "the word turned down while the question was open");
  assert.ok(!isOwner(0.05, 520, 40_000, true), "a noise doesn't approve");
  assert.ok(isOwner(0.35, 2700, 5_000));
  assert.ok(!isOwner(0.32, 2700, 5_000), "someone else's best score");
});

test("its name, as the ear wrote it once", () => assert.notEqual(wakeCommand("Sky surf, ouvre Notes"), null));
