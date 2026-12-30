// The rules DESIGN.md promises: readable colours in light and dark, a dot where the logo has it, honest examples.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Loaded by address: the window's files are typed by ui/tsconfig.json, not by this one.
const ui = (file: string) => import(new URL(`../ui/src/${file}`, import.meta.url).href);

const css = readFileSync("ui/src/tokens.css", "utf8");
const tokens = (part: string) => Object.fromEntries([...part.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
const [lightCss, darkCss] = css.split("@media (prefers-color-scheme: dark)");
const light = tokens(lightCss), dark = { ...light, ...tokens(darkCss) };
const luminance = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// text, 4.5:1; [what is read, what is behind it]. No words on sky-mid nor sky-low: the gradients keep them behind the surfer.
const TEXT = [
  ...["ground", "surface", "raised"].flatMap((bg) => ["ink", "muted", "ocean", "good", "bad"].map((fg) => [fg, bg])),
  ["on-ocean", "ocean"], ["on-ocean", "ocean-deep"], ["ink", "bad-wash"], ["ink", "warn-wash"], ["ground", "ink"], ["surface", "bad"],
  ["on-sky", "sky-high"], ["on-sky-soft", "sky-high"], ["on-sky", "on-sky-field"], ["on-sky-soft", "on-sky-field"], ["sky-high", "on-sky"], ["navy", "on-sky"], ["on-cloud-soft", "on-sky"],
];
// shapes one has to see (borders of fields, icons), 3:1
const SHAPES = [["control-line", "ground"], ["control-line", "surface"], ["bad", "bad-wash"], ["warn", "warn-wash"], ["on-sky-line", "on-sky-field"], ["navy", "on-sky"]];
for (const [name, palette] of [["light", light], ["dark", dark]] as const) test(`WCAG AA contrast, ${name}`, () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  for (const [pairs, least] of [[TEXT, 4.5], [SHAPES, 3]] as const) for (const [fg, bg] of pairs) {
    assert.ok(palette[fg] && palette[bg], `${fg} and ${bg} exist`);
    const r = contrast(palette[fg], palette[bg]);
    assert.ok(r >= least, `${fg} on ${bg}: ${r.toFixed(2)} < ${least}`);
  }
});

test("the app draws the dot where the logo has it, and each mood has its own way to stand or move", () => {
  const dot = readFileSync("ui/src/art.ts", "utf8").match(/x: ([\d.]+), y: ([\d.]+), r: ([\d.]+)/)!.slice(1).map(Number);
  const circle = readFileSync("native/brand/logo.svg", "utf8").match(/cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/)!.slice(1).map((n) => Number(n) / 1024);
  dot.forEach((n, i) => assert.ok(Math.abs(n - circle[i]) < 0.001, `${n} and ${circle[i]}`));
  const moves = readFileSync("ui/src/desktop.css", "utf8");
  for (const mood of ["idle", "listening", "thinking", "acting", "done", "error"]) assert.ok(moves.includes(`[data-mood=${mood}]`), mood);
});

test("the window opens on the page's own ground", () => {
  const swift = readFileSync("native/app/DesktopWindow.swift", "utf8");
  for (const { ground } of [light, dark]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
    assert.ok(swift.includes(`srgbRed: ${r} / 255, green: ${g} / 255, blue: ${b} / 255`), ground);
  }
});

test("each problem says what to do, the gravest first", async () => {
  const { issues, brainIssue } = await ui("desktop/issues.ts");
  const facts = (over: object) => ({ engine: "ready", values: {}, get: () => "", permissions: { accessibility: "granted", microphone: "granted", speech: "granted", screen: "unasked" }, ...over });
  assert.deepEqual(issues(facts({})), [], "a healthy Mac has nothing to fix");
  assert.deepEqual(issues(facts({ permissions: { accessibility: "granted", microphone: "granted", speech: "granted", screen: "unasked", apps: "unasked", files: "granted" } })).map((i: { id: string }) => i.id), ["early"], "macOS's other questions come before the orders, not in the middle of one");
  const all = issues(facts({ engine: "failed", permissions: { accessibility: "unasked", microphone: "denied", speech: "granted", screen: "unasked" } }));
  assert.deepEqual(all.map((i: { id: string }) => i.id), ["engine", "accessibility", "microphone"]);
  for (const i of all) assert.ok(i.help && i.fixes.length, i.id);
  // An account that is signed in but can't answer.
  for (const b of ["credit", "auth", "network", "model", "busy"]) for (const id of ["anthropic", "openai"]) { const i = brainIssue(b, id, id); assert.ok(i.help && i.fixes.some((f: { do: string }) => f.do === "check"), `${id} ${b}`); }
  for (const b of [undefined, "ok", "asking"]) assert.equal(brainIssue(b, "anthropic", "Claude"), null);
});
