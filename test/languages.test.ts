// Languages other than French and English: yes, no, stop, the language of the answer, and the voice that reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { otherLanguage, plainWord } from "../src/commands/languages.ts";
import { spokenAnswer } from "../src/safety/safety.ts";
import { languageOf } from "../src/brain/agent.ts";
import { bestVoice, systemVoiceIsChosen, wakeCommand } from "../src/voice/voice.ts";

test("yes, no and stop in the language spoken, only when said alone", () => {
  for (const [locale, yes, no, stop] of [["es-ES", "Sí.", "no", "¡Para!"], ["de-DE", "Ja", "Nein!", "Sky, stopp"], ["ja-JP", "はい", "いいえ。", "止めて"], ["ar-SA", "نعم", "لا", "توقف"], ["zh_CN", "好的", "不要", "停止"], ["hi-IN", "हाँ", "नहीं", "रुको"], ["yue-CN", "係", "不", "停"]] as const) {
    if (locale !== "yue-CN") assert.equal(spokenAnswer(plainWord(yes, locale)).answer, "yes", locale);
    assert.equal(spokenAnswer(plainWord(no, locale)).answer, "no", locale);
    assert.equal(plainWord(stop, locale), "stop", locale);
  }
  for (const s of ["sí, pero espera", "para la música", "no borres nada"]) assert.equal(plainWord(s, "es-ES"), s); // more than a yes, a no or a stop
  assert.equal(plainWord("para", "fr-FR"), "para");
});

test("called by its name in other scripts", () => {
  const was = process.env.SKY_LOCALE;
  try {
    for (const [l, said, order] of [["ja-JP", "スカイSafariを開いて", "Safariを開いて"], ["zh-CN", "Sky打开Safari", "打开Safari"], ["ru-RU", "Skype открой Safari", "открой Safari"], ["ko-KR", "스카이 사파리 열어", "사파리 열어"], ["de-DE", "Sky, öffne Safari", "öffne Safari"]]) { process.env.SKY_LOCALE = l; assert.equal(wakeCommand(said), order, l); }
    process.env.SKY_LOCALE = "de-DE"; assert.equal(wakeCommand("Skyline von Berlin"), null);
    process.env.SKY_LOCALE = "fr-FR"; assert.equal(wakeCommand("スカイ"), null);
  } finally { if (was === undefined) delete process.env.SKY_LOCALE; else process.env.SKY_LOCALE = was; }
});

test("the answer follows the language spoken", () => {
  assert.deepEqual(["fr-FR", "en-GB", "es-ES", "pt-BR", "fi-FI"].map((l) => otherLanguage(l)), [undefined, undefined, "European Spanish", "Brazilian Portuguese", "Finnish (Finland)"]);
  const was = process.env.SKY_LOCALE;
  try {
    process.env.SKY_LOCALE = "es-ES"; assert.equal(languageOf("abre la nota de la reunión"), undefined, "Spanish isn't taken for French");
    process.env.SKY_LOCALE = "fr-FR"; assert.equal(languageOf("ouvre la note de la réunion"), "French");
  } finally { if (was === undefined) delete process.env.SKY_LOCALE; else process.env.SKY_LOCALE = was; }
});

test("a voice of that language reads the answer", () => {
  const list = "Eddy (Español (España)) es_ES    # Hola\nMónica              es_ES    # Hola\nPaulina             es_MX    # Hola\nThomas              fr_FR    # Bonjour\nKyoko               ja_JP    # こんにちは\n";
  assert.equal(bestVoice(list, "es_ES"), "Mónica");
  assert.equal(bestVoice(list + "Marisol (Premium)   es_ES    # Hola\n", "es_ES"), "Marisol (Premium)");
  assert.equal(bestVoice(list, "es_419"), "Mónica");
  assert.equal(bestVoice(list, "ja_JP"), "Kyoko");
  assert.equal(bestVoice(list, "fi_FI"), "", "the system voice when there is none");
  assert.equal(systemVoiceIsChosen('{ boundLanguage = es; voiceId = "com.apple.voice.premium.es-ES.X"; }', "es"), true);
});
