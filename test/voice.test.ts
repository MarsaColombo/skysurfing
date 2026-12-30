import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
process.env.SKY_LOCALE = "fr-FR";
const { bestVoice, systemVoiceIsChosen, wakeCommand, isEcho, inFrench, replyFor } = await import("../src/voice/voice.ts");
const { completeNow, correct } = await import("../src/voice/hearing.ts");

test("hands-free acts only on sentences that start with its name", () => {
  assert.equal(wakeCommand("Sky ouvre Safari"), "ouvre Safari");
  assert.equal(wakeCommand("Dis sky, descends"), "descends");
  assert.equal(wakeCommand("Ski cherche la météo"), "cherche la météo");
  assert.equal(wakeCommand("Sky"), "");
  for (const s of ["On se voit demain chez Paul", "mon ordinateur est lent", "ordinateurs portables", "ouais supprime", "la blague de Paul"]) assert.equal(wakeCommand(s), null, s);
  assert.equal(completeNow("Sky monte le son"), true);
  assert.equal(completeNow("Sky ouvre"), false);
  assert.equal(correct("quitte la conversation avec Paul").text, "quitte la conversation avec Paul");
});

test("SkySurfing never answers its own question, and ignores its own voice", () => {
  assert.equal(isEcho("oui", 100, true, "Supprimer dans Finder ?", 200), true, "an answer started while SkySurfing talks doesn't count");
  assert.equal(isEcho("oui", 300, true, "Supprimer dans Finder ?", 200), false);
  assert.equal(isEcho("supprimer dans finder", 100, false, "Supprimer dans Finder ?", 200), true);
  assert.equal(isEcho("sky ouvre Safari", 100, false, "C'est fait.", 200), false, "you can talk over it");
});

test("the most natural installed French voice is used", () => {
  const basic = "Amélie              fr_CA    # Bonjour!\nFlo (Français (France)) fr_FR    # Bonjour\nThomas              fr_FR    # Bonjour\n";
  assert.equal(bestVoice(basic), "Thomas");
  assert.equal(bestVoice(basic + "Aurélie (Améliorée) fr_FR    # Bonjour\n"), "Aurélie (Améliorée)");
  assert.equal(bestVoice("Aurélie (Enhanced)  fr_FR    # Bonjour\nAudrey (Premium)    fr_FR    # Bonjour\n" + basic), "Audrey (Premium)");
});

test("the voice picked in System Settings is the one that answers", () => {
  const pick = (id: string, lang = "fr") => `(\n    ${lang},\n {\n boundLanguage = ${lang};\n        voiceId = "${id}";\n    }\n)`;
  assert.equal(systemVoiceIsChosen(pick("com.apple.voice.compact.fr-FR.Thomas")), false);
  assert.equal(systemVoiceIsChosen(pick("com.apple.eloquence.fr-FR.Flo")), true);
  assert.equal(systemVoiceIsChosen(pick("com.apple.siri.natural.voix2")), true);
  assert.equal(systemVoiceIsChosen(pick("com.apple.siri.natural.voix2", "en")), false);
  assert.equal(systemVoiceIsChosen(""), false);
});

test("questions and replies are in French", () => {
  assert.equal(inFrench("Delete in Finder?"), "Supprimer dans Finder ?");
  assert.equal(inFrench("Quit in TextEdit?"), "Quitter TextEdit ?");
  assert.equal(replyFor({ path: "fast", ok: true, result: "Open safari" }), "C'est fait.");
  assert.equal(replyFor({ path: "model", ok: true, result: "Il fait 30 degrés." }), "Il fait 30 degrés.");
  assert.equal(replyFor({ path: "fast", ok: false, error: "Action not approved. Stop." }), "D'accord, j'annule.");
  assert.equal(replyFor({ path: "stop", ok: true }), "");
  assert.equal(replyFor({ path: "model", ok: true, result: "…" }), "", "talk that wasn't for SkySurfing gets no reply");
});

test("someone else's words over SkySurfing's own voice, and the part of a sentence already complete", async () => {
  const { othersWords } = await import("../src/voice/voice.ts");
  const { earlyClause } = await import("../src/voice/hearing.ts");
  const own = "Claude propose trois idées pour organiser ta journée";
  assert.equal(othersWords("trois idées pour organiser", own), false);
  assert.equal(othersWords("trois idées non arrête ça", own), true);
  assert.equal(earlyClause("ouvre Safari et cherche la météo"), "ouvre Safari");
  assert.equal(earlyClause("ouvre Safari et"), undefined);
  assert.equal(earlyClause("ouvre Safari"), undefined);
});

test("'tais-toi, sky' in the ways it is heard; a longer sentence is a request", async () => {
  const { QUIET } = await import("../src/voice/voice.ts");
  for (const s of ["Tais-toi sky", "Sky, tais-toi !", "tait toi sky", "T’es toi sky", "silence"]) assert.ok(QUIET(s), s);
  for (const s of ["dis-lui tais-toi", "tais-toi et ouvre Safari", "sky"]) assert.ok(!QUIET(s), s);
});

test("an English reply gets an English voice, a French one with English words doesn't", async () => {
  const { inEnglish } = await import("../src/voice/voice.ts");
  for (const s of ["Done, the page is open.", "I'm not sure what you mean."]) assert.equal(inEnglish(s), true, s);
  for (const s of ["J'ai ouvert la pull request sur GitHub.", "C'est fait, le dashboard est ouvert.", "Oui ?"]) assert.equal(inEnglish(s), false, s);
});
test("SkySurfing answers to its own name, and to Sky for short", async () => {
  const { WAKE, polite } = await import("../src/commands/french.ts");
  for (const said of ["SkySurfing, ouvre Safari", "Sky Surfing ouvre Safari", "ski surfing, ouvre Safari", "Sky, ouvre Safari", "Skaï ouvre Safari", "dis SkySurfing ouvre Safari"])
    assert.equal(said.replace(WAKE, ""), "ouvre Safari", said);
  assert.doesNotMatch("skier en surf", WAKE);
  assert.equal(polite("SkySurfing, ouvre Safari"), "ouvre Safari");
  const was = process.env.SKY_LOCALE;
  try {
    process.env.SKY_LOCALE = "en-US";
    assert.equal(wakeCommand("SkySurfing, open Safari"), "open Safari");
    assert.equal(wakeCommand("Sky, open Safari"), "open Safari");
    assert.equal(wakeCommand("the sky is blue"), null);
  } finally { if (was === undefined) delete process.env.SKY_LOCALE; else process.env.SKY_LOCALE = was; }
});

test("both names, as both recognisers may write them, in French and in English", () => {
  const was = process.env.SKY_LOCALE;
  try {
    for (const locale of ["fr-FR", "en-US"]) {
      process.env.SKY_LOCALE = locale;
      for (const s of ["SkySurfing, ouvre Safari", "Sky-surfing. ouvre Safari", "Skye surfing, ouvre Safari", "Sky surfin ouvre Safari", "Hé Sky Surfing, ouvre Safari", "Skysurf ouvre Safari", "Ski surfing ? ouvre Safari", "Sky, ouvre Safari", "Hey Sky, ouvre Safari", "Skye, ouvre Safari", "Skaï ouvre Safari", "Ski, ouvre Safari", "Scaille, ouvre Safari", "Skype, ouvre Safari", "Ski sur Fing, ouvre Safari"])
        assert.equal(wakeCommand(s), "ouvre Safari", `${locale} ${s}`);
      assert.equal(wakeCommand("Sky Surfing."), "");
      assert.equal(wakeCommand("Ski, est-ce que tu peux ouvrir Safari"), "est-ce que tu peux ouvrir Safari");
      assert.equal(wakeCommand("Sky, est-ce qu'il pleut"), "est-ce qu'il pleut");
    }
  } finally { process.env.SKY_LOCALE = was; }
});

test("ordinary talk doesn't wake it", () => {
  for (const s of ["Black Friday, c'est demain", "Ordinateur, ouvre Safari", "Ski de fond demain", "Ski ou snowboard ?", "Ski", "Skype est en panne", "Skier en famille", "Skyrim est un jeu", "Skyline ouvre à dix heures",
    "Sky Sports ce soir", "Sky est une chaîne", "Sky blue", "Sky et Canal", "Sky surf et rando", "The sky is blue", "Éteins l'ordinateur", "Sky surfing is a crazy sport", "Sky surfing c'est un sport dangereux",
    "Ski, surf ou snowboard ?", "Ski surf et rando", "Il fait du sky surfing", "J'adore skysurfing", "Le ciel est bleu"]) assert.equal(wakeCommand(s), null, s);
});

test("the name heard live isn't lost when the ear writes it another way", async () => {
  const { withName } = await import("../src/voice/voice.ts");
  const order = (heard: string, live: string) => wakeCommand(withName(heard, live));
  assert.equal(order("Scaille sur fin, ouvre Safari.", "sky surfing ouvre Safari"), "ouvre Safari.");
  assert.equal(order("Skaille, ouvre Safari.", "sky ouvre ça fait rire"), "ouvre Safari.");
  assert.equal(order("Scaille sur fin, descend.", "sky surfing descends"), "descend.");
  assert.equal(order("Scaille sur fin, coupe le son.", "sky surfing couple son"), "coupe le son.");
  assert.equal(order("Scaille surfe.", "sky surfing"), "");
  assert.equal(order("Sky, ouvre Notes.", "sky ouvre note"), "ouvre Notes.");
  assert.equal(withName("Paul arrive demain.", "Paul arrive demain"), "Paul arrive demain.");
});

// The whole listening path with a pretend microphone program and a pretend ear: nothing is recorded, nothing is heard.
function listen(o: { ear?: "ok" | "absent"; print?: boolean; live: string; heard?: string; startsIn?: number }) {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-listen-"));
  try {
    const home = path.join(dir, "home"), mac = path.join(dir, "MacOS");
    for (const d of [home, mac, path.join(dir, "Resources")]) mkdirSync(d);
    if (o.print) writeFileSync(path.join(home, "voice.json"), JSON.stringify({ voice: [1, 0] }));
    const program = (name: string, code: string) => { const f = path.join(mac, name); writeFileSync(f, `#!${process.execPath}\n${code}`); chmodSync(f, 0o755); };
    const lines = [{ event: "ready", mic: "faux" }, { event: "speech_start" }, { event: "partial", text: o.live }, { event: "utterance", file: path.join(dir, "u.wav"), live: o.live, speechMs: 1500, endpointMs: 350, results: { "fr-FR": { text: o.live, ms: 1 } } }];
    program("voicelab", `const l = ${JSON.stringify(lines)}; console.log(JSON.stringify(l[0])); setTimeout(() => { for (const x of l.slice(1)) console.log(JSON.stringify(x)); }, 600); process.stdin.on("end", () => process.exit(0)).resume();`);
    if (o.ear !== "absent") program("skyear", `setTimeout(() => { console.log('{"event":"ready"}'); require("node:readline").createInterface({ input: process.stdin }).on("line", (l) => console.log(JSON.stringify({ id: JSON.parse(l).id, text: ${JSON.stringify(o.heard ?? o.live)}, voice: [1, 0] }))); }, ${o.startsIn ?? 0});`);
    const script = `const { startHandsFree } = await import(${JSON.stringify(new URL("../src/voice/listen.ts", import.meta.url).href)});
      const out = { partials: [], heard: [], problems: [] };
      const r = await startHandsFree({ locale: "fr-FR", hints: [], whisper: false, ear: ${o.ear === "ok"}, fix: (t) => t, mine: () => true, forSky: () => true, onWhose() {}, onVoice() {}, onHold() {}, onNothing() {}, onSpeechStart() {}, log() {},
        onPartial: (t) => out.partials.push(t), onHeard: (h) => out.heard.push(h.text), onProblem: (t) => out.problems.push(t) });
      setTimeout(() => { r.stop(); console.log(JSON.stringify(out)); process.exit(0); }, 1500);`;
    const said = execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, SKY_APP: "1", SKY_HOME: home, SKY_RESOURCES: path.join(dir, "Resources"), SKY_LOCALE: "fr-FR" } });
    return JSON.parse(said.trim().split("\n").at(-1)!) as { partials: string[]; heard: string[]; problems: string[] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("from the microphone program to the request: the ear's words, with the name heard live", () => {
  const r = listen({ ear: "ok", live: "sky surfing ouvre ça fait rire", heard: "Scaille sur fin, ouvre Safari." });
  assert.equal(wakeCommand(r.heard[0])?.trim().replace(/\.$/, ""), "ouvre Safari");
});

test("a sentence said while the voice module starts waits for it instead of being lost", () => {
  assert.equal(listen({ ear: "ok", live: "sky ouvre ça fait", heard: "Sky, ouvre Safari.", startsIn: 1000 }).heard[0], "Sky, ouvre Safari");
});

test("without the voice module it says what is missing, and a saved voice isn't replaced by everybody's", () => {
  const open = listen({ ear: "absent", live: "sky ouvre Safari" });
  assert.match(open.problems[0], /il manque .*(?:programme|modèle).*tout le monde/i);
  assert.equal(open.heard.length, 1, "no voice was learnt: Apple's words still work");
  const locked = listen({ ear: "absent", print: true, live: "sky ouvre Safari" });
  assert.match(locked.problems[0], /il manque/i);
  assert.deepEqual([locked.heard, locked.partials], [[], []], "nobody is obeyed, not even while they speak");
  assert.deepEqual(listen({ ear: "absent", print: true, live: "tais-toi" }).heard, ["tais-toi"], "stopping always works");
});
