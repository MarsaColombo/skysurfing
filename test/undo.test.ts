// Going back and forward again: what is taken back, what isn't, and what is left to the model.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { canGoBack, forgetChanges, goBack, newOrder, noteChange, noting, wayBack } from "../src/mac/undo.ts";
import { hints, learn } from "../src/core/habits.ts";
import { languageOf, onlyReply } from "../src/brain/agent.ts";
import { saysDone } from "../src/brain/loop-agent.ts";
import { fastPlan } from "../src/commands/fastpath.ts";
process.env.SKY_LOCALE = "fr_FR";

// A Mac in miniature: it keeps its settings, and every call goes through noting as in Native.call.
function mac() {
  const s: Record<string, any> = { volume: 40, brightness: 80, dark: false, page: "", apps: new Set(["Finder"]) }, calls: string[] = [];
  const raw = async (cmd: string, a: Record<string, any>): Promise<any> => {
    calls.push(`${cmd} ${a.combo ?? a.name ?? a.set ?? ""}`.trim());
    if (cmd === "volume") { const before = s.volume; s.volume = a.set ?? before + (a.change ?? 0); return { ok: true, before, volume: s.volume }; }
    if (cmd === "brightness") { const before = s.brightness; s.brightness = a.set; return { ok: true, before, brightness: a.set }; }
    if (cmd === "appearance") { const before = s.dark; s.dark = a.dark ?? !before; return { ok: true, before, dark: s.dark }; }
    if (cmd === "open_app") { const launched = !s.apps.has(a.name); s.apps.add(a.name); return { ok: true, name: a.name, launched }; }
    if (cmd === "quit_app") { s.apps.delete(a.name); return { ok: true }; }
    if (cmd === "open_url") { s.page = a.url; return { ok: true, url: a.url }; }
    if (cmd === "front_window") return { ok: true, app: "Safari", url: s.page };
    return { ok: true };
  };
  const n: any = { s, calls, call: (cmd: string, a: Record<string, any> = {}) => noting(n, cmd, a, () => raw(cmd, a)) };
  return n;
}
beforeEach(forgetChanges);

test("back, back again, then forward", async () => {
  const m = mac();
  newOrder("plus fort"); await m.call("volume", { change: 20 });
  newOrder("mode sombre"); await m.call("appearance", { dark: true });
  assert.equal(canGoBack(), "known");
  await goBack(); assert.deepEqual([m.s.dark, m.s.volume], [false, 60]);
  await goBack(); assert.equal(m.s.volume, 40);
  assert.equal(await goBack(), null);
  await goBack("redo"); assert.equal(m.s.volume, 60);
  await goBack("redo"); assert.equal(m.s.dark, true);
  await goBack(); assert.equal(m.s.dark, false);
  newOrder("moins fort"); await m.call("volume", { change: -5 });
  assert.equal(canGoBack("redo"), null, "something new was done: nothing to go forward to");
});
test("a whole order goes back at once, last change first", async () => {
  const m = mac();
  newOrder("ambiance film"); await m.call("brightness", { set: 30 }); await m.call("volume", { set: 70 }); await m.call("open_app", { name: "TV" });
  const r = await goBack();
  assert.deepEqual([m.s.brightness, m.s.volume, m.s.apps.has("TV")], [80, 40, false]);
  assert.equal(r!.left.length, 0);
  assert.equal(m.calls[3], "quit_app TV");
});
test("what has no known way back is said, never guessed", async () => {
  const m = mac();
  newOrder("écris bonjour"); await m.call("open_app", { name: "Notes" }); await m.call("type", { text: "secret", app: "Notes" });
  assert.equal(canGoBack(), "partly");
  assert.match(wayBack(), /no known way back/); assert.doesNotMatch(wayBack(), /secret/);
  assert.equal(fastPlan("annule ça")?.steps[0].args?.action, undefined);
  const r = await goBack();
  assert.equal(r!.left.length, 1); assert.ok(m.s.apps.has("Notes"), "the app stays: the way back is in it");
});
test("a page they have left since is not closed", async () => {
  const m = mac();
  newOrder("ouvre la météo"); await m.call("open_url", { url: "https://www.meteo.fr/" });
  m.s.page = "https://autre.fr/panier";
  const r = await goBack();
  assert.ok(!m.calls.includes("key cmd+w")); assert.equal(r!.left.length, 1);
});
test("the words for back and forward, only when there is something to go to", () => {
  const does = (s: string) => fastPlan(s)?.steps[0]?.args?.action;
  assert.notEqual(does("annule ça"), "undo_last");
  newOrder("x"); noteChange("volume", async () => {});
  for (const s of ["annule ça", "remets comme avant", "défais ce que tu viens de faire", "c'était mieux avant", "undo that"]) assert.equal(does(s), "undo_last", s);
  assert.notEqual(does("annule ma réunion de demain"), "undo_last");
  assert.notEqual(does("annule ce que je viens de faire"), "undo_last", "their own work, not ours");
});
test("habits: what usually follows, and what they meant; never what they wrote", () => {
  const row = (min: number, text: string, action: string, target: string) => ({ ts: new Date(1.8e12 + min * 60_000).toISOString(), text, ok: true, path: "fast", steps: [{ action, target, ok: true }] }) as any;
  const rows = [0, 100, 200].flatMap((m) => [row(m, "ouvre mail", "open_app", "Mail"), row(m + 1, "ouvre calendrier", "open_app", "Calendar")]);
  const h = learn([...rows, row(300, "ouvre mes images", "open_app", "Preview"), row(300.3, "non, mes photos", "open_app", "Photos"), row(400, "écris un code", "type", "1234")]);
  assert.match(hints(h, "et maintenant", "open_app Mail"), /open_app Calendar \(3 times\)/);
  assert.match(hints(h, "ouvre mes images", ""), /open_app Photos/);
  assert.equal(hints(h, "baisse le son", "open_app Calendar"), "");
  assert.doesNotMatch(JSON.stringify([...h.after, h.meant]), /1234/);
});
test("their language, from their words", () => {
  assert.equal(languageOf("mets la musique moins fort"), "French");
  assert.equal(languageOf("put the window on the left"), "English");
  assert.equal(languageOf("Spotify"), undefined);
  assert.equal(onlyReply("où est mon fichier", "Those came back empty, so I can't confirm it.\n\nJe ne l'ai pas trouvé."), "Je ne l'ai pas trouvé.");
  assert.equal(onlyReply("where is my file", "It is in the trash."), "It is in the trash.");
});
test("a reply that says it is done when nothing was", () => {
  assert.ok(saysDone("mets Safari à gauche et Notes à droite", "C'est fait : Safari à gauche, Notes à droite."));
  assert.ok(saysDone("cache toutes les fenêtres", "Tout est masqué, voilà."));
  assert.ok(!saysDone("quelle heure est-il ?", "Voilà, il est midi."));
  assert.ok(saysDone("tue ce qui tourne sur le port 3000", "Il n'y a rien à tuer."));
  assert.ok(!saysDone("ferme la fenêtre", "Laquelle ?"));
  assert.ok(!saysDone("coupe le son", "Il est déjà coupé."));
});
