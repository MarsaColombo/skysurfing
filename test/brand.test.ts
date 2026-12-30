import { test } from "node:test";
import assert from "node:assert/strict";
import { islandText } from "../src/core/brand.ts";
import { speechFailure } from "../src/voice/listen.ts";

test("the island speaks French to a French user, and never touches the user's own words", () => {
  const fr = (t: string, state = "done") => islandText(t, state, "fr-FR");
  assert.equal(fr("Open Safari and Notes"), "Ouvrir Safari et Notes");
  assert.equal(fr("Open Safari · Press cmd+t", "fast"), "Ouvrir Safari · Appuyer sur cmd+t");
  assert.equal(fr("Mute (already like that)"), "Son coupé (c'était déjà le cas)");
  assert.equal(fr("Something went wrong. SkySurfing stopped this command.", "error"), "Un problème est survenu : SkySurfing a arrêté cet ordre.");
  for (const t of ["That needs an AI model. Choose one in Settings, Brain.", "That needs a model: run npm run setup (Ollama is free), or ask in the Claude or ChatGPT app",
    "That needs a reasoning model, and none is configured. Run npm run setup"]) assert.match(fr(t, "error"), /^Il faut un modèle d'IA/);
  // overlay.tsx looks for these in English to choose what it draws
  for (const [t, state] of [["Listening… release Option droite to send", "listening"], ["Answer: yes or no…", "listening"], ["Splitting into 2 helpers", "agent"]]) assert.equal(fr(t, state), t);
  assert.equal(fr("Open SkySurfing", "listening"), "Open SkySurfing");
  assert.equal(fr("Open SkySurfing", "command"), "Open SkySurfing");
  assert.match(fr(speechFailure(5e8), "error"), /^Disque plein/);
  assert.match(fr(speechFailure(9e9), "error"), /^La reconnaissance vocale d'Apple ne répond pas/);
  assert.equal(fr("Il fait 28 degrés.\nBeau temps."), "Il fait 28 degrés.\nBeau temps.");
  assert.equal(islandText("Open Safari", "done", "en-US"), "Open Safari");
});
