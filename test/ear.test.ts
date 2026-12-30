import { test } from "node:test";
import assert from "node:assert/strict";
const { alike, isOwner, printOf, voiceRequest } = await import("../src/voice/ear.ts");
const { fixNames } = await import("../src/commands/names.ts");

test("only the owner's voice passes; a very short word only right after them", () => {
  assert.equal(isOwner(0.7, 3000, Infinity), true);
  for (const s of [0.44, 0.46, 0.49]) assert.equal(isOwner(s, 1500, Infinity), true, "the owner, through another microphone");
  for (const s of [0.32, 0.18, 0.09]) assert.equal(isOwner(s, 1500, 1000), false, "voices really turned down");
  assert.equal(isOwner(0.3, 3000, 1000), false, "someone else right after the owner");
  assert.equal(isOwner(0.33, 1000, 5000), true, "a one-second order in a noisy room, just after");
  assert.equal(isOwner(0.33, 1000, 60_000), false);
  assert.equal(isOwner(0.28, 1000, 5000), false, "someone else's one-second order");
  assert.equal(isOwner(0.2, 500, 5000), true, "\"oui\" just after");
  assert.equal(isOwner(0.2, 500, 60_000), false);
  assert.equal(isOwner(0.16, 900, 5000), false, "\"ouvre Mail\", said by someone else");
  assert.equal(isOwner(0, 3000, 1000), false, "no print (the ear isn't ready) is nobody");
  assert.equal(alike([], [1, 0]), 0);
});

test("a print needs sentences that sound like one person", () => {
  const me = [[1, 0.1, 0], [1, 0, 0.1], [1, 0.1, 0.1], [0.9, 0, 0]];
  assert.ok(alike(printOf(me)!, [1, 0, 0]) > 0.95);
  assert.equal(printOf([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]]), null, "several people");
  assert.equal(printOf([...me, [0.4, 1, 0], [0.4, 1, 0.1], [0.4, 1, 0]]), null, "two people, a bit alike");
  assert.equal(printOf(me.slice(0, 2)), null);
});

test("asking SkySurfing to learn or forget the voice", () => {
  for (const s of ["Apprends ma voix.", "apprends à reconnaître ma voix", "n'écoute que ma voix", "Ne réponds plus qu'à ma voix"]) assert.equal(voiceRequest(s), "learn", s);
  assert.equal(voiceRequest("Oublie ma voix"), "forget");
  for (const s of ["enregistre ma voix dans un fichier", "tu reconnais ma voix ou pas"]) assert.equal(voiceRequest(s), null, s);
});

test("names cut up or misheard in French are put right; ordinary words are left alone", () => {
  const names = ["LumiX", "Claude", "Claude Admin", "Claude Privé", "Claude Perso", "TextEdit", "InjectionIII", "Safari", "Messages", "Notes", "Pages", "Photos", "Mail", "Calendar", "Contacts"];
  const same: [string, string][] = [["Sky, ouvre texte et dit.", "Sky, ouvre TextEdit."], ["puis ouvre sa fari.", "puis ouvre Safari."], ["Va dans Cloud Admin et ouvre", "Va dans Claude Admin et ouvre"],
    ["ouvrir un club d'admin", "ouvrir Claude Admin"], ["Ouvre le clos de Prévit", "Ouvre Claude Privé"], ["ouvrir Claude Admain ?", "ouvrir Claude Admin ?"], ["je vais dans le clos Adil et", "je vais dans Claude Admin et"], ["dans clos de privé.", "dans Claude Privé."], ["ce qui existe sur GHub.", "ce qui existe sur GitHub."], ["le déploiement de Lumix sur Cloud Run", "le déploiement de LumiX sur Cloud Run"], ["Est-ce que Lumix est un bon nom ?", "Est-ce que LumiX est un bon nom ?"], ["une session de clause et demande", "une session de Claude et demande"]];
  for (const [a, b] of same) assert.equal(fixNames(a, names), b);
  for (const s of ["écris un message à Paul", "prends des notes sur la page", "la clause du contrat", "le texte est dit à voix haute", "ferme les photos de mon contact", "mon dossier est clos", "le club de tennis", "le club de sport", "Shopify et les shops", "une injection de code", "déploie sur Cloud Run"]) assert.equal(fixNames(s, names), s);
});

test("models are found where SkySurfing left them, and each missing part is named", async () => {
  const { earMissing, modelsIn } = await import("../src/voice/ear.ts");
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const dir = mkdtempSync("/tmp/skysurfing-models-");
  try {
    const nano = `${dir}/b/cohere-transcribe-2.0-nano`, who = `${dir}/b/speaker`;
    for (const d of [`${nano}/cohere_encoder_v3.mlmodelc`, `${nano}/cohere_decoder_cache_external_v5_int8.mlmodelc`, `${nano}/cohere_cross_kv.mlmodelc`, `${who}/wespeaker_v2.mlmodelc`, `${who}/pyannote_segmentation.mlmodelc`]) { mkdirSync(d, { recursive: true }); writeFileSync(`${d}/coremldata.bin`, "x"); }
    assert.match(earMissing([`${dir}/b`], "/bin/ls").join(), /transcription/, "vocab.json isn't there yet");
    writeFileSync(`${nano}/vocab.json`, "{}");
    assert.equal(modelsIn([`${dir}/a`, `${dir}/b`]), `${dir}/b`);
    assert.deepEqual(earMissing([`${dir}/a`, `${dir}/b`], "/bin/ls"), []);
    rmSync(`${who}/wespeaker_v2.mlmodelc/coremldata.bin`);
    assert.match(earMissing([`${dir}/b`], "/bin/ls").join(), /^le modèle qui reconnaît ta voix/);
    assert.match(earMissing([`${dir}/b`], `${dir}/none`).join(), /programme/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an order heard right once isn't lost to a worse hearing", async () => {
  const { bestHeard } = await import("../src/voice/hearing.ts"), { fastPlan } = await import("../src/commands/fastpath.ts");
  const best = (ear: string, ...others: string[]) => bestHeard(ear, others, (t) => !!fastPlan(t));
  assert.equal(best("Ouvre une autre.", "ouvre Notes"), "ouvre Notes");
  assert.equal(best("Besançon", "", "baisse le son"), "baisse le son");
  assert.equal(best("Besançon", "baisse le son", "monte le son"), "baisse le son", "the recording before the live words");
  assert.equal(best("Ouvre Safari et cherche un hôtel pas cher", "ouvre Safari"), "Ouvre Safari et cherche un hôtel pas cher", "only its beginning");
  assert.equal(best("Ouvre Safari", "ouvre Notes"), "Ouvre Safari", "two orders: the ear decides");
  assert.equal(best("Raconte-moi une histoire", "raconte une histoire"), "Raconte-moi une histoire");
});
