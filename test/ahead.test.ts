// While a sentence is being said: what is opened, what Claude is asked in advance, and that neither happens twice.
// The second half runs the real src/main.ts against a stand-in skyd and a stand-in Claude: nothing touches the Mac.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mockServer } from "./helpers/mock-server.ts";
process.env.SKY_LOCALE = "fr-FR";
const { Listener, remaining } = await import("../src/commands/ahead.ts");
const { fastPlan } = await import("../src/commands/fastpath.ts");
import type { FastRun } from "../src/commands/fastrun.ts";

const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
function rig(o: { ok?: boolean; allowed?: () => boolean; lookMs?: number } = {}) {
  const log: string[] = [];
  const l = new Listener<{ n: number }>({
    allowed: o.allowed ?? (() => true),
    act: async (steps) => { log.push(...steps.map((s) => `${s.cmd} ${s.args?.name ?? s.args?.url ?? s.args?.combo}`)); return { steps: [], error: o.ok === false ? "no" : undefined } as unknown as FastRun; },
    look: async (text) => { log.push(`look ${text}`); await nap(o.lookMs ?? 0); return { n: log.length }; },
    prepare: async (text) => { log.push(`prepare ${text}`); return true; },
    discard: () => { log.push("discard"); },
  });
  return { l, log };
}
const QUICK = "dis-moi à quelle heure ferme la bibliothèque"; // the quick model's; Q needs the big one, never asked in advance
const Q = "compare le prix de l'iPhone sur Amazon et sur la Fnac";

test("ce qui est ouvert pendant la phrase n'est pas refait à la fin ; après un échec, tout est refait", async () => {
  const { l, log } = rig();
  l.hear("ouvre Safari et va"); l.hear("ouvre Safari et va sur");
  const st = l.take(); await st.running;
  assert.deepEqual(log, ["open_app safari"]);
  const plan = fastPlan("ouvre Safari et va sur GitHub")!;
  assert.deepEqual(remaining(plan, st).steps.map((s) => s.cmd), ["open_url"]);
  const bad = rig({ ok: false }); bad.l.hear("ouvre Safari et va");
  const st2 = bad.l.take(); await st2.running;
  assert.equal(remaining(plan, st2).steps.length, 2);
  // Two apps opened, one named in the end: that one comes back in front.
  assert.deepEqual(remaining(fastPlan("ouvre Safari")!, { ...st, acted: [...st.acted, ...fastPlan("ouvre Notes")!.steps] }).steps, fastPlan("ouvre Safari")!.steps);
});

test("la demande préparée sert aux mêmes mots, est jetée sinon, et jamais celle d'une autre phrase", async () => {
  const { l, log } = rig();
  l.hear(Q); await nap(450);
  assert.deepEqual(log, [`look ${Q}`, `prepare ${Q}`]);
  const a = l.take();
  assert.ok(await l.seen(a, `Sky, ${Q}.`));
  l.hear(Q); await nap(450);
  const b = l.take(), n = log.length;
  l.drop(a); assert.equal(log.length, n, "la première phrase ne jette pas la demande de la seconde");
  assert.equal(await l.seen(b, `${Q} et sur Darty`), undefined);
  assert.equal(log.at(-1), "discard");
});

test("rien n'est envoyé si la phrase est écartée pendant la lecture de l'écran, ni quand ce n'est pas permis", async () => {
  const { l, log } = rig({ lookMs: 200 });
  l.hear(Q); await nap(400); l.reset(); await nap(250);
  assert.ok(!log.some((x) => x.startsWith("prepare")), log.join());
  const no = rig({ allowed: () => false });
  no.l.hear(`ouvre Safari et ${Q}`); await nap(450); no.l.reset();
  assert.deepEqual(no.log.filter((x) => x !== "discard"), []);
});

// ---------- the real process ----------
async function skysurfing(said: [string, number][], extra: Record<string, string> = {}, mine: (m: Record<string, any>) => Record<string, unknown> | undefined = () => undefined, voice?: { print: boolean; lab?: string }) {
  const home = mkdtempSync("/tmp/skysurfing-ahead-"), sock = path.join(home, "s"), calls: string[] = [], hud: string[] = [];
  let app: Socket | undefined;
  const server = createServer((c) => {
    app = c;
    c.write(JSON.stringify({ event: "ready", actionPolicy: 1, accessibility: true, emergencyStop: "off" }) + "\n");
    createInterface({ input: c }).on("line", (line) => {
      const m = JSON.parse(line) as Record<string, any>;
      if (m.cmd === "hud") hud.push(["working", "ahead", "lang"].includes(m.state) ? `${m.state}:${m.text}` : m.text);
      if (["open_app", "open_url", "key", "volume", "type", "set_value", "press", "switch_tab"].includes(m.cmd)) calls.push(`${m.cmd} ${m.name ?? m.url ?? m.combo ?? m.text ?? m.query ?? m.change}`);
      const r: Record<string, unknown> = mine(m) ?? (m.cmd === "frontmost" ? { name: "Safari" } : m.cmd === "apps" ? { apps: [{ name: "Safari" }] } : m.cmd === "tabs" ? { tabs: ["Accueil"], app: "Safari" }
        : m.cmd === "snapshot" ? { app: "Safari", window: "Accueil", tree: "[a1] Button \"Go\"" } : m.cmd === "text" ? { app: "Safari", window: "Accueil", text: "Bonjour", chars: 7 } : m.cmd === "open_app" ? { name: m.name } : {});
      c.write(JSON.stringify({ id: m.id, ok: m.cmd !== "switch_tab", ms: 1, ...r }) + "\n");
    });
  });
  await new Promise<void>((r) => server.listen(sock, r));
  const claude = await mockServer({ "POST /v1/messages": async (_q, res) => {
    await nap(Number(extra.MOCK_SLOW ?? 0));
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const e of [{ type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 1 } } }, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Voilà la réponse." } }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }, { type: "message_stop" }]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  } });
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SKY_"))), SKY_HOME: home, SKY_KEYCHAIN: "off", SKY_NATIVE_SOCKET: sock, SKY_LOG: path.join(home, "audit.jsonl"), SKY_LOCALE: "fr-FR", SKY_APPS: process.env.SKY_APPS ?? "Safari,Claude",
    SKY_SPEAK: "0", SKY_INTELLIGENCE_MODE: "balanced", SKY_CLOUD_PROVIDER: "anthropic", SKY_ANTHROPIC_URL: claude.url, ANTHROPIC_API_KEY: "test-not-real", SKY_LOCAL_PROVIDER: "lmstudio", ...extra };
  if (voice?.print) writeFileSync(path.join(home, "voice.json"), JSON.stringify({ voice: [1, 0] }));
  if (voice?.lab) { // a pretend microphone program, in the app's layout: nothing is recorded
    for (const d of ["MacOS", "Resources"]) mkdirSync(path.join(home, d));
    const f = path.join(home, "MacOS", "voicelab"); writeFileSync(f, `#!${process.execPath}\n${voice.lab}`); chmodSync(f, 0o755);
    Object.assign(env, { SKY_APP: "1", SKY_RESOURCES: path.join(home, "Resources"), HOME: home });
  }
  const child = spawn(process.execPath, ["src/main.ts", ...(voice ? [] : ["--text"])], { env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 200 && !out.includes("SkySurfing ready"); i++) await nap(50);
  for (const [line, ms] of said) { if (voice?.lab) app!.write(JSON.stringify({ event: "desktop_input", text: line }) + "\n"); else child.stdin.write(line + "\n"); await nap(ms); }
  child.stdin.end(); if (voice) child.kill();
  await new Promise((r) => { child.on("exit", r); setTimeout(() => { child.kill(); r(null); }, 8000).unref(); });
  server.close(); await claude.close();
  const audit = existsSync(env.SKY_LOG!) ? readFileSync(env.SKY_LOG!, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { calls, hud, out, audit, asked: claude.seen.filter((x) => x.url.startsWith("/v1/messages")) };
}
const mac = { skip: process.platform !== "darwin", timeout: 60_000 };

test("main.ts : l'app s'ouvre pendant la phrase, une seule fois, puis la suite", mac, async () => {
  const r = await skysurfing([["voice:1500:ouvre Safari et va sur GitHub", 3000]]);
  assert.equal(r.calls.filter((c) => /open_app safari/i.test(c)).length, 1, r.out);
  assert.equal(r.calls.filter((c) => /open_url .*github/.test(c)).length, 1, r.out);
  assert.equal(r.asked.length, 0);
  assert.equal(r.audit[0].path, "fast"); assert.equal(r.audit[0].ahead.done >= 1, true);
});

test("main.ts : la demande préparée pendant une pause est la seule envoyée à Claude", mac, async () => {
  const r = await skysurfing([[`voice:900+2000:${QUICK}`, 4600]]);
  assert.equal(r.audit.at(-1).path, "model", r.out); assert.equal(r.audit.at(-1).ok, true, r.out);
  assert.equal(r.audit.at(-1).result, "Voilà la réponse.");
  assert.deepEqual(r.audit.at(-1).ahead, { done: 0, prepared: 1, dropped: 0, used: true }, JSON.stringify(r.audit.at(-1)) + r.out);
  assert.equal(r.asked.length, 1, "une seule demande payée");
  assert.equal(r.calls.length, 0);
  const off = await skysurfing([[`voice:900+2000:${QUICK}`, 4600]], { SKY_PREPARE: "0" });
  assert.equal(off.audit.at(-1).result, "Voilà la réponse."); assert.equal(off.audit.at(-1).ahead?.used, undefined);
});

test("main.ts : recette enregistrée, rejouée, oubliée ; un ordre tapé marche comme avant", mac, async () => {
  const r = await skysurfing([["ouvre Safari et va sur GitHub", 1200], ["enregistre ça comme mode travail", 500], ["lance la recette mode travail", 1200], ["oublie la recette mode travail", 500]]);
  assert.equal(r.calls.filter((c) => /open_url .*github/.test(c)).length, 2, r.out);
  assert.ok(r.hud.includes("C'est enregistré : mode travail.") && r.hud.includes("C'est oublié."), r.out);
});

test("main.ts : une tâche confiée à Cowork laisse SkySurfing libre, et sa fin est annoncée", mac, async () => {
  let url = "https://claude.ai/epitaxy/x", front = "Safari", written = "", looks = 0;
  const cowork = (m: Record<string, any>) => {
    if (m.cmd === "open_url" && m.url.startsWith("claude:")) { url = "https://claude.ai/task/new"; return {}; }
    if (m.cmd === "open_app") { front = m.name; return { name: m.name }; }
    if (m.cmd === "frontmost") return { name: front };
    if (m.cmd === "field") return { ref: "f1", pid: 42, focused: true, chars: written.length };
    if (m.cmd === "set_value") { written = m.text; return {}; }
    if (m.cmd === "key" && m.combo === "return") { url = "https://claude.ai/cowork/abc"; written = ""; return {}; }
    if (m.cmd === "text" && m.app !== "Safari") return { url, text: "" };
    if (m.cmd === "wait_for") return { finished: ++looks > 3, text: "Vous avez dit : Préparer le dossier du client\nClaude a répondu : Le dossier est prêt." };
    return undefined;
  };
  const r = await skysurfing([["demande à Cowork de préparer le dossier du client", 1500], ["ouvre Notes", 2500]], { SKY_WATCH_MS: "400" }, cowork);
  const at = (x: string) => r.hud.findIndex((h) => h.includes(x));
  assert.ok(r.calls.includes("set_value Préparer le dossier du client") && r.calls.includes("key return"), r.out);
  assert.ok(at("working:Cowork travaille") >= 0 && at("working:Cowork travaille") < at("Cowork a fini. Le dossier est prêt."), r.hud.join("|"));
  assert.ok(r.calls.some((c) => /open_app notes/i.test(c)), "SkySurfing reste libre pendant ce temps");
  assert.equal(r.hud.filter((h) => h.startsWith("Cowork a fini")).length, 1); assert.equal(r.asked.length, 0);
  looks = -1000;
  const stopped = await skysurfing([["demande à Cowork de préparer le dossier du client", 1500], ["stop", 1200]], { SKY_WATCH_MS: "200" }, cowork);
  assert.equal(stopped.hud.filter((h) => h.startsWith("working:")).at(-1), "working:", "stop retire la pastille");
  assert.ok(!stopped.hud.some((h) => h.startsWith("Cowork a fini")));
});

test("main.ts : cinq ordres à la suite pendant que Claude réfléchit : aucun perdu, aucun annulé", mac, async () => {
  let front = "Safari";
  const r = await skysurfing([["voice:600:résume cette page en trois phrases", 900], ["voice:300:ouvre Notes", 500], ["voice:300:monte le son", 500], ["voice:300:et ensuite ouvre Calendrier", 600], ["voice:300:ouvre Safari et va sur GitHub", 5000]], { MOCK_SLOW: "3500" },
    (m) => m.cmd === "open_app" ? { name: front = m.name } : m.cmd === "frontmost" ? { name: front } : undefined);
  const did = r.calls.map((c) => c.toLowerCase());
  assert.deepEqual(did, ["volume 10", "open_app notes", "open_app calendar", "open_app safari", "open_url https://github.com"], r.out);
  assert.equal(r.audit.length, 5, r.out);
  assert.ok(r.audit.every((a) => a.ok && !a.superseded && !a.cancelled), JSON.stringify(r.audit.map((a) => [a.text, a.ok, a.error])));
  assert.ok(r.hud.some((h) => h.startsWith("Ensuite : ")), "l'écran dit qu'il a bien entendu");
});

test("main.ts : « non, plutôt… » remplace, « laisse tomber » vide la file, un mot seul reçoit une réponse", mac, async () => {
  const slow = { MOCK_SLOW: "3000" };
  const [fix, drop, alone, more] = await Promise.all([
    skysurfing([["compare le prix de ce livre sur trois sites", 700], ["non, plutôt le prix du vélo", 7500]], slow),
    skysurfing([["compare le prix de ce livre sur trois sites", 700], ["ouvre Notes", 300], ["laisse tomber", 3500]], slow),
    skysurfing([["voice:300:traduction", 5000], ["voice:300:ouvre le", 4000]], { SKY_MODE: "always" }),
    skysurfing([["voice:300:baisse le son", 500], ["voice:300:encore un peu", 500], ["voice:300:encore", 500], ["voice:300:ouvre Notes", 700]]),
  ]);
  assert.ok(fix.audit.some((a) => /vélo/.test(a.text) && a.ok), fix.out);
  assert.equal(drop.calls.length, 0, drop.out);
  assert.equal(alone.audit.filter((a) => a.text === "traduction" && a.path === "model").length, 1, alone.out);
  assert.ok(alone.hud.some((h) => h.startsWith("Je n'ai pas eu la fin")), alone.out);
  assert.deepEqual(more.calls, ["volume -10", "volume -10", "volume -10", "open_app Notes"], more.out); // not held for a sentence it would begin
});

// The scene the owner lived: see test/thread.test.ts. Nothing real is deleted: the stand-in Mac asks before opening Notes.
test("main.ts : une question ouverte n'avale pas l'ordre suivant, et « j'autorise » n'est jamais un ordre", mac, async () => {
  const asks = (m: Record<string, any>) => m.cmd === "open_app" && /notes/i.test(m.name) && !m.approval ? { ok: false, safety: "confirm", challenge: "t1", question: "Delete in Finder?" } : undefined;
  const [other, yes, during, twice] = await Promise.all([
    skysurfing([["voice:200:ouvre Notes", 900], ["voice:200:est-ce que tu peux ouvrir Safari", 2500]], {}, asks),
    skysurfing([["voice:200:ouvre Notes", 900], ["voice:200:oui j'autorise", 1800]], {}, asks),
    skysurfing([["compare le prix de ce livre sur trois sites", 700], ["j'autorise", 300], ["autorisé", 5000]], { MOCK_SLOW: "2500" }),
    skysurfing([["ouvre Notes", 900], ["résume cette page en trois phrases", 3500], ["oui", 700]], {}, asks),
  ]);
  assert.ok(other.calls.some((c) => /open_app safari/i.test(c)), other.out);
  assert.deepEqual(other.audit.map((a) => a.ok), [false, true], other.out);
  assert.equal(yes.calls.filter((c) => /open_app notes/i.test(c)).length, 2, yes.out);
  assert.deepEqual(during.audit.map((a) => a.text), ["compare le prix de ce livre sur trois sites"], during.out);
  assert.equal(during.asked.length, 1, "nothing is sent to Claude for it");
  assert.equal(twice.audit.at(-1).text, "résume cette page en trois phrases", twice.out); assert.equal(twice.audit.at(-1).ok, true, twice.out);
});

test("« bibliothèque » finit une phrase, « que » n'en finit pas", async () => {
  const { DANGLING } = await import("../src/voice/hearing.ts");
  assert.ok(!DANGLING.test("quand ferme la bibliothèque") && !DANGLING.test("les fêtes"));
  assert.ok(DANGLING.test("je veux que") && DANGLING.test("va à") && DANGLING.test("ouvre l'"));
});

// ---------- the voice, wired into main.ts ----------
const NOBODY = /reconnaît pas ta voix : j'obéis à tout le monde/;
test("main.ts : l'écoute classique prévient qu'elle ne vérifie pas la voix, et attend « Sky »", mac, async () => {
  let hints: string[] = [];
  const heard = (m: Record<string, any>) => { if (m.cmd === "listen") hints = m.hints; return undefined; };
  const classic = { SKY_VOICE: "classic", SKY_MODE: "wake" };
  const [learnt, none, held] = await Promise.all([skysurfing([], classic, heard, { print: true }), skysurfing([], classic, undefined, { print: false }), skysurfing([], { ...classic, SKY_MODE: "ptt" }, undefined, { print: true })]);
  assert.equal(learnt.hud.filter((t) => NOBODY.test(t)).length, 1, learnt.out);
  assert.ok(["Sky", "SkySurfing"].every((n) => hints.includes(n)), hints.join());
  assert.ok(!none.hud.some((t) => NOBODY.test(t)), "aucune voix apprise : rien à dire");
  assert.ok(!held.hud.some((t) => NOBODY.test(t)), "la touche maintenue suffit");
});

test("main.ts : sans le module de voix, l'écran dit ce qui manque, et « oublie ma voix » rend l'écoute à tout le monde", mac, async () => {
  const lab = `const say = (e) => console.log(JSON.stringify(e)), words = "sky ouvre Safari";
    say({ event: "ready", mic: "faux" });
    const once = () => { say({ event: "speech_start" }); say({ event: "partial", text: words }); say({ event: "utterance", file: "/nonexistent.wav", live: words, speechMs: 1500, endpointMs: 350, results: { "fr-FR": { text: words, ms: 1 } } }); };
    setTimeout(once, 2500); setTimeout(once, 5000); process.stdin.on("end", () => process.exit(0)).resume();`;
  const wake = { SKY_MODE: "wake", SKY_WHISPER_FALLBACK: "0" }, opened = (r: { calls: string[] }) => r.calls.filter((c) => /open_app safari/i.test(c)).length;
  const [kept, forgot] = await Promise.all([skysurfing([["", 7000]], wake, undefined, { print: true, lab }), skysurfing([["", 3500], ["oublie ma voix", 3500]], wake, undefined, { print: true, lab })]);
  assert.ok(kept.hud.some((t) => /il manque/.test(t)), kept.out);
  assert.equal(opened(kept), 0, "voix apprise, pas vérifiable : personne n'est obéi");
  assert.ok(forgot.hud.includes("J'ai oublié ta voix. Je réponds à tout le monde."), forgot.out);
  assert.equal(opened(forgot), 1, forgot.out);
  const typed = await skysurfing([["oublie ma voix", 600]]);
  assert.ok(typed.hud.some((t) => t.startsWith("J'ai oublié ta voix")), "au clavier, sans micro");
  assert.equal(typed.asked.length, 0);
});
