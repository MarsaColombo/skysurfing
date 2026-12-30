// Names spelled in two languages: nothing compiles them together, so a rename on one side alone goes unnoticed.
import test from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { keyAccount, SERVICE } from "../src/brain/providers/keys.ts";

const read = (...globs: string[]) => globSync(globs).map((f) => readFileSync(f, "utf8")).join("\n");
const all = (text: string, re: RegExp) => new Set([...text.matchAll(re)].map((m) => m[1]));
const swift = read("native/**/*.swift"), page = read("ui/src/desktop/*.ts", "ui/src/desktop/*.tsx");

test("the settings window and its page use the same channel", () => {
  const names = new Set([...all(swift, /WeakScriptHandler\(self\), name: "(\w+)"/g), ...all(swift, /messageHandlers\.(\w+)\.postMessage/g), ...all(swift, /removeScriptMessageHandler\(forName: "(\w+)"/g), ...all(page, /messageHandlers!?\??\.(\w+)/g)]);
  assert.deepEqual([...names], ["sky"]);
});

test("every action the page asks for exists in the app", () => {
  const app = readFileSync("native/app/DesktopWindow.swift", "utf8"), known = all(app, /case "(\w+)": /g), asked = all(page, /\bsend\("(\w+)"/g);
  assert.ok(asked.size > 5);
  assert.deepEqual([...asked].filter((a) => !known.has(a)), []);
});

test("every event the engine waits for is sent by the native side", () => {
  const waited = all(read("src/**/*.ts"), /native\.on\("(\w+)"/g);
  assert.deepEqual([...waited].filter((e) => e !== "exit" && !swift.includes(`"${e}"`)), []);
});

test("the app and the engine look for the key in the same place", () => {
  assert.deepEqual(readFileSync("native/app/Keychain.swift", "utf8").match(/"-s", "([^"]+)", "-a", "([^"]+)"/)?.slice(1), [SERVICE, keyAccount("anthropic")]);
});

test("the shipped pages can load nothing from the network", () => {
  for (const f of ["native/desktop.html", "native/overlay.html", "native/canvas.html"]) assert.match(readFileSync(f, "utf8"), /Content-Security-Policy" content="default-src 'none'/, f);
});
