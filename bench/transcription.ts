// How well spoken French orders are written down: Apple and the ear (bin/skyear) on the Mac's own voices, clean and with noise,
// through the real listener (bin/voicelab), alone and together. Free, offline, nothing is controlled.
//   node bench/transcription.ts [--voix Thomas,Jacques] [--oreille bin/skyear] [--modeles dossier]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
process.env.SKY_LOCALE = "fr-FR";
const { fastPlan } = await import("../src/commands/fastpath.ts");
const { bestHeard } = await import("../src/voice/hearing.ts"), { ORDRES_DITS } = await import("../src/commands/french.ts");
const { fixNames } = await import("../src/commands/names.ts"), { installedApps } = await import("../src/commands/names.ts");
const { values: opt } = parseArgs({ options: { oreille: { type: "string", default: "bin/skyear" }, modeles: { type: "string", default: path.join(homedir(), "Library/Application Support/SkySurfing/models") }, voix: { type: "string", default: "Thomas,Amélie,Jacques,Eddy (Français (France)),Flo (Français (France)),Reed (Français (Canada))" } } });
const VOIX = opt.voix!.split(",");
const DITS = ["Ouvre Safari", "Ouvre Notes", "Monte le son", "Baisse le son", "Coupe le son", "Encore un peu plus fort", "Mets le mode sombre", "Mets le mode clair", "Va sur YouTube", "Va sur GitHub", "Ferme cet onglet",
  "Ouvre un nouvel onglet", "Descends", "Remonte tout en haut", "Reviens en arrière", "Recharge la page", "Mets le son à trente", "Ouvre Calendrier puis coupe le son", "Ouvre une nouvelle session dans Claude", "Cherche un vol pour Cotonou sur Google",
  "Ouvre TextEdit et écris bonjour à tous", "Est-ce que tu peux remettre le volume s'il te plaît", "Résume cette page en trois phrases", "Réponds à Julie que je serai en retard de dix minutes"];
const R = 16000, dir = mkdtempSync("/tmp/sky-asr-");
let n = 0;
const lire = (f: string) => { const b = readFileSync(f), at = b.indexOf("data") + 8; return Float32Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2) / 32768); };
function ecrire(x: Float32Array) {
  const f = path.join(dir, `${n++}.wav`), b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); writeFileSync(f, b); return f;
}
// A room: the voice far from the microphone (quieter), over a steady hiss 14 dB below it.
let graine = 1; const hasard = () => ((graine = (graine * 16807) % 2147483647) / 2147483647) * 2 - 1;
const piece = (x: Float32Array) => { const e = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length); return x.map((v) => 0.12 * (v + hasard() * e * 0.35)); };

// ---------- the real listener, on a file ----------
// What is said most, given to Apple's recogniser with the apps' names: it hears far better what it expects.
const NOMS = ["Sky", "SkySurfing", "Cowork", ...installedApps().filter((x) => !/^(com\.|\.)/.test(x))];
type Dit = { voix: string; lieu: string; dit: string; wav: string; live: string; apple: string };
async function ecouter(voix: string, lieu: string, sons: Float32Array[], indices: string[]): Promise<Dit[]> {
  const out = mkdtempSync(path.join(dir, "e-")), hints = path.join(out, "h.txt"); writeFileSync(hints, [...new Set(indices)].slice(0, 100).join("\n"));
  const silence = new Float32Array(R * 1.6), total = [silence, ...sons.flatMap((x) => [x, silence])], tout = new Float32Array(total.reduce((k, x) => k + x.length, 0));
  let at = 0; for (const x of total) { tout.set(x, at); at += x.length; }
  const lab = spawn("bin/voicelab", ["--file", ecrire(tout), "--out", out, "--locales", "fr-FR", "--hints", hints], { stdio: ["pipe", "pipe", "ignore"] }), dits: Dit[] = [];
  createInterface({ input: lab.stdout! }).on("line", (l) => { const e = JSON.parse(l); if (e.event === "utterance") dits.push({ voix, lieu, dit: "", wav: e.file, live: e.live ?? "", apple: e.results?.["fr-FR"]?.text ?? "" }); if (e.event === "done") lab.kill(); });
  await new Promise((r) => lab.on("exit", r));
  if (dits.length !== sons.length) console.log(`${voix} ${lieu} : ${dits.length} phrases entendues sur ${sons.length}, alignées au plus proche`);
  // In order; a sentence the listener missed or cut is matched to the nearest words.
  const cout = (d: Dit, dit: string) => Math.min(ecart(mots(dit), mots(d.apple)), ecart(mots(dit), mots(d.live))) / mots(dit).length;
  const m: { c: number; via: number[] }[][] = [DITS.concat("").map(() => ({ c: 0, via: [] }))]; // m[i][j]: the first i heard, among the first j said
  dits.forEach((d, i) => { m.push([{ c: Infinity, via: [] }]); DITS.forEach((dit, j) => { const pris = { c: m[i][j].c + cout(d, dit), via: [...m[i][j].via, j] }, saute = m[i + 1][j]; m[i + 1].push(pris.c < saute.c ? pris : saute); }); });
  m[dits.length][DITS.length].via.forEach((j, i) => { dits[i].dit = DITS[j]; });
  return dits;
}
function oreille(bin: string, modeles: string) {
  const p = spawn(bin, [modeles], { stdio: ["pipe", "pipe", "ignore"] }), attente = new Map<number, (r: any) => void>(); let pret!: () => void; const debut = new Promise<void>((r) => { pret = r; });
  createInterface({ input: p.stdout! }).on("line", (l) => { const e = JSON.parse(l); if (e.event === "words") pret(); else attente.get(e.id)?.(e); });
  return { debut, stop: () => p.kill(), entendre: (wav: string) => new Promise<{ text: string; ms: number }>((r) => { const id = ++n; attente.set(id, r); p.stdin!.write(JSON.stringify({ id, wav }) + "\n"); }) };
}
const mots = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b30\b/g, "trente").replace(/\b10\b/g, "dix").replace(/\b3\b/g, "trois").split(/[^a-z0-9]+/).filter(Boolean);
function ecart(a: string[], b: string[]) { let d = [0, ...b.map((_, j) => j + 1)], g: number; for (let i = 1; i <= a.length; i++) { g = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const h = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, g + (a[i - 1] === b[j - 1] ? 0 : 1)); g = h; } } return d[b.length]; }
const noms = installedApps(), fix = (t: string) => fixNames(t, noms), connu = (t: string) => !!fastPlan(t), plan = (t: string) => JSON.stringify(fastPlan(t)?.steps ?? null);
const juste = (dit: string, lu: string) => (connu(dit) ? plan(dit) === plan(lu) : ecart(mots(dit), mots(lu)) <= 1);

const oreilles = [["Cohere", oreille(opt.oreille!, opt.modeles!)]] as [string, ReturnType<typeof oreille>][];
await Promise.all(oreilles.map(([, o]) => o.debut));
const sons = VOIX.map((v) => DITS.map((dit) => { const f = path.join(dir, "dit.wav"); execFileSync("say", ["-v", v, "-o", f, "--file-format=WAVE", `--data-format=LEI16@${R}`, dit]); return lire(f); }));
for (const [titre, indices] of [["ordres et noms", [...ORDRES_DITS, ...NOMS]]] as const) {
  const dits: Dit[] = [], taches = VOIX.flatMap((v, i) => [["net", (x: Float32Array) => x], ["pièce", piece]].map(([lieu, f]) => () => ecouter(v, lieu as string, sons[i].map(f as (x: Float32Array) => Float32Array), [...indices])));
  await Promise.all([0, 1, 2, 3].map(async () => { for (let t; (t = taches.shift()); ) dits.push(...await t()); }));
  const total = new Map<string, { n: number; ok: number; faux: number }>(), rates: string[] = [];
  for (const d of dits) {
    const lus = new Map<string, string>([["Apple en direct", fix(d.live)], ["Apple à la fin", fix(d.apple)]]);
    for (const [nom, o] of oreilles) lus.set(nom, fix((await o.entendre(d.wav)).text));
    const c = lus.get("Cohere")!, a = lus.get("Apple à la fin")!, l = lus.get("Apple en direct")!;
    lus.set("SkySurfing (les trois)", c ? bestHeard(c, [a, l], connu) : a || l);
    for (const [nom, lu] of lus) { const k = `${d.lieu.padEnd(6)} ${nom}`, t = total.get(k) ?? { n: 0, ok: 0, faux: 0 }, ok = juste(d.dit, lu); t.n++; t.ok += +ok; t.faux += +(!ok && connu(lu)); total.set(k, t); if (!ok) rates.push(`${k} | ${d.voix.split(" ")[0]} | ${d.dit} → ${lu}`); }
  }
  console.log(`\nApple connaît : ${titre}`);
  for (const [k, t] of [...total].sort()) console.log(k.padEnd(54), `justes ${String(t.ok).padStart(3)}/${t.n}`, ` un autre ordre fait : ${t.faux}`);
  const f = path.join(dir, `rates-${titre.replace(/ /g, "-")}.txt`); writeFileSync(f, rates.join("\n")); console.log("détail :", f);
}
for (const [, o] of oreilles) o.stop();
process.exit(0);
