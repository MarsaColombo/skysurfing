// The Mac's own actions: which files they may touch, what they do to them, the phrases that need no model, the sandbox.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { ACTIONS, freeName, runMac, type MacArgs } from "../src/mac/actions.ts";
import { KEYS_OF_MAC } from "../src/mac/catalog.ts";
import { paneFor } from "../src/mac/panes.ts";
import { HOME, placeProblem, resolvePlace } from "../src/mac/places.ts";
import { runCommand, terminalVerdict } from "../src/mac/terminal.ts";
import { macOrder, minutes, moment } from "../src/commands/mac-orders.ts";
import { fastPlan } from "../src/commands/fastpath.ts";
import { executePlan } from "../src/commands/fastrun.ts";

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "sky-mac-")));
after(() => rmSync(dir, { recursive: true, force: true }));
const calls: string[] = [];
const native = { call: async (cmd: string, args: Record<string, unknown> = {}) => { calls.push(`${cmd} ${JSON.stringify(args)}`); return { id: 0, ok: true, ms: 0 }; } };
// "en arrière-plan": the tests don't bring the Finder forward.
const run = (name: string, args: MacArgs = {}, said = "en arrière-plan", ask?: (q: string) => Promise<string>) => runMac(name, args, { native, said, ask });

test("les clés, le trousseau et les dossiers de macOS ne se touchent pas", () => {
  for (const p of ["~/.ssh/id_ed25519", "~/Library/Keychains/x", "~/.aws/credentials", "Documents/projet/.env", "~/Library/Messages/chat.db"]) assert.ok(placeProblem(resolvePlace(p), "read"), p);
  for (const p of ["~", "~/Library/Preferences/x", "/System/Library", "/etc/hosts", "~/.zshrc"]) assert.ok(placeProblem(resolvePlace(p), "change"), p);
  assert.ok(placeProblem(resolvePlace("Bureau"), "trash"));
  assert.equal(placeProblem(resolvePlace("Bureau/x.pdf"), "trash"), null);
  assert.equal(resolvePlace("Téléchargements/a.pdf"), path.join(HOME, "Downloads/a.pdf"));
  assert.equal(resolvePlace("~/Documents/../.ssh"), path.join(HOME, ".ssh"));
});

test("créer, renommer, déplacer, copier, compresser, annuler, sans jamais écraser", async () => {
  const f = path.join(dir, "note.txt");
  assert.equal((await run("new_file", { path: f, text: "bonjour" })).ok, true);
  assert.equal((await run("new_file", { path: f, text: "autre" })).ok, true);
  assert.equal(readFileSync(f, "utf8"), "bonjour");
  assert.equal(readFileSync(path.join(dir, "note 2.txt"), "utf8"), "autre");
  assert.equal((await run("rename", { path: f, name: "lettre" })).ok, true);
  assert.ok(existsSync(path.join(dir, "lettre.txt")));
  assert.equal((await run("move", { path: path.join(dir, "lettre.txt"), to: path.join(dir, "Rangé") })).moved, 1);
  assert.ok(existsSync(path.join(dir, "Rangé/lettre.txt")));
  await run("undo_files"); assert.ok(existsSync(path.join(dir, "lettre.txt")));
  await run("undo_files"); assert.ok(existsSync(f));
  assert.equal((await run("copy", { path: f, to: path.join(dir, "Copies") })).ok, true);
  assert.equal((await run("zip", { path: path.join(dir, "Copies") })).ok, true);
  assert.equal((await run("unzip", { path: path.join(dir, "Copies.zip") })).ok, true);
  assert.equal((await run("read_file", { path: f })).text, "bonjour");
  assert.equal(freeName(f), path.join(dir, "note 3.txt"));
});

test("ranger un dossier, puis revenir en arrière", async () => {
  const p = path.join(dir, "bazar"); mkdirSync(p);
  for (const n of ["a.png", "b.pdf", "c.zip", "d.inconnu"]) writeFileSync(path.join(p, n), "x");
  assert.equal((await run("tidy", { path: p })).moved, 3);
  assert.ok(existsSync(path.join(p, "Images/a.png")) && existsSync(path.join(p, "d.inconnu")));
  await run("undo_files");
  assert.deepEqual(readdirSync(p).filter((n) => n.includes(".")).sort(), ["a.png", "b.pdf", "c.zip", "d.inconnu"]);
});

test("ce qui détruit ou arrête demande un oui, sauf si tu l'as dit", async () => {
  const f = path.join(dir, "a-garder.txt"); writeFileSync(f, "x");
  assert.equal((await run("trash", { path: f }, "lis cette page")).safety, "blocked");
  assert.equal((await run("trash", { path: f }, "lis cette page", async () => "Non")).ok, false);
  assert.ok(existsSync(f));
  for (const name of ["restart", "shut_down", "log_out", "empty_trash", "force_quit", "run_shortcut", "clipboard"]) assert.equal((await run(name, { app: "X", name: "X" }, "")).safety, "blocked", name);
  assert.ok(ACTIONS.trash.asks!.test("supprime ce fichier") && ACTIONS.restart.asks!.test("redémarre le Mac"));
  assert.match((await run("trash", {}, "supprime")).error!, /fichiers|files/i);
});

test("un programme ne s'ouvre pas comme un document", async () => {
  const f = path.join(dir, "piège.command"); writeFileSync(f, "echo x");
  assert.equal((await run("open_file", { path: f })).ok, false);
});

test("les durées et les dates dites", () => {
  assert.deepEqual(["cinq minutes", "1 h 30", "une demi-heure", "2 minutes 30", "une heure et demie", "90 secondes"].map(minutes), [5, 90, 30, 2.5, 90, 1.5]);
  const now = new Date(2026, 11, 30, 11, 0);
  assert.equal(moment("dans 10 minutes", now), "2026-12-30T11:10:00");
  assert.equal(moment("demain à 18h30", now), "2026-12-31T18:30:00");
  assert.equal(moment("à 9h", now), "2026-12-31T09:00:00");
  assert.equal(moment("vendredi", now), "2027-01-01T09:00:00");
});

test("les phrases du Mac, sans modèle", () => {
  const cases: [string, string, MacArgs?][] = [
    ["Lance un minuteur de cinq minutes", "timer", { value: 5 }], ["set a timer for 10 minutes", "timer", { value: 10 }], ["Coupe le Wi-Fi", "wifi", { on: false }], ["Allume le Bluetooth.", "bluetooth", { on: true }],
    ["Verrouille le Mac", "lock"], ["Éteins l'écran", "sleep_screen"], ["Mets la luminosité à 40 %", "brightness", { value: 40 }], ["Baisse un peu la luminosité", "brightness", { change: -12 }], ["Vide la corbeille", "empty_trash"],
    ["Range mon bureau", "tidy", { path: "bureau" }], ["Crée un dossier Factures sur le bureau", "new_folder", { path: "bureau/Factures" }], ["Ouvre les réglages du son", "settings", { name: "son" }], ["Il est quelle heure ?", "date"],
    ["Mets la fenêtre à gauche", "window", { place: "left" }], ["Ouvre mes téléchargements", "open_file", { path: "téléchargements" }], ["Cherche le fichier budget", "find_files", { query: "budget", on: true }], ["Lance le raccourci Matin", "run_shortcut", { name: "Matin" }],
    ["Combien de place il me reste", "disk"], ["Sky, enregistre l'écran", "record_screen"], ["annule le rangement", "undo_files"],
  ];
  for (const [said, action, args] of cases) { const s = fastPlan(said)?.steps[0]; assert.equal(s?.cmd, "mac", said); assert.equal(s?.args?.action, action, said); if (args) assert.deepEqual(s?.args?.with, args, said); }
  const r = fastPlan("Rappelle-moi dans dix minutes d'appeler Paul")!.steps[0].args as { action: string; with: MacArgs };
  assert.equal(r.action, "reminder"); assert.equal(r.with.text, "appeler Paul");
  for (const said of ["éteins la lumière", "crée un dossier de presse sur le climat et envoie-le", "range ta chambre", "ouvre les réglages de Notes", "coupe le son", "mets la musique en pause", "mets le son à 40"]) assert.notEqual(macOrder(said)?.steps[0].cmd, "mac", said);
});

test("deux ordres à la suite, mais jamais un redémarrage au milieu", () => {
  assert.deepEqual(fastPlan("Baisse la luminosité et lance un minuteur de 5 minutes")?.steps.map((s) => s.args?.action), ["brightness", "timer"]);
  assert.equal(fastPlan("Redémarre le Mac et ouvre Notes"), null);
});

test("ce qui a été demandé passe devant, sauf en arrière-plan", async () => {
  const go = async (said: string) => { calls.length = 0; await executePlan({ label: "x", steps: [{ cmd: "key", args: { combo: "pagedown", app: "Safari" } }] }, { native, focus: { ensure: async () => ({ ok: true }) }, t0: 0, userCommand: said, dry: false } as never); return calls.some((c) => c.startsWith("present")); };
  assert.equal(await go("descends dans Safari"), true);
  assert.equal(await go("descends dans Safari en arrière-plan"), false);
});

test("terminal : regarder est libre, modifier et Internet se demandent, l'administrateur jamais", () => {
  process.env.SKY_TERMINAL = "full";
  assert.equal(terminalVerdict("ls -la", false, false, ""), null);
  assert.equal(terminalVerdict("git commit -am x", true, false, "fais un commit git"), null);
  assert.equal(terminalVerdict("touch a", true, false, "lis la page"), "ask");
  assert.equal(terminalVerdict("git push", true, true, "git push"), "ask");
  assert.equal(terminalVerdict("curl https://x.fr", false, true, "lance la commande"), "ask");
  assert.ok((terminalVerdict("sudo ls", false, false, "terminal") as { refuse: string }).refuse);
  assert.ok((terminalVerdict("echo a && sudo ls", false, false, "terminal") as { refuse: string }).refuse);
  process.env.SKY_TERMINAL = "read";
  assert.ok((terminalVerdict("touch a", true, false, "terminal") as { refuse: string }).refuse);
  delete process.env.SKY_TERMINAL;
});

test("le bac à sable tient, quoi que dise la commande", { skip: process.platform !== "darwin" }, async () => {
  const f = path.join(dir, "sandbox.txt");
  assert.match((await runCommand("echo $((6*7)); wc -l < /etc/shells")).output, /^42/);
  for (const c of [`echo x > ${JSON.stringify(f)}`, "ls ~/.ssh", "ls ~/Library/Keychains", "curl -sS -m 3 https://example.com", "open -a Calculator", "osascript -e 'return 1'", "defaults write dev.skysurfing.essai a 1", "pbpaste", "security list-keychains", "launchctl list", "cat ~/Library/Messages/chat.db"])
    assert.equal((await runCommand(c)).ok, false, c);
  assert.ok(!existsSync(f));
  assert.equal((await runCommand(`echo x > ${JSON.stringify(f)}`, { change: true })).ok, true);
  assert.equal((await runCommand("echo x > ~/.sky-essai", { change: true })).ok, false);
  assert.equal((await runCommand("echo x > ~/Library/LaunchAgents/sky-essai.plist", { change: true })).ok, false);
  assert.equal((await runCommand("curl -sS -m 3 https://example.com", { change: true })).ok, false);
  const slow = await runCommand("sleep 20 | cat", { timeoutMs: 300 });
  assert.ok(!slow.ok && slow.ms < 3000);
});

test("les réglages se retrouvent par leur nom, et la liste des raccourcis est entière", () => {
  assert.equal(paneFor("du son")?.en, "Sound"); assert.equal(paneFor("l'imprimante")?.en, "Printers & Scanners"); assert.equal(paneFor("la confidentialité")?.en, "Privacy & Security"); assert.equal(paneFor("Notes"), null);
  assert.ok(KEYS_OF_MAC.length > 60 && KEYS_OF_MAC.every((k) => k.length === 2 && k[1]));
});
