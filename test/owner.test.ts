// Learning the voice from sentences read aloud, and obeying only it, or everyone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import path from "node:path";
process.env.SKY_HOME = mkdtempSync("/tmp/skysurfing-owner-");
const { Owner, TO_READ, understood } = await import("../src/voice/owner.ts");
const { learnt, loadPrint } = await import("../src/voice/ear.ts");

const ME = [1, 0.1, 0], OTHER = [0, 0.1, 1], no = () => false;
function rig(ready = true) {
  const said: string[] = [], seen: any[] = [];
  const o = new Owner({ installed: true, tell: (t) => said.push(t), show: () => {}, log: () => {}, stayAwake: () => {}, cancels: (t) => /^stop/.test(t), reading: (l) => seen.push(l) });
  let on = ready; o.ready = () => on;
  return { o, said, seen, wake: () => { on = true; } };
}

test("eight sentences read: the voice is learnt, none is an order, others are ignored", () => {
  const { o, said, seen } = rig(); o.asked("learn");
  for (const p of TO_READ) assert.equal(o.judge(ME, 2000, p.toUpperCase().replace(/[,.]/g, ""), no), "learning");
  assert.deepEqual([seen.at(-1).state, seen.at(-1).clear], ["done", 8]);
  assert.match(said.at(-1)!, /plus que toi/);
  assert.equal(o.judge(ME, 2000, "ouvre Safari", no), "yes");
  assert.equal(o.judge(OTHER, 2000, "ouvre Safari", no), "no");
});

test("obeying only that voice is a choice: turned off, it stays learnt and everyone is obeyed", () => {
  process.env.SKY_ONLY_MY_VOICE = "0";
  try {
    const { o, said } = rig();
    assert.equal(loadPrint(), null); assert.ok(learnt());
    assert.equal(o.judge(OTHER, 2000, "ouvre Safari", no), "yes");
    o.asked("learn"); for (const p of TO_READ) o.judge(ME, 2000, p, no);
    assert.match(said.at(-1)!, /tout le monde/);
    assert.equal(o.judge(OTHER, 2000, "ouvre Safari", no), "yes");
  } finally { delete process.env.SKY_ONLY_MY_VOICE; }
});

test("a sentence misread is asked again, then left; half a sentence, a pause or a stop are fine", () => {
  const { o, seen } = rig(); o.asked("learn");
  o.judge(ME, 2000, "il fait beau", no); assert.deepEqual([seen.at(-1).at, seen.at(-1).again], [0, true]);
  o.judge(ME, 300, TO_READ[0], no); assert.equal(seen.at(-1).at, 0, "a noise");
  o.judge(ME, 2000, "ouvre mes messages", no); assert.equal(seen.at(-1).at, 1);
  const n = seen.length; o.judge(ME, 2000, "et lis-moi le dernier", no); assert.equal(seen.length, n, "its end, after a pause");
  for (let i = 0; i < 3; i++) o.judge(ME, 2000, "il fait beau", no);
  assert.equal(seen.at(-1).at, 2, "three tries, then the next");
  assert.equal(o.judge(ME, 800, "stop", no), "yes"); assert.equal(o.learning, null); assert.equal(seen.at(-1).state, "off");
  assert.ok(understood(TO_READ[4], "écris à Julie que j'arrive dans un quart d'heure") === 1);
});

test("two people reading: nothing is learnt, the old voice is kept", () => {
  const before = learnt(), { o, seen } = rig(); o.asked("learn");
  TO_READ.forEach((p, i) => o.judge(i % 2 ? ME : OTHER, 2000, p, no));
  assert.equal(seen.at(-1).state, "failed"); assert.deepEqual(learnt(), before);
});

test("asked while the module is starting: it begins by itself", async () => {
  const { o, seen, wake } = rig(false); o.asked("learn");
  assert.equal(seen.at(-1).state, "wait"); wake();
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(seen.at(-1).state, "read");
  o.asked("forget"); assert.equal(learnt(), null); assert.ok(!existsSync(path.join(process.env.SKY_HOME!, "voice.json")));
});
