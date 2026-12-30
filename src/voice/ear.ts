// The second ear (native/ear): Cohere Transcribe 2.0 Nano writes down each recorded sentence, far better than Apple's live words in
// French and in English, and a voice print says who spoke. Both run on this Mac; the owner's print never leaves it.
// ponytail: this keeps other people from commanding SkySurfing by accident. A recording of the owner's voice would pass, so
// it is not a lock: payments and passwords stay off whoever speaks.
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { ROOT } from "../core/config.ts";
import { APP_MODE, writablePath } from "../core/paths.ts";
import { envWithout } from "../brain/providers/keys.ts";

const BINARY = APP_MODE ? path.join(ROOT, "..", "MacOS", "skyear") : path.join(ROOT, "bin", "skyear");
const PLACES = [writablePath("models"), path.join(homedir(), "Library", "Application Support", "SkySurfing", "models")]; // a checkout reads the app's
const compiled = (dir: string, names: string[]) => names.map((n) => path.join(dir, `${n}.mlmodelc`, "coremldata.bin")); // an interrupted copy lacks some
const PARTS: [string, string[]][] = [
  ["le modèle de transcription (cohere-transcribe-2.0-nano)", [...compiled("cohere-transcribe-2.0-nano", ["cohere_encoder_v3", "cohere_decoder_cache_external_v5_int8", "cohere_cross_kv"]), "cohere-transcribe-2.0-nano/vocab.json"]],
  ["le modèle qui reconnaît ta voix (speaker)", compiled("speaker", ["wespeaker_v2", "pyannote_segmentation"])],
];
const absent = (dir: string) => PARTS.filter(([, files]) => !files.every((f) => existsSync(path.join(dir, f)))).map(([name]) => name);
export const modelsIn = (places = PLACES) => places.find((d) => !absent(d).length) ?? places[0];
// What the ear lacks, in words for the user; nothing when it is complete.
export const earMissing = (places = PLACES, binary = BINARY): string[] => [...(existsSync(binary) ? [] : ["le programme d'écoute (skyear)"]), ...absent(modelsIn(places))];
export const earInstalled = () => !earMissing().length;
// Said when the ear isn't used, or null. A voice was learnt: nobody is obeyed until it can be checked.
export function voiceProblem(earOn: boolean, learnt: boolean, missing = earMissing()): string | null {
  if (earOn) return null;
  const why = missing.length ? `il manque ${missing.join(" et ")}` : "il ne sert qu'avec le français comme langue d'écoute";
  return learnt ? `Je ne peux pas reconnaître ta voix : ${why}. Par sécurité, je n'écoute personne en mains libres.`
    : `Module de voix absent : ${why}. J'utilise la reconnaissance d'Apple et j'obéis à tout le monde.`;
}

export type Heard = { text: string; voice: number[] };
export type Ear = { ready(): boolean; hear(wav: string): Promise<Heard | null>; stop(): void };
export function startEar(log: (m: string) => void, problem = log): Ear {
  let child: ChildProcess | null = null, ready = false, stopped = false, id = 0, crashes = 0;
  const waiting = new Map<number, (h: Heard | null) => void>();
  const drop = () => { ready = false; for (const f of waiting.values()) f(null); waiting.clear(); };
  const run = () => {
    const p = child = spawn(BINARY, [modelsIn()], { stdio: ["pipe", "pipe", "ignore"], env: envWithout() });
    p.on("error", drop); p.stdin!.on("error", () => {});
    p.on("exit", () => { drop(); if (!stopped && ++crashes <= 3) setTimeout(run, 1000).unref(); else if (!stopped) problem(`Le module de voix ne démarre pas. ${loadPrint() ? "Je ne peux plus reconnaître ta voix, alors je n'écoute personne en mains libres." : "J'utilise la reconnaissance d'Apple et j'obéis à tout le monde."}`); });
    createInterface({ input: p.stdout! }).on("line", (l) => {
      let e: { event?: string; error?: string; id?: number; text?: string; voice?: number[] };
      try { e = JSON.parse(l); } catch { return; }
      if (e.event === "ready") { ready = true; log("voices can be told apart"); return; } // its words come later: Apple's are used until then
      if (e.event === "words") { log("French ear ready (Cohere Transcribe, French and English, on this Mac)"); return; }
      if (e.event) { log(`French ear: ${e.error}`); return; }
      waiting.get(e.id!)?.({ text: e.text ?? "", voice: e.voice ?? [] }); waiting.delete(e.id!);
    });
  };
  run();
  process.on("exit", () => child?.kill());
  return {
    ready: () => ready,
    // Still starting: it is asked all the same, and answers as soon as it can.
    hear: (wav) => !child?.pid || child.exitCode !== null || child.signalCode !== null ? Promise.resolve(null) : new Promise((resolve) => {
      const n = ++id, timer = setTimeout(() => { waiting.delete(n); resolve(null); }, 4000);
      waiting.set(n, (h) => { clearTimeout(timer); resolve(h); });
      child!.stdin!.write(JSON.stringify({ id: n, wav }) + "\n");
    }),
    stop: () => { stopped = true; child?.kill(); },
  };
}

// For tuning on the owner's real voice: while this folder exists (made by hand, deleted afterwards), up to 30 of their
// requests are kept in it, on this Mac only.
const TRIALS = writablePath("essais");
export function keepTrial(wav: string, text: string, live: string) {
  try {
    const n = readdirSync(TRIALS).filter((f) => f.endsWith(".wav")).length;
    if (n >= 30) return;
    const to = path.join(TRIALS, String(n + 1).padStart(2, "0"));
    copyFileSync(wav, `${to}.wav`); writeFileSync(`${to}.json`, JSON.stringify({ text, live }), { mode: 0o600 }); chmodSync(`${to}.wav`, 0o600);
  } catch { /* no folder: nothing is kept */ }
}

// ---------- whose voice ----------
const FILE = writablePath("voice.json");
const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
export const alike = (a: number[], b: number[]) => a.length && a.length === b.length ? unit(a).reduce((s, x, i) => s + x * unit(b)[i], 0) : 0;
// Measured on French voices in a quiet room: the same person scores 0.68 or more from one second of speech, someone else 0.32 at
// most. In real use, another microphone or a short order brings the owner down to 0.44: SAME sits between the two.
// A word or two ("oui", "stop") says too little: it counts when the owner was recognised just before.
export const SAME = 0.38, SHORT_MS = 700, JUST_MS = 20_000;
const ALIKE = 0.5; // between the sentences a print is learnt from, all said in one go
// "Monte le son" in a noisy room is too little to score well, even for its owner: said just after them, a fair likeness is enough.
const BRIEF_MS = 1300, FAIR = 0.3;
// Said just after them, a long sentence passes a little lower too, still above anyone else's best (0.32).
// awaited: SkySurfing has just asked them something, and "oui" is all there is to say.
export const isOwner = (score: number, speechMs: number, sinceOwnerMs: number, awaited = false) => score >= SAME || (awaited && speechMs <= BRIEF_MS && score >= FAIR)
  || (sinceOwnerMs < JUST_MS && (speechMs < SHORT_MS || score >= (speechMs <= BRIEF_MS ? FAIR : 0.34)));
// One print from several sentences; those that don't sound like the rest (someone else, a noise) are left out.
export function printOf(voices: number[][]): number[] | null {
  const mean = (l: number[][]) => unit(l[0].map((_, i) => l.reduce((s, v) => s + unit(v)[i], 0)));
  // The largest group that sounds like one of them, not like their average: an average of two people resembles both.
  const same = voices.map((a) => voices.filter((b) => alike(a, b) >= ALIKE)).sort((a, b) => b.length - a.length)[0] ?? [];
  return same.length >= 3 && same.length >= voices.length * 0.8 ? mean(same) : null;
}
// The voice learnt, and the one to check: none when obeying only it is turned off (it stays learnt).
export const loadPrint = () => (process.env.SKY_ONLY_MY_VOICE === "0" ? null : learnt());
export function learnt(): number[] | null {
  try { const v = JSON.parse(readFileSync(FILE, "utf8")).voice; return Array.isArray(v) && v.length ? v : null; } catch { return null; }
}
export function savePrint(voice: number[]) { writeFileSync(FILE, JSON.stringify({ voice }), { mode: 0o600 }); chmodSync(FILE, 0o600); }
export const forgetPrint = () => rmSync(FILE, { force: true });
// "Apprends ma voix", "n'écoute que ma voix", "oublie ma voix".
export function voiceRequest(said: string): "learn" | "forget" | null {
  const t = said.toLowerCase().replace(/’/g, "'").replace(/[,.!?]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:tu peux )?(?:oublie|oublier|efface|supprime) ma voix$|^(?:écoute|réponds à) tout le monde$/.test(t)) return "forget";
  return /^(?:tu peux )?(?:apprends|apprend|apprendre|enregistre|mémorise|reconnais|reconnaître) (?:à reconnaître )?ma voix(?: seulement| uniquement)?$|^n'écoute (?:plus )?que ma voix$|^(?:ne )?réponds (?:plus )?qu'à ma voix$/.test(t) ? "learn" : null;
}
