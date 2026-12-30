// Claude Cowork and "montre-moi": which words mean it, and that nothing is written in the wrong place. No real app is touched.
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.SKY_LOCALE = "fr-FR";
const { fastPlan } = await import("../src/commands/fastpath.ts");
const { executePlan, handOff, lastAnswer, untilDone } = await import("../src/commands/fastrun.ts");

const cmds = (s: string) => fastPlan(s)?.steps.map((x) => x.cmd).join(" ");
const words = (s: string) => fastPlan(s)?.steps.find((x) => x.cmd === "type")?.args;

test("les cinq ordres Cowork, et la surveillance", () => {
  for (const s of ["ouvre Cowork", "nouvelle tâche Cowork", "Ouvre une nouvelle tâche dans Cowork.", "open cowork"]) assert.equal(cmds(s), "open_app cowork", s);
  const whole = "open_app cowork type key watch";
  for (const s of ["demande à Cowork de préparer le dossier du client", "Confie à Cowork la préparation du dossier.", "demande à co-work d'analyser mes ventes et envoie-moi un résumé", "ask cowork to sort my downloads"]) assert.equal(cmds(s), whole, s);
  assert.deepEqual(words("demande à Cowork de préparer le dossier, et dis-moi quand c'est fini"), { text: "Préparer le dossier", app: "Claude" });
  assert.deepEqual(words("demande à Cowork dans Claude Privé de trier mes photos"), { text: "Trier mes photos", app: "Claude Privé" });
  assert.equal(cmds("arrête Cowork"), "stop_answer"); assert.equal(cmds("arrête Claude Admin"), "stop_answer");
  assert.equal(cmds("dis-moi quand c'est fini"), "watch"); assert.equal(cmds("préviens-moi quand Cowork a fini"), "watch");
});

test("ce qui demande de reformuler, ou qui n'est pas pour Cowork, reste à l'IA", () => {
  for (const s of ["demande à Cowork ce qu'il a fait hier", "dis à Cowork que le dossier est faux", "demande à Cowork de le faire", "demande à Cowork", "c'est quoi Cowork", "demande à Paul de préparer le dossier", "dis-moi quand il fera beau"])
    assert.ok(!/cowork|watch|type/.test(cmds(s) ?? ""), `${s}: ${cmds(s)}`);
});

test("« montre-moi » pointe sans rien presser", () => {
  const q = (s: string) => { const p = fastPlan(s); return p?.steps[0].cmd === "point" && p.steps.length === 1 ? p.steps[0].args?.query : undefined; };
  assert.equal(q("montre-moi le bouton Envoyer"), "Envoyer"); assert.equal(q("où est le bouton de recherche ?"), "recherche");
  assert.equal(q("montre-moi où est le lien Aide"), "Aide"); assert.equal(q("show me the settings button"), "settings");
  for (const s of ["où est la gare", "montre-moi mes photos", "où est Paris"]) assert.equal(q(s), undefined, s);
});

// A Claude window: the link moves it to an empty task, Return sends.
function mac(o: { link?: boolean; takes?: boolean; tree?: string; page?: string; moved?: number; lost?: boolean } = {}) {
  const log: string[] = []; let url = "https://claude.ai/epitaxy/x", chars = 0;
  const native = { call: async (cmd: string, a: Record<string, any> = {}) => {
    if (!["text", "field", "frontmost", "front_window", "apps", "snapshot", "present"].includes(cmd)) log.push(`${cmd} ${a.name ?? a.url ?? a.text ?? a.combo ?? a.ref ?? a.query ?? ""}`.trim());
    if (cmd === "open_url" && o.link !== false) url = o.page ?? "https://claude.ai/task/new";
    if (cmd === "set_value") chars = String(a.text).length;
    if (cmd === "key" && (o.moved ?? 0) > 0) { o.moved!--; if (o.lost) chars = 0; return { id: 0, ok: false, ms: 1, safety: "blocked", error: "Target changed or approval expired." }; }
    if (cmd === "key" && o.takes !== false) url = "https://claude.ai/cowork/abc";
    return { id: 0, ok: true, ms: 1, ...(cmd === "field" ? { ref: "f1", pid: 42, focused: true, chars } : cmd === "text" ? { url } : cmd === "snapshot" ? { tree: o.tree ?? "" } : cmd === "open_app" ? { name: a.name } : {}) };
  } };
  return { log, native: native as never };
}
const focus = { ensure: async () => ({ ok: true }) };
const run = (s: string, m: ReturnType<typeof mac>, stopped = () => false) => executePlan(fastPlan(s)!, { native: m.native, focus, app: "Claude", verify: false, userCommand: s, stopped });
const ORDER = "demande à Cowork de préparer le dossier";

test("la demande est écrite dans une tâche neuve, envoyée, puis suivie", async () => {
  const m = mac(), r = await run(ORDER, m);
  assert.equal(r.error, undefined);
  assert.deepEqual(m.log, ["open_app Claude", "open_url claude://cowork/new", "set_value Préparer le dossier", "key return"]);
  assert.deepEqual(r.watch, { app: 42, who: "Cowork", sent: "Préparer le dossier", url: "https://claude.ai/cowork/abc" });
});

test("rien n'est écrit si le lien a ouvert un autre compte, et un envoi non pris se dit", { timeout: 40_000 }, async () => {
  const other = mac({ link: false }), a = await run(ORDER, other);
  assert.match(a.error ?? "", /pas ouvert/); assert.equal(handOff(a), false, "un modèle ouvrirait autre chose que Cowork"); assert.ok(!other.log.some((x) => /set_value|key/.test(x)), other.log.join());
  const b = await run(ORDER, mac({ takes: false }));
  assert.match(b.error ?? "", /pas pris/); assert.equal(b.watch, undefined);
});

test("la nouvelle page d'accueil (/new) : seulement si Cowork y est choisi", { timeout: 40_000 }, async () => {
  const page = "https://claude.ai/new", mode = (x: number) => `[a1] TextArea "Prompt"\n[a2] RadioButton "Conversation" ="${1 - x}"\n[a3] RadioButton "Cowork" ="${x}"`;
  const on = mac({ page, tree: mode(1) }), a = await run(ORDER, on);
  assert.equal(a.error, undefined); assert.equal(a.watch?.url, "https://claude.ai/cowork/abc");
  const chat = mac({ page, tree: mode(0) });
  assert.match((await run(ORDER, chat)).error ?? "", /pas ouvert/); assert.ok(!chat.log.some((x) => /set_value|key/.test(x)), chat.log.join());
  assert.match((await run(ORDER, mac({ page, tree: mode(1), takes: false }))).error ?? "", /pas pris/);
});

test("la page finit de se charger au moment d'envoyer : une seule reprise, et seulement si le texte y est encore", async () => {
  const sends = (m: ReturnType<typeof mac>) => m.log.filter((x) => x === "key return").length;
  const once = mac({ moved: 1 }); assert.equal((await run(ORDER, once)).error, undefined); assert.equal(sends(once), 2);
  const twice = mac({ moved: 2 }); assert.match((await run(ORDER, twice)).error ?? "", /Target changed/); assert.equal(sends(twice), 2);
  const lost = mac({ moved: 1, lost: true }); assert.match((await run(ORDER, lost)).error ?? "", /Target changed/); assert.equal(sends(lost), 1);
});

test("la réponse lue est le texte seul, sans l'annonce, l'heure ni les boutons de la page", () => {
  const page = (first: string, body: string) => `Vous avez dit : Écrire\nÉcrire\n20:41\n# Claude a répondu : ${first}\nClaude a répondu : ${first}\n${body}\n20:41\n[field] \n[link] Claude est une IA et peut commettre des erreurs.\nOpus 5.6\nMoyen\nClaude a terminé la réponse`;
  assert.equal(lastAnswer(page("Bonjour", "Bonjour")), "Bonjour");
  assert.equal(lastAnswer(page("La mer n'est jamais la même.", "La mer n’est jamais la même. Elle change à 20:41.\nLe bar")), "La mer n’est jamais la même. Elle change à 20:41. Le bar");
  assert.equal(lastAnswer(page("L'horloger", "# L’horloger\nL’horloger\nÉlise descendit.\nVous avez interrompu la réponse de Claude")), "L’horloger Élise descendit.");
  assert.equal(lastAnswer("Vous avez dit : a\nClaude a répondu : Première ligne.\nSeconde ligne.\n[field] "), "Première ligne. Seconde ligne.");
});

test("« arrête Cowork » presse le vrai bouton, pas une conversation dont le titre en parle", async () => {
  const m = mac({ tree: '[a1] Button "Arrêter le projet Dupont"\n[a2] TextArea "Prompt"\n[a3] Button "Arrêter"' });
  await run("arrête Cowork", m); assert.deepEqual(m.log, ["press a3"]);
  const asked: unknown[] = [], far = mac({ tree: '[a3] Button "Arrêter la réponse"' }), call = (far.native as any).call;
  (far.native as any).call = (c: string, a: any) => { if (c === "snapshot") asked.push(a.app); return call(c, a); };
  await executePlan({ label: "", steps: [{ cmd: "stop_answer", args: { app: 42 } }] }, { native: far.native, focus, app: "Safari", verify: false, userCommand: "arrête Cowork" });
  assert.deepEqual([asked, far.log], [[42], ["press a3"]], "la copie suivie est désignée par son numéro, pas par un texte");
  const none = mac({ tree: '[a1] Button "Arrêter le projet Dupont"' });
  assert.match((await run("arrête Cowork", none)).error ?? "", /rien n'est en cours/); assert.deepEqual(none.log, []);
});

test("la fin annoncée est celle de la bonne conversation", async () => {
  let n = 0; const w = { app: 42, who: "Cowork", sent: "Préparer le dossier", url: "u1" };
  const native = { call: async (cmd: string) => ({ id: 0, ok: true, ms: 1, ...(cmd === "text" ? { url: ++n < 3 ? "u2" : "u1" } : { finished: true, text: `Vous avez dit : ${n < 3 ? "autre chose" : "Préparer le dossier"}\nClaude a répondu : ${n < 3 ? "Non." : "C'est prêt."}` }) }) } as never;
  assert.deepEqual(await untilDone(native, w, () => false, 5), { say: "C'est prêt." }); assert.equal(n, 4, "le texte lu juste avant de changer de conversation ne compte pas");
  assert.equal(await untilDone(native, w, () => true, 5), undefined);
  assert.match((await untilDone({ call: async () => ({ id: 0, ok: false, ms: 1, error: "app not running" }) } as never, w, () => false, 5))?.error ?? "", /closed/);
});

test("l'adresse provisoire d'une tâche neuve est remplacée par la vraie, pas par celle d'une autre conversation", async () => {
  const sees = (text: string) => { const w = { app: 42, who: "Cowork", sent: "Préparer le dossier", url: "https://claude.ai/cowork/cse_019u" }; let left = 8;
    return untilDone({ call: async (cmd: string) => ({ id: 0, ok: true, ms: 1, ...(cmd === "text" ? { url: "https://claude.ai/chat/5f96" } : { finished: true, text }) }) } as never, w, () => --left < 0, 5); };
  assert.deepEqual(await sees("Vous avez dit : Préparer le dossier\nClaude a répondu : C'est prêt."), { say: "C'est prêt." });
  assert.equal(await sees("Vous avez dit : autre chose\nClaude a répondu : Non."), undefined);
});
