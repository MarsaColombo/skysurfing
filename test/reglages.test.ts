// The settings window, the engine and the inventory say the same thing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { SETTINGS as ENGINE } from "../src/core/settings.ts";
import { DEFAULTS, matches, problem, SECTIONS, SETTINGS } from "../ui/src/desktop/schema.ts";
import { HIDDEN, inventory, inventoryEn } from "../scripts/reglages-doc.ts";

const find = (key: string) => SETTINGS.find((s) => s.key === key)!;
test("every engine setting is in the window, with values the engine accepts", () => {
  assert.deepEqual(SETTINGS.map((s) => s.key).sort(), Object.keys(ENGINE).sort());
  for (const s of SETTINGS) {
    for (const v of [...(s.options ?? []).map((o) => o.v), s.def, ...(s.kind === "toggle" ? ["0", "1"] : [])]) if (v !== "") assert.equal(ENGINE[s.key].check(v), null, `${s.key}=${v}`);
    if (s.kind === "number") for (const n of [s.min!, s.max!]) assert.equal(ENGINE[s.key].check(String(n * (s.per ?? 1))), null, `${s.key} bound ${n}`);
    for (const t of [s.label, s.help]) assert.ok(t.fr && t.en, `${s.key} in both languages`);
  }
});
test("a value the engine would refuse never leaves the window", () => {
  for (const [key, bad] of [["SKY_BUDGET_DAY_USD", "-1"], ["SKY_BUDGET_DAY_USD", "beaucoup"], ["SKY_SILENCE_MS", "50"], ["SKY_SILENCE_MS", "3.5"], ["SKY_OLLAMA_URL", "localhost"], ["SKY_PRICES", "{"], ["SKY_CUSTOM_FAST", "claude"]]) assert.ok(problem(find(key), bad), `${key}=${bad}`);
  for (const [key, good] of [["SKY_BUDGET_DAY_USD", ""], ["SKY_BUDGET_DAY_USD", "0.25"], ["SKY_AWAKE_MS", "5"], ["SKY_CUSTOM_FAST", "ollama:qwen3:1.7b, groq:openai/gpt-oss-120b"]]) assert.equal(problem(find(key), good), null, `${key}=${good}`);
});
test("the search finds a setting by everyday words, accents or not", () => {
  const found = (q: string) => SETTINGS.filter((s) => matches(s, q)).map((s) => s.key);
  assert.ok(found("budget").includes("SKY_BUDGET_DAY_USD")); assert.ok(found("mot d'appel").includes("SKY_MODE")); assert.ok(found("cle api").includes("SKY_CLOUD_PROVIDER")); assert.deepEqual(found("zzz"), []);
  const pages = (q: string) => SECTIONS.filter((s) => matches({ ...s, key: "", section: "voice", kind: "text", def: "" }, q)).map((s) => s.id);
  assert.deepEqual(pages("micro"), ["voice", "permissions"]); assert.deepEqual(pages("cle api"), ["brain"]); assert.deepEqual(pages("licence"), ["app"]);
});
test("the inventory covers every SKY_ variable read by the code, and is up to date", () => {
  const files = (dir: string, ext: RegExp): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "ear" ? [] : files(path.join(dir, e.name), ext)) : ext.test(e.name) ? [path.join(dir, e.name)] : []);
  const read = new Set([...files("src", /\.ts$/), ...files("native", /\.swift$/)].flatMap((f) => readFileSync(f, "utf8").match(/\bSKY_[A-Z_]*[A-Z]\b/g) ?? []));
  const known = (k: string) => k in DEFAULTS || k in HIDDEN || [...Object.keys(DEFAULTS)].some((d) => d.startsWith(`${k}_`)); // `${prefix}_FAST_MODEL`
  assert.deepEqual([...read].filter((k) => !known(k)), []);
  assert.equal(readFileSync("docs/fr/reglages.md", "utf8"), inventory(), "run: node scripts/reglages-doc.ts");
  assert.equal(readFileSync("docs/settings.md", "utf8"), inventoryEn(), "run: node scripts/reglages-doc.ts");
});
