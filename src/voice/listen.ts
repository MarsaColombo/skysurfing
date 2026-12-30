// Hands-free listening (SKY_MODE always or wake): bin/voicelab finds each sentence from the microphone's audio,
// Apple's on-device recogniser writes it down, src/voice/hearing.ts corrects near misses against SkySurfing's commands and asks
// whisper.cpp only when the words aren't a command. A sentence that is already a complete command ends after a short
// pause; one that stops mid-phrase ("can you open the…") gets longer. Push-to-talk keeps skyd's own listener.
// Recordings are temporary files, deleted as soon as they're transcribed (except keepTrial's, in ear.ts).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import path from "node:path";
import { ROOT } from "../core/config.ts";
import { keepTrial, loadPrint, startEar, voiceProblem, type Ear } from "./ear.ts";
import { choose, completeNow, endpointMs, bestHeard, fuller } from "./hearing.ts";
import { APP_MODE } from "../core/paths.ts";
import { envWithout } from "../brain/providers/keys.ts";
import { QUIET, speak, wakeCommand, withName } from "./voice.ts";
import { fastPlan } from "../commands/fastpath.ts";
import { startWhisper, transcribe, whisperBinary, WHISPER_MODEL } from "./whisper.ts";

// SkySurfing.app keeps it next to its own executable (Contents/MacOS); the source install builds it into bin/.
export const VOICELAB = APP_MODE ? path.join(ROOT, "..", "MacOS", "voicelab") : path.join(ROOT, "bin", "voicelab");
// Started from a terminal or editor, voicelab restarts itself so its own Info.plist answers macOS's microphone and
// speech checks. Inside SkySurfing.app, VOICELAB_CHILD skips that, so SkySurfing's own permissions cover it.
const LAB_ENV = { ...envWithout(), ...(APP_MODE ? { VOICELAB_CHILD: "1" } : {}) };
// Why Apple's recogniser fails, as far as this Mac can tell: it needs room on the disk to prepare its model.
export function speechFailure(free = (() => { const s = statfsSync(ROOT); return s.bavail * s.bsize; })()): string {
  return free < 1e9 ? "The disk is full: Apple's speech recognition can't work. Free up some space" : "Apple's speech recognition isn't answering. Restart the Mac if it lasts";
}
export type Hearing = { used: "live" | "second" | "ear"; corrected?: string; live?: string; others?: string[]; readyMs: number; speechMs: number; endpointMs: number; recognisedMs: number; whisperMs?: number };
export type HeardVoice = { text: string; speechStart: number; lastPartial: number; final: number; hearing: Hearing };

export async function startHandsFree(o: {
  locale: string; server: boolean; hints: string[]; whisper: boolean; file?: string;
  onSpeechStart(): void; onPartial(text: string): void; onHold(word: string): void; onHeard(h: HeardVoice): void; onNothing(): void; onMic?(name: string | null): void; log(msg: string): void;
  ear?: boolean; fix(text: string): string; // the French ear is installed; its spelling of names is put right
  onWhose(voice: number[]): void; // one second into a sentence
  mine(voice: number[] | null, speechMs: number, text: string): boolean; // false: not the owner, or a sentence SkySurfing is learning the voice from
  forSky(text: string): boolean; // said to SkySurfing, not to someone in the room
  onProblem?(text: string): void; // the voice module is missing or broken: to show
  onVoice: () => void; // someone is speaking, no words yet
}): Promise<{ ok: boolean; error?: string; mic?: string; stop(): void; earReady(): boolean }> {
  const dir = mkdtempSync(path.join(tmpdir(), "skysurfing-voice-"));
  const hintsFile = path.join(dir, "hints.txt");
  writeFileSync(hintsFile, o.hints.join("\n"));
  const tell = (text: string) => { o.log(text); o.onProblem?.(text); speak(text); };
  // whisper loads in the background (a few seconds); until it's ready, Apple's words are used alone.
  let whisperReady = false;
  if (o.whisper && whisperBinary() && existsSync(WHISPER_MODEL)) void startWhisper({ language: o.locale.split("-")[0] }).then((err) => { whisperReady = !err; if (err) o.log(`whisper second opinion off: ${err}`); });
  const ear: Ear | null = o.ear ? startEar(o.log, tell) : null;
  // Someone's voice was learnt and can't be checked: only "tais-toi" and "stop" get through.
  const locked = () => !ear && !!loadPrint(), problem = voiceProblem(!!ear, locked()); // read again each time: the voice can be forgotten meanwhile
  let toldAt = 0;
  if (problem) tell(problem);
  const lab: ChildProcess = spawn(VOICELAB, [...(o.file ? ["--file", o.file] : []), "--out", dir, "--locales", o.locale, "--hints", hintsFile, "--sample", o.ear ? "1" : "0", "--server", o.server ? "1" : "0"], { stdio: ["pipe", "pipe", "ignore"], env: LAB_ENV });
  const stop = () => { ear?.stop(); lab.stdin?.end(); lab.kill(); rmSync(dir, { recursive: true, force: true }); };
  process.on("exit", stop);
  let pace = "slow\n", heardVoice = false, quiet = 0;
  return new Promise((resolve) => {
    let started = false;
    const done = (r: { ok: boolean; error?: string; mic?: string }) => { if (!started) { started = true; resolve({ ...r, stop, earReady: () => !!ear?.ready() }); } };
    lab.on("exit", (code) => { done({ ok: false, error: `the voice listener stopped (${code})` }); if (started) o.log("hands-free listening stopped"); });
    createInterface({ input: lab.stdout! }).on("line", async (line) => {
      let e: Record<string, any>;
      try { e = JSON.parse(line); } catch { return; }
      switch (e.event) {
        case "ready": done({ ok: true, mic: e.mic ?? e.source }); return;
        case "error": if (e.error === "no microphone") o.onMic?.(null); if (!started) done({ ok: false, error: e.error }); else o.log(`voice: ${e.error}`); return;
        case "mic_restart": o.onMic?.(String(e.mic ?? "")); o.log(`microphone restarted (${e.reason})`); return;
        case "speech_start": pace = "slow\n"; o.onSpeechStart(); return;
        case "partial": {
          if (!locked()) o.onPartial(e.text);
          const now = completeNow(e.text) ? `fast\nquiet ${endpointMs(e.text)}\n` : "slow\n";
          if (now !== pace) { pace = now; lab.stdin?.write(now); }
          return;
        }
        case "voice": o.onVoice(); return;
        case "sample": {
          const s = await ear?.hear(String(e.file));
          rmSync(String(e.file), { force: true });
          if (s?.voice.length) o.onWhose(s.voice);
          return;
        }
        case "hold": o.onHold(e.word ?? ""); return;
        case "level":
          if (e.peakDb > -45) heardVoice = true;
          quiet = e.peakDb < -50 ? quiet + 1 : 0;
          if (quiet === 8 && !heardVoice) o.log("the microphone isn't picking up a voice: check System Settings → Sound → Input");
          return;
        case "speech_failed": // Apple's recogniser broke down; the ear, when it is there, writes everything down without it
          o.log(`Apple's recogniser failed (${e.code})`);
          if (!ear && Date.now() - toldAt > 60_000) { toldAt = Date.now(); o.onProblem?.(speechFailure()); }
          return;
        case "ignored": o.onNothing(); return; // a cough, a voice across the room
        case "utterance": {
          const file = String(e.file);
          const live = fuller(e.results?.[o.locale]?.text ?? "", e.live ?? "");
          if (process.env.SKY_DEBUG === "1") o.log(`heard live “${e.live}” / final “${e.results?.[o.locale]?.text}”`);
          if (locked() && !QUIET(live) && !/^(?:stop|arrête(?: tout)?|annule)$/i.test((wakeCommand(live) ?? live).trim())) {
            rmSync(file, { force: true });
            if (wakeCommand(live) !== null && Date.now() - toldAt > 60_000) { toldAt = Date.now(); tell(problem!); } // called by name: why it doesn't answer
            o.onNothing(); return;
          }
          const recognisedMs = Number(e.results?.[o.locale]?.ms ?? 0);
          let whisperMs: number | undefined;
          const t0 = performance.now();
          const heard = ear ? await ear.hear(file) : null;
          const earMs = Math.round(performance.now() - t0);
          if (!o.mine(heard?.voice.length ? heard.voice : null, Number(e.speechMs), heard?.text || live)) { rmSync(file, { force: true }); return; }
          const count = (s: string) => s.split(/\s+/).filter(Boolean).length;
          // Its name, heard live but written another way by the ear, still counts; a sentence the ear cut short doesn't.
          const known = (t: string) => !!fastPlan(wakeCommand(t) ?? t);
          const again = heard?.text && count(live) < count(heard.text) * 1.4 + 3 ? o.fix(withName(heard.text, live)) : "";
          const said = again && bestHeard(again, [e.results?.[o.locale]?.text ?? "", e.live ?? ""].map((t: string) => o.fix(t)), known);
          if (said && process.env.SKY_DEBUG === "1") o.log(`ear “${heard!.text}” -> “${said}” (${earMs}ms)`);
          const pick = said ? { ...(await choose(said)), used: "ear" as const } : await choose(live, whisperReady ? async () => { const r = await transcribe(file); whisperMs = Math.round(performance.now() - t0); return r.text; } : undefined);
          if (said && o.forSky(said)) keepTrial(file, said, live);
          rmSync(file, { force: true });
          if (pick.intent === "nothing" || !pick.text) { o.onNothing(); return; } // a sound with no words
          const now = Date.now();
          const readyMs = Number(e.endpointMs) + recognisedMs + (whisperMs ?? 0) + (said ? earMs : 0);
          const lastPartial = now - readyMs;
          o.onHeard({ text: pick.text, speechStart: lastPartial - Number(e.speechMs), lastPartial, final: now,
            hearing: { used: pick.used, live: said && live ? live : undefined, others: [heard?.text ?? "", e.results?.[o.locale]?.text ?? "", e.live ?? ""].filter((x: string) => x && x !== pick.text), corrected: pick.corrected, readyMs, speechMs: Number(e.speechMs), endpointMs: Number(e.endpointMs), recognisedMs, whisperMs } });
          return;
        }
        case "done": stop(); return;
      }
    });
  });
}
