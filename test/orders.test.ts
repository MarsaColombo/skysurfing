// Several orders in a row: none is lost, none cancels another, and only a correction or a stop cuts in.
import { test } from "node:test";
import assert from "node:assert/strict";
const { again, aside, Orders, whileRunning } = await import("../src/commands/orders.ts");
const { fastPlan } = await import("../src/commands/fastpath.ts");
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("ten orders said in a burst are all done, one at a time, in the order they were said", async () => {
  const log: string[] = []; let at = 0, most = 0;
  const o = new Orders<number>(async (n) => { most = Math.max(most, ++at); log.push(`+${n}`); await nap(n % 3); log.push(`-${n}`); at--; });
  for (let i = 0; i < 10; i++) assert.equal(o.add(i), i ? "waiting" : "started");
  while (o.active || o.waiting.length) await nap(5);
  assert.equal(most, 1);
  assert.deepEqual(log, Array.from({ length: 10 }, (_, i) => [`+${i}`, `-${i}`]).flat());
});

test("one that fails doesn't take the next ones with it", async () => {
  const done: string[] = [];
  const o = new Orders<string>(async (x) => { if (x === "b") throw new Error("no"); done.push(x); });
  for (const x of ["a", "b", "c"]) o.add(x);
  await nap(20);
  assert.deepEqual(done, ["a", "c"]);
});

test("a stop empties what was waiting; the rest of a request goes first; the sound doesn't wait", async () => {
  const done: string[] = []; let free!: () => void;
  const o = new Orders<string>(async (x) => { done.push(x); if (x === "long") await new Promise<void>((r) => { free = r; }); });
  o.add("long"); o.add("après"); o.first("suite"); o.add("son", true);
  await nap(5);
  assert.deepEqual(done, ["long", "son"]);
  free(); await nap(10);
  assert.deepEqual(done, ["long", "son", "suite", "après"]);
  o.add("long"); o.add("perdu"); o.clear(); free(); await nap(10);
  assert.ok(!done.includes("perdu"));
});

test("said while something runs", () => {
  const now = "cherche un vol pour Cotonou et compare les prix";
  for (const s of ["ouvre Notes", "et ensuite ferme la fenêtre", "écris bonjour à Paul", "non mais c'est pas mal ça", "monte le son", "résume cette page"]) assert.equal(whileRunning(s, now), "next", s);
  for (const s of ["non, plutôt pour Dakar", "en fait cherche un train", "non pas Cotonou, Porto-Novo", "je voulais dire Dakar", "euh non, mets Lagos"]) assert.equal(whileRunning(s, now), "correct", s);
  for (const s of ["laisse tomber", "Non, laisse.", "annule ça", "arrête-toi", "non", "stop", "oublie"]) assert.equal(whileRunning(s, now), "drop", s);
  assert.equal(whileRunning("Cherche un vol pour Cotonou, et compare les prix.", now), "same", "said again because it seemed unheard");
  assert.ok(aside(fastPlan("baisse le son")));
  assert.ok(!aside(fastPlan("ouvre Safari")));
  assert.ok(!aside(null));
});

test("encore un peu: only what can be done twice", () => {
  const vol = fastPlan("baisse le son")!.steps;
  for (const s of ["encore", "Encore un peu.", "un peu plus", "refais-le"]) assert.equal(again(s, vol), vol, s);
  assert.ok(again("encore", fastPlan("descends")!.steps));
  assert.equal(again("encore", fastPlan("ferme cet onglet")!.steps), null);
  assert.equal(again("encore un café", vol), null);
  assert.equal(again("encore", []), null);
});
