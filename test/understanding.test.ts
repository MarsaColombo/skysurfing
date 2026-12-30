import test from "node:test";
import assert from "node:assert/strict";
import { forgetThread, missed, noteTurn, thread } from "../src/core/thread.ts";
import { spokenNote } from "../src/brain/agent.ts";
import { soundsLike } from "../src/commands/french.ts";

const step = (action: string, target: string, ok = true) => ({ action, target, ok, at: 0, ms: 1 });
test("the thread: orders done without a model are told to it, dictated words and overheard ones are not", () => {
  forgetThread(); assert.equal(thread(), "");
  noteTurn({ text: "montre-moi toutes les fenêtres", path: "fast", ok: true, result: "Tes fenêtres", steps: [step("mac", "view")] });
  noteTurn({ text: "écris mon code secret est 1234", path: "fast", ok: true, result: "Type “mon code secret est 1234”", steps: [step("type", "mon code secret est 1234")] });
  noteTurn({ text: "tu te rappelles hier", path: "model", ok: true, result: "…", steps: [] });
  noteTurn({ text: "ouvre Notes", path: "fast", ok: false, error: "not installed", steps: [step("open_app", "Notes", false)] });
  const t = thread();
  assert.match(t, /toutes les fenêtres.*mac view.*Tes fenêtres/); assert.match(t, /did NOT work: not installed/);
  assert.doesNotMatch(t, /1234|rappelles/); assert.equal(thread(Date.now() + 20 * 60_000), "", "an old conversation is over");
});
test("the thread: a complaint or the same request again goes to the stronger model, a new order doesn't", () => {
  forgetThread(); assert.equal(missed("je ne vois rien, ça marche pas"), false, "nothing to complain about yet");
  noteTurn({ text: "montre-moi toutes mes applications", path: "fast", ok: true, steps: [] });
  for (const s of ["j'ai toujours rien", "non pas ça", "montre-moi toutes mes applications stp"]) assert.equal(missed(s), true, s);
  for (const s of ["ouvre la calculatrice", "encore un peu", "mets le son à 20"]) assert.equal(missed(s), false, s);
  forgetThread();
});
test("misheard: every recogniser's words reach the model once, and apps that sound like them are named", () => {
  const n = spokenNote("ouvre la calque lattrice", "ouvre la calculatrice", ["Ouvre la calculatrice.", "ouvre la calque lattrice"]);
  assert.equal(n.match(/"ouvre la calculatrice\.?"/gi)?.length, 1); assert.ok(soundsLike("ouvre la calque lattrice").includes("calculatrice"));
  for (const s of ["mets le son un peu plus fort", "ferme la fenêtre de droite s'il te plaît", "quel temps fera-t-il demain matin"]) assert.deepEqual(soundsLike(s), [], s);
});
