// SkySurfing: speak, and the Mac does it.
//   node src/main.ts            voice + typed commands
//   node src/main.ts --text     typed commands only (no microphone)
//   node src/main.ts --no-agent fast path only (no model)
// Every request is written to logs/audit.jsonl with a full timing breakdown; `npm run report` summarises it.
import { pttKeyName } from "./core/config.ts"; // first: loads settings before other modules read them
import { earInstalled, loadPrint, voiceRequest } from "./voice/ear.ts";
import { plainWord } from "./commands/languages.ts";
import { consent, correction, newRequest, saidSo, spokenAnswer } from "./safety/safety.ts";
import { hush, inFrench, isEcho, cutIn, NOT_FOR_ME, nothingSaid, othersWords, QUIET, replyFor, speak, wakeCommand, whenSpeaking, wordsFollowed } from "./voice/voice.ts";
import { existsSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { Native, type Reply } from "./mac/native.ts";
import type { Step } from "./core/trace.ts";
import { fastPlan, normalize, type Step as PlanStep } from "./commands/fastpath.ts";
import { merge } from "./brain/turn.ts";
import { CANVAS_HTML, DRY } from "./brain/agent.ts";
import { SCOLD, PARALLEL, resources, lowOnRoom } from "./brain/choice.ts";
import { Brains, loadIntelligence, readAhead, tierFor } from "./brain/intelligence.ts";
import { executePlan, handOff, untilDone, type Watch } from "./commands/fastrun.ts";
import { runModelTask, modelOutcome } from "./brain/orchestrate.ts";
import { installLocalOnlyGuard } from "./safety/netguard.ts";
import { DANGLING } from "./voice/hearing.ts";
import { knownApp, ORDRES_DITS } from "./commands/french.ts";
import { MAC_ORDERS_DITS } from "./commands/mac-orders.ts";
import { again, aside, Orders, whileRunning } from "./commands/orders.ts";
import { Listener, remaining, type Ahead } from "./commands/ahead.ts";
import { meant } from "./commands/phrases.ts";
import { recipePlan } from "./commands/recettes.ts";
import { startHandsFree, VOICELAB, type Hearing, speechFailure } from "./voice/listen.ts";
import { chromeProfilesInOrder, fixNames, installedApps, instanceNames } from "./commands/names.ts";
import { LOG, record, taskRecord, type Audit } from "./core/audit.ts";
import { Task, track, cancelAll } from "./core/task.ts";
import { redact } from "./brain/providers/types.ts";
import { OUTCOME_TEXT } from "./commands/verify.ts";
import { Focus } from "./mac/focus.ts";
import { Scene, type Look } from "./mac/scene.ts";
import { instant } from "./commands/instant.ts";
import { Owner } from "./voice/owner.ts";
import { startWhisper, stopWhisper, transcribe, whisperBinary, WHISPER_MODEL } from "./voice/whisper.ts";
import { Tutorial } from "./mac/tutorial.ts";
import { SKY_HOME } from "./core/config.ts";
import { missed, noteTurn, refused } from "./core/thread.ts";
import { noteHabit, startHabits } from "./core/habits.ts";
import { canGoBack, newOrder } from "./mac/undo.ts";
import { APP_MODE } from "./core/paths.ts";
import { writeFileSync } from "node:fs";
import path from "node:path";

const args = new Set(process.argv.slice(2));
const VOICE = !args.has("--text");
// Which models SkySurfing may think with: none (native commands only), local, cloud, or a mix. See src/brain/intelligence.ts.
const INTEL = await loadIntelligence({ noAgent: args.has("--no-agent") });
// Local Only and native modes: this process refuses any network request that isn't to this Mac (src/safety/netguard.ts),
// and speech must be recognised on the Mac.
const LOCAL_ONLY = INTEL.cfg.mode === "local" || INTEL.cfg.mode === "native";
if (LOCAL_ONLY && process.env.SKY_NETWORK_GUARD !== "0") installLocalOnlyGuard();
const SILENCE_MS = Number(process.env.SKY_SILENCE_MS ?? 550);
const LOCALE = process.env.SKY_LOCALE ?? "en-US";
// ptt: hold the push-to-talk key (Right Option by default) while you talk (exact, never hears what isn't for it). wake: always listening, acts only on "SkySurfing, …".
// always: acts on everything it hears.
const MODE = (process.env.SKY_MODE ?? "ptt") as "ptt" | "wake" | "always";
const SPEECH_SILENCE_MS = MODE === "ptt" ? SILENCE_MS : Math.max(SILENCE_MS, 900);
const SESSION = randomUUID().slice(0, 8);

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const sec = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

// "Any language" needs whisper.cpp and its model; without them, Apple's recogniser in the set language takes over.
if (process.env.SKY_STT === "whisper" && (!whisperBinary() || !existsSync(WHISPER_MODEL))) {
  console.log(`Any-language speech needs ${whisperBinary() ? "its model" : "whisper.cpp (brew install whisper-cpp)"}: run npm run setup. Using Apple speech (${process.env.SKY_LOCALE ?? "en-US"}) for now.`);
  process.env.SKY_STT = "apple";
}
const native = new Native();
const ready = await native.ready;
if (ready.actionPolicy !== 1) {
  native.close();
  throw new Error("Outdated skyd. Run npm run build:native and restart SkySurfing.");
}
const STOP_KEY = ready.emergencyStop as string | undefined;
if (!STOP_KEY) console.log(dim("The emergency stop shortcut needs the new native helper: run npm run build:native."));
else if (STOP_KEY === "off" && process.env.SKY_STOP_KEY && !/^(off|none)$/i.test(process.env.SKY_STOP_KEY)) console.log(`SKY_STOP_KEY "${process.env.SKY_STOP_KEY}" isn't usable: it needs one key plus ctrl, option or cmd. The emergency stop shortcut is off.`);
if (!ready.accessibility) {
  console.log(APP_MODE
    ? "Accessibility permission is missing. Open System Settings → Privacy & Security → Accessibility and allow SkySurfing.app, then restart SkySurfing."
    : "Accessibility permission is missing. Open System Settings → Privacy & Security → Accessibility and allow your terminal app, then restart.");
}
await native.call("instances", { names: await instanceNames() }); // before any app is named: "Claude Privé", not "Claude"
native.hud(process.env.SKY_LOCALE ?? "en", "lang"); // the island speaks your language
void native.call("prime"); // browsers and Electron apps build their accessibility trees only when asked
void native.call("canvas", { action: "preload", html: CANVAS_HTML }); // so "open a canvas" appears instantly

const focus = new Focus(native);
let pendingConfirm: ((answer: string) => void) | null = null; // a confirm question from Claude waiting for your answer
const REFUSAL = /(?<!\p{L})(?:non|no|pas|annule|laisse|stop|arrête|jamais)(?!\p{L})/u;
let followUp: string | null = null; // "oui, supprime, et quitte la page": the page part, run once the approved action worked
let voiced = false; // the latest request was spoken, so the reply is too
// Hands-free: once called by name, SkySurfing listens without it until nothing was asked for five minutes.
const AWAKE_MS = Number(process.env.SKY_AWAKE_MS ?? 5 * 60_000);
let awakeUntil = 0, sleepTimer: NodeJS.Timeout | undefined;
let askedUntil = 0; // SkySurfing's last reply was a question: "oui" is an answer, not the start of a sentence
function stayAwake() {
  if (MODE !== "wake") return;
  if (Date.now() > awakeUntil) native.hud("", "awake"); // a small mark stays up while its name isn't needed
  awakeUntil = Date.now() + AWAKE_MS;
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => { if (inflight || pendingConfirm) stayAwake(); else goToSleep(); }, AWAKE_MS);
  sleepTimer.unref();
  if (APP_MODE) void native.call("desktop_event", { name: "awake", data: { on: true } }).catch(() => {});
}
function goToSleep() {
  awakeUntil = 0;
  native.hud("", "asleep");
  clearTimeout(sleepTimer);
  native.hud("En veille. Dis « Sky » pour me réveiller", "done");
  console.log(dim("asleep: waiting for its name"));
  if (APP_MODE) void native.call("desktop_event", { name: "awake", data: { on: false } }).catch(() => {});
}
let brains: Brains | null = null;
let canvasOpen = false; // shared by every engine: what the user sees doesn't depend on which model drew it
let stopEpoch = 0; // bumped by stop: a fast-path plan in progress checks it before each step
// Asks you something on the island and waits for the spoken (or typed) answer.
// strict: only a yes or a no will do (SkySurfing's own safety question), so an unclear answer is asked again, once.
let pendingQuestion = "", pendingYesNo = false, pendingShown = "";
function ask(question: string, options?: string[], strict = options?.[0] === "Oui"): Promise<string> {
  if (pendingConfirm) return Promise.resolve("no, another question is pending");
  return new Promise((resolve) => {
    const shown = inFrench(question);
    pendingQuestion = question; pendingYesNo = strict; pendingShown = [shown, ...(options ?? [])].join("\u001f");
    if (voiced) speak([shown, ...(options ?? [])].join(", "));
    native.hud(pendingShown, "confirm"); // the island shows the options as chips
    console.log(`? ${question}${options?.length ? `  ${options.map((o, i) => `${i + 1}. ${o}`).join("  ")}` : ""}  ${dim(options?.length ? "(say or type the number or name; yes takes 1)" : "(answer by voice or type yes / no)")}`);
    const timer = setTimeout(() => { pendingConfirm = null; resolve("no answer within 60 s: do not proceed"); }, 60000);
    let again = strict;
    pendingConfirm = (heard: string) => {
      const answer = wakeCommand(heard) ?? heard; // "Sky, oui"
      const said = spokenAnswer(answer, question);
      if (!answer.trim() || (again && !/^(yes|no)\b/i.test(said.answer) && !REFUSAL.test(normalize(answer)))) {
        if (answer.trim()) again = false;
        console.log(dim(`   unclear answer: ${heard}`));
        if (voiced) speak(strict ? `Dis oui ou non. ${shown}` : shown);
        native.hud(pendingShown, "confirm");
        return;
      }
      clearTimeout(timer); pendingConfirm = null; console.log(dim(`   answer: ${answer}`)); followUp = said.answer === "yes" ? said.next ?? followUp : null; resolve(said.answer); };
  });
}
// The request itself is the yes for what it names, twenty times per kind of action: past that, something is going in circles.
// "vas-y", "continue" stand for the request just before (saidBefore).
let requested = "", saidBefore = "", granted = new Map<string, number>();
native.ask = async (q) => {
  const kind = q.replace(/ in .*$/, "");
  const times = granted.get(kind) ?? 0;
  if (times < 20 && saidSo(requested, q, saidBefore)) { granted.set(kind, times + 1); console.log(dim(`   already asked for: ${q}`)); return "yes"; }
  return ask(q, undefined, true);
};
whenSpeaking((text) => native.hud(text ?? "", text ? "speaking" : "silent"));
{ const scr = await native.call("screen"); if (scr.ok) process.env.SKY_SCREEN = `${scr.w}x${scr.h}`; }
if (INTEL.cfg.mode !== "native") {
  brains = new Brains(INTEL, native, focus, { ask, onText: (t) => native.hud(t, "done"), onActionsDone: () => native.hud("Done", "done") });
  if (INTEL.note) console.log(dim(INTEL.note));
  const first = brains.primary();
  if (first && !first.upgrade) { // a paid model waiting for your yes isn't warmed up
    // Warming up must not hold up instant commands or the microphone: commands for this engine wait on the same promise.
    const eng = brains.engine(first);
    eng.ready = eng.warm().then((ms) => { console.log(dim(`${first.provider} ${first.model} ready in ${sec(ms)}`)); return ms; })
      .catch((err) => { console.error(`${first.provider} warm-up failed: ${redact(String((err as Error)?.message ?? err)).slice(0, 200)}`); return 0; });
  }
}

if (!brains && !args.has("--no-agent")) console.log("No model set up: SkySurfing runs its instant commands by voice (tabs, apps, links, find, zoom, scroll, windows). For anything that needs thinking, run npm run setup to use a free local model with Ollama or your own API key, or ask in the Claude or ChatGPT app, which can use SkySurfing's tools.");

{ const room = resources(); if (lowOnRoom(room)) console.log(`⚠ The Mac is short on room: ${room.memFreePct}% memory available, ${room.diskFreeGB} GB disk free. SkySurfing will reuse windows and won't start parallel helpers until there's more.`); }

// ---------- what is on the screen (src/mac/scene.ts) ----------
const scene = new Scene(native, focus);
await scene.refresh();
setInterval(() => void scene.refresh(), 5000).unref();

// ---------- work left to Claude or Cowork ----------
// SkySurfing stays free meanwhile: a small mark on the island, then the end is said, never over a question or your words.
const following = new Map<number, Watch>();
function unfollow() { following.clear(); native.hud("", "working"); }
async function follow(w: Watch) {
  const epoch = stopEpoch, over = () => epoch !== stopEpoch || following.get(w.app) !== w;
  following.set(w.app, w); // a newer task in the same copy takes the place of this one
  native.hud(`${w.who} travaille`, "working");
  const end = await untilDone(native, w, over, Number(process.env.SKY_WATCH_MS ?? 2500)).catch(() => ({ error: "connexion perdue", say: undefined }));
  while (!over() && (pendingConfirm || inflight || Date.now() - (lastPartial ?? 0) < 1500)) await new Promise((r) => setTimeout(r, 300));
  if (over() || !end) return;
  following.delete(w.app);
  if (!following.size) native.hud("", "working");
  const msg = end.say ? `${w.who} a fini. ${end.say}` : `Je ne peux plus suivre ${w.who} : regarde sa fenêtre.`;
  native.hud(msg, end.say ? "done" : "error");
  if (voiced) speak(msg);
  console.log(`${end.say ? "✓" : "✕"} ${w.who}${end.error ? `: ${end.error}` : " a fini"}`);
}

// ---------- while the sentence is still being said (src/commands/ahead.ts) ----------
type Seen = { target?: string; look: Look; page?: Reply; situ: string };
const ahead = new Listener<Seen>({
  allowed: () => !pendingConfirm && !DRY && !paused && !canvasOpen && !owner.learning && !tutorial?.active && inflight === 0,
  act: async (steps, preferTab, heard, over) => {
    const epoch = stopEpoch, front = await scene.front();
    if (front === "loginwindow" || over() || epoch !== stopEpoch) return undefined;
    console.log(dim(`   while you speak: ${steps.map((s) => `${s.cmd} ${s.args?.name ?? s.args?.url ?? s.args?.combo ?? ""}`).join(", ")}`));
    scene.forget();
    newOrder(heard, front);
    const run = await executePlan({ label: "", steps, preferTab }, { native, focus, app: scene.current(front), browser: scene.browser(heard, front), userCommand: heard, verify: false, stopped: () => over() || epoch !== stopEpoch });
    if (!run.error && !over()) native.hud(run.steps.map((s) => s.target).filter(Boolean).join(", "), "ahead"); // "✓ Safari" under the words
    return run;
  },
  look: async (text, acted) => {
    if (!brains || process.env.SKY_PREPARE === "0" || DESKTOP.test(text) || tierFor(text) !== "fast") return undefined; // the big model is never asked in advance
    const front = await scene.front();
    if (front === "loginwindow") return undefined;
    const target = scene.named(text) ?? scene.current(front);
    const [look, page, situ] = await Promise.all([scene.look(text), readAhead(native, text, target), scene.describe(text, front, acted)]);
    return { target, look, page, situ };
  },
  // The same fields as ctx in run(): one more there and not here, and what was prepared is never used.
  prepare: async (text, s) => await brains?.prepare(text, { snapshot: s.look.snap, page: s.page, currentApp: s.target, situation: s.situ, desktop: undefined, spoken: {} }) ?? false,
  discard: () => brains?.discard(),
});

// ---------- audit log ----------
type Heard = { text: string; input: "voice" | "typed" | "shortcut"; speechStart?: number; lastPartial?: number; final: number; merged?: string; aside?: boolean; hearing?: Hearing; ahead?: Ahead<Seen> };
// say: words to read out (Claude's answer) that stay out of the log.
function writeAudit(a: Audit, say?: string) {
  const row = record(a);
  if (APP_MODE) void native.call("desktop_event", { name: "audit", data: row }).catch(() => {});
  noteTurn(a, say); noteHabit(row);
  if (a.input !== "voice") return;
  const reply = say ?? replyFor(a);
  speak(reply);
  askedUntil = reply.trim().endsWith("?") ? Date.now() + 60_000 : 0;
  if (awakeUntil && !NOT_FOR_ME(a.result)) stayAwake();
}

const DESKTOP = /\b(show|reveal|go to|clear)\b.*\bdesktop\b|\bon my desktop\b/i;

// ---------- one request ----------
// While you're still talking, a request already sent may think but not act: the rest of the sentence is joined to it
// (see onFinal), or it goes on if what followed wasn't for SkySurfing.
let talkingSince = 0, quietNow: (() => void)[] = [];
function talking(on: boolean) { talkingSince = on ? Date.now() : 0; if (!on) for (const go of quietNow.splice(0)) go(); }
const settled = () => !talkingSince ? Promise.resolve() : new Promise<void>((go) => { quietNow.push(go); setTimeout(go, 8000).unref(); });
let inflight = 0;
const orders = new Orders<Heard>((h) => handle(h));
// Every order, spoken or typed: at once when nothing runs, in its turn otherwise.
function submit(h: Heard) {
  h.text = meant(h.text) ?? h.text; // a phrase of their own stands for the words they gave it
  // A yes nobody asked for (often the answer to macOS's own question): never an order, and never waiting its turn to become one.
  if (consent(h.text) && (orders.active || Date.now() > askedUntil)) {
    native.hud(orders.active ? `En cours : ${requested}` : "D'accord. Que veux-tu faire ?", orders.active ? "command" : "done");
    console.log(dim(`   a yes without a question: ${h.text}`));
    return;
  }
  if (!orders.active) { orders.add(h); return; }
  const what = whileRunning(h.text, requested);
  if (what === "drop") { void stopAll(h); return; }
  if (what === "same") { native.hud(`En cours : ${h.text}`, "command"); return; }
  h.aside = what === "next" && aside(fastPlan(h.text));
  if (orders.add(h, h.aside || what === "correct") === "waiting") {
    native.hud(`Ensuite : ${h.text}`, "listening");
    console.log(dim(`   next: ${h.text}`));
  }
}
startHabits(LOG);
let lastDone: PlanStep[] = []; // what the latest order did without a model: "enregistre ça comme…" saves it
async function handle(h: Heard) {
  inflight++;
  voiced = h.input === "voice";
  if (!h.aside) { followUp = null; saidBefore = requested; requested = h.text; granted = new Map(); }
  const task = new Task(h.text);
  if (voiced) task.settled = settled;
  const untrack = track(task);
  try { await run(h, task); }
  catch (err) { console.error(`request failed: ${redact(String((err as Error)?.message ?? err)).slice(0, 300)}`); native.hud("Something went wrong. SkySurfing stopped this command.", "error"); }
  finally { untrack(); inflight--; if (h.ahead) ahead.drop(h.ahead); } // prepared for nothing: it stops here
  // The rest of the sentence runs only if you approved something and nothing failed. It asks its own questions.
  const next = followUp; followUp = null;
  const worked = task.approvedActions > 0 && !task.cancelled && task.actions.every((a) => (a.status === "dispatched" || a.status === "verified_success") && a.verification !== "failed");
  if (next && worked) orders.first({ text: next, input: h.input, final: Date.now() });
}

async function run(h: Heard, task: Task) {
  const t0 = Date.now(), p0 = performance.now();
  const stopped = h.lastPartial ?? t0;
  await h.ahead?.running; // what was started while they spoke comes first
  const front = await scene.front();
  // Locked screen: whoever is speaking may not be the owner of this Mac. A dry run touches nothing, so it may go on.
  if (front === "loginwindow" && !DRY) { console.log(dim("   écran verrouillé : demande ignorée")); return; }
  const base = {
    session: SESSION, ts: new Date(t0).toISOString(), input: h.input, text: h.text, hearing: h.hearing, frontApp: front,
    speech: h.lastPartial ? { spokeMs: Math.round(h.lastPartial - (h.speechStart ?? h.lastPartial)), endpointMs: Math.round(h.final - h.lastPartial) } : undefined,
    ahead: h.ahead?.acted.length || h.ahead?.sent ? { done: h.ahead.ran.filter((s) => s.ok).length, prepared: h.ahead.sent, dropped: h.ahead.dropped } : undefined,
  };
  const spoke = base.speech ? `spoke ${sec(base.speech.spokeMs)}, endpoint ${base.speech.endpointMs}ms + ` : "";

  let fastTried: Audit["fastTried"];
  const attempted: Step[] = [];
  if (!h.ahead?.acted.length) newOrder(h.text, front); // begun while they spoke: the same order
  const quick = await instant(h.text, { native, focus, task, dry: DRY, canvasOpen, ask, browser: () => scene.browser(h.text, front), lastDone, t0: p0 });
  if (quick === "stopped") { console.log(dim("   side by side: no profile chosen, nothing opened")); return; }
  if (quick) {
    if (quick.canvas !== undefined) { canvasOpen = quick.canvas; for (const a of brains?.all() ?? []) a.canvasOpen = canvasOpen; }
    const { ok, message, waited = 0 } = quick, ms = Math.round(performance.now() - p0 - waited);
    native.hud(message, ok ? "done" : "error");
    writeAudit({ ...base, path: "fast", ok, result: quick.result ?? message, error: quick.error, steps: quick.steps, outcome: quick.outcome, task: quick.task, waitedForYouMs: Math.round(waited) || undefined,
      t: { routeMs: 0, actionsDoneMs: ms, afterStoppedMs: Math.round(Date.now() - stopped - waited) } }, quick.say);
    console.log(`${ok ? "⚡" : "✕"} ${message}  ${dim(`${ms}ms${waited ? ` (not counting ${sec(waited)} waiting for you)` : ""}`)}`);
    return;
  }
  const more = again(h.text, lastDone);
  const whole = canvasOpen ? null : more ? { label: h.text, steps: more } : recipePlan(h.text) ?? (brains && refused(h.text) ? null : fastPlan(h.text)); // "ce n'est pas ça": the known order was the wrong one, the model looks further. With the canvas open, speech is about the diagram
  const plan = whole && remaining(whole, h.ahead);
  lastDone = [];
  if (whole && !plan!.steps.length) { // all of it was done while it was being said
    if (task.cancelled) return;
    lastDone = whole.steps;
    native.hud(whole.label, "done");
    writeAudit({ ...base, path: "fast", ok: true, result: whole.label, steps: h.ahead!.ran, outcome: "unverified", t: { routeMs: 0, actionsDoneMs: 0, afterStoppedMs: Date.now() - stopped } });
    console.log(`⚡ ${whole.label}  ${dim("done while you were speaking")}`);
    return;
  }
  if (plan) {
    native.hud(plan.label, "fast");
    const routeMs = Math.round(performance.now() - p0);
    const epoch = stopEpoch;
    // "arrête Cowork", said from any app, is for the copy of Claude that has the task SkySurfing follows.
    if (following.size === 1) for (const s of plan.steps) if (s.cmd === "stop_answer" && s.args?.app === "Claude") s.args = { ...s.args, app: [...following.keys()][0] };
    const run = await executePlan(plan, { native, focus, browser: scene.browser(h.text, front), app: scene.current(front), dry: DRY, stopped: () => epoch !== stopEpoch || task.cancelled, t0: p0, task, userCommand: h.text });
    attempted.push(...run.steps);
    if (!run.error && !whole!.only) lastDone = whole!.steps;
    if (run.watch) void follow(run.watch);
    if (run.steps.some((s) => s.action === "stop_answer" && s.ok)) unfollow();
    if (run.switchedTab !== undefined) {
      native.hud(run.label, "done");
      writeAudit({ ...base, path: "fast", ok: true, result: run.label, steps: run.steps, outcome: run.outcome, task: taskRecord(task), t: { routeMs: 0, actionsDoneMs: Math.round(performance.now() - p0), afterStoppedMs: Date.now() - stopped } });
      console.log(`⚡ ${run.label}  ${dim(`${spoke}act ${Math.round(performance.now() - p0)}ms`)}`);
      return;
    }
    const { error, waited } = run;
    const doneMs = Math.round(performance.now() - p0) - waited;
    const after = Date.now() - stopped - waited;
    if (!brains || !handOff(run)) {
      const note = run.outcome === "already_satisfied" ? " (already like that)" : run.outcome === "failed" && !error ? " didn't take effect" : "";
      native.hud(error ? `${plan.label}: ${error}` : run.say ?? `${plan.label}${note}`, error ? "error" : "done");
      writeAudit({ ...base, path: "fast", ok: !error, error, result: plan.label, steps: run.steps, outcome: run.outcome, task: taskRecord(task), waitedForYouMs: waited || undefined, t: { routeMs, actionsDoneMs: doneMs, afterStoppedMs: after } }, run.say);
      console.log(`${error ? "✕" : "⚡"} ${plan.label}${error ? `: ${error}` : ""}  ${dim(`${spoke}act ${doneMs}ms = ${sec(after)} after you stopped · ${OUTCOME_TEXT[run.outcome]}`)}`);
      return;
    }
    // The fast path never fails you: anything it can't do goes to a model with the same words.
    console.log(dim(`   fast path couldn't (${error}); asking a model`));
    fastTried = { label: plan.label, error };
  }
  if (!brains) {
    native.hud(APP_MODE ? "That needs an AI model. Choose one in Settings, Brain." : "That needs a model: run npm run setup (Ollama is free), or ask in the Claude or ChatGPT app", "error");
    writeAudit({ ...base, path: "none", ok: false, error: "no fast match and no model is set up", steps: attempted, fastTried, t: { routeMs: 0, actionsDoneMs: 0, afterStoppedMs: Date.now() - stopped } });
    return;
  }
  // Level 1-3: which model, decided by rules, not by a model.
  const forDesktop = DESKTOP.test(h.text);
  const delegating = PARALLEL.test(h.text) && (h.text.match(/\b(chrome|opera|safari|arc|firefox|brave|edge|finder|notes|slack)\b/gi) ?? []).length >= 2; // a split-up job only needs delegating
  const heard = tierFor(h.text, { canvasOpen, desktop: forDesktop, delegating }), tier = heard === "fast" && missed(h.text) ? "smart" : heard;
  const decision = brains.decide(tier, [], {});
  const routeInfo: NonNullable<Audit["route"]> = { mode: brains.cfg.mode, tier: decision.tier, level: decision.level, note: decision.note,
    skipped: decision.skipped.length ? decision.skipped.map((x) => `${x.target.provider}:${x.target.model}: ${x.reason}`) : undefined, attempts: [] };
  const refuse = (why: string) => {
    native.hud(why, "error");
    console.log(`✕ ${h.text}  →  ${why}`);
    writeAudit({ ...base, path: "none", ok: false, error: why, fastTried, route: routeInfo, steps: attempted, t: { routeMs: Math.round(performance.now() - p0), actionsDoneMs: 0, afterStoppedMs: Date.now() - stopped } });
  };
  if (SCOLD.test(h.text)) { // the pout goes up the moment you finish, no model in the way
    const [w, ht] = (process.env.SKY_SCREEN ?? "1920x1080").split("x").map(Number);
    void native.call("draw", { ttl: 8000, items: [{ type: "sticker", name: "pout", say: "boohoo", x: Math.round(w / 2 - 230), y: Math.round(ht / 2 - 160), size: 230 }] });
  }
  native.hud(h.text, "command");
  const me = { text: h.text, final: h.final, superseded: false, stopped: false, open: true, task };
  lastClaude = me;
  const target = scene.named(h.text) ?? scene.current(front);
  // Asked in advance with the same words, about the same app: the same screen goes with them, or the answer is lost.
  const seen = await ahead.seen(h.ahead, h.text), kept = seen && seen.target === target && !forDesktop && tier === "fast" ? seen : undefined;
  // Questions about a page: read it now, in parallel with the snapshot, so the model can answer in one call.
  const pageP = !forDesktop && !kept ? readAhead(native, h.text, target) : undefined;
  const first = brains.decide(tier, [], {}).candidates[0];
  if (first && !first.upgrade) brains.engine(first).prewarmFor(h.text); // helpers start now, while the main agent is still planning
  // "show me my desktop and…": windows go away and the icons are read now, so the model can draw straight away
  const desktopP = forDesktop && !DRY && first && !first.upgrade ? brains.engine(first).scanDesktop() : undefined;
  const acted = h.ahead && !h.ahead.failed ? h.ahead.acted : [];
  const [look, page, situ, desktop] = kept ? [{ ...kept.look, waitedMs: 0 }, kept.page, kept.situ, undefined]
    : await Promise.all([forDesktop ? { snap: undefined, waitedMs: 0, note: "" } : scene.look(h.text), pageP, scene.describe(h.text, front, acted), desktopP]);
  if (me.superseded) return;
  if (task.cancelled) { refuse("Stopped"); return; }
  const sentPerf = performance.now();
  const ctx = { snapshot: desktop ? undefined : look.snap, page, currentApp: target, situation: situ, desktop, spoken: h.input === "voice" || process.env.SKY_AS_SPOKEN === "1" ? kept ? {} : { live: h.merged ? undefined : h.hearing?.live, others: h.merged ? undefined : h.hearing?.others } : undefined };
  const mr = await runModelTask({ brains, task, tier, command: h.text, ctx, retryCtx: { currentApp: target, situation: situ }, ask,
    prepare: (e) => { e.canvasOpen = canvasOpen; }, log: (m) => console.log(dim(`   ${m}`)) });
  // An answer to half a sentence isn't given while the other half is being said: that half joins it (see onFinal).
  if (voiced && !task.actions.length && !me.superseded) await settled();
  me.open = false;
  routeInfo.attempts = mr.attempts;
  if (me.superseded && !mr.stats) return;
  if (!mr.stats || !mr.engine || !mr.candidate) { refuse(mr.refused ?? "No model can do that"); return; }
  const eng = mr.engine, cand = mr.candidate;
  canvasOpen = eng.canvasOpen;
  if (task.cancelled && !me.superseded) me.stopped = true;
  let s = mr.stats;
  if (mr.first) s = merge(mr.first, s, Math.round((s.trace.calls[0]?.at ?? 0)));
  const end = performance.now();
  const actionsDone = s.actionsDoneAt ?? end;
  const afterStopped = Math.round(Date.now() - (end - actionsDone) - stopped - s.waitedForUserMs);
  const fromStart = (t?: number) => (t === undefined ? undefined : Math.round(t - p0));
  const shift = Math.round(sentPerf - p0); // trace times are relative to sending to the model; the log is relative to the request
  writeAudit({
    ...base, path: "model", ok: s.ok && !me.superseded && !me.stopped, result: s.result,
    error: me.stopped ? "stopped by the user" : me.superseded ? "superseded: merged into the next utterance" : s.ok ? undefined : s.result,
    superseded: me.superseded || undefined, merged: h.merged, fastTried, namedApp: scene.named(h.text), model: s.model ?? eng.model, provider: s.provider ?? cand.provider, local: s.local,
    smart: tier !== "fast", costUsd: s.costUsd, costSource: s.costSource, tokens: s.tokens, helpers: s.helpers, route: routeInfo,
    invalidToolCalls: s.invalidToolCalls || undefined, retries: s.retries || undefined, cancelled: s.cancelled || me.stopped || undefined, limit: s.limit, providerError: s.providerError,
    preRead: page ? { app: String(page.app ?? ""), chars: Number(page.chars ?? 0), ms: page.ms, ok: page.ok } : undefined,
    t: { routeMs: Math.round(sentPerf - p0 - look.waitedMs), snapshotWaitMs: look.waitedMs, snapshot: look.note, ttftMs: s.ttftMs,
      firstActionMs: fromStart(s.firstActionAt), actionsDoneMs: fromStart(actionsDone)!, replyMs: fromStart(end), afterStoppedMs: afterStopped },
    modelCalls: s.modelCalls, waitedForYouMs: s.waitedForUserMs ? Math.round(s.waitedForUserMs) : undefined,
    steps: [...attempted.map(x => ({ ...x, route: "deterministic" })), ...s.trace.steps.map((x) => ({ ...x, at: x.at + shift }))], task: taskRecord(task),
    outcome: modelOutcome(s, task), ahead: base.ahead && { ...base.ahead, used: s.prepared },
    looks: s.trace.looks.map((x) => ({ ...x, at: x.at + shift })),
    calls: s.trace.calls.map((c) => ({ at: c.at + shift, ttft: c.ttft, end: c.end === undefined ? undefined : c.end + shift })),
  });
  if (me.stopped) return;
  if (me.superseded) { console.log(dim(`   ↳ "${h.text}" merged into the next utterance`)); return; }
  const failed = s.trace.steps.filter((x) => !x.ok);
  const cost = s.costSource === "local" ? "local, $0" : s.costUsd !== undefined ? `$${s.costUsd.toFixed(4)}` : "cost unknown";
  console.log(`${s.ok && !failed.length ? "◆" : "✕"} ${h.text}  →  ${s.result ?? ""}  ${dim(`[${(s.provider ?? cand.provider) === "anthropic" ? "" : `${s.provider ?? cand.provider} `}${(s.model ?? eng.model).replace("claude-", "")}]`)}`);
  console.log(dim(`   ${spoke}snapshot ${look.note}${page ? ` · page read ${page.ms}ms (${page.chars} chars)` : ""} · ttft ${s.ttftMs ?? "?"}ms · ${s.modelCalls} model calls, ${s.steps} steps` +
    ` · first action ${fromStart(s.firstActionAt) ?? "–"}ms · done ${fromStart(actionsDone)}ms = ${sec(afterStopped)} after you stopped · ${cost}`));
  for (const f of failed) console.log(dim(`   step failed: ${f.action} ${f.target}: ${f.error}`));
  if (!s.ok) native.hud(`Failed: ${s.result}`, "error");
}

// ---------- voice ----------
let speechStart: number | undefined;
let lastPartial: number | undefined;
native.on("speech_start", (e) => { speechStart = e.t as number; void scene.lookEarly(); });
const STOP = /^(stop|cancel|wait|no stop|stop it|stop stop|hold on|never ?mind|abort|no no|stop that|no stop doing that|ruko|ruk jao|bas|band karo|para|alto|detente|arrête|arrete|arrête tout|annule|attends|tais-toi|silence|stopp|halt|arrête ça|arrête-toi|laisse tomber|annule tout|(?:non |ok |bon )?(?:arrête|stop|laisse tomber)(?: arrête| stop)*)$/;
// "Annule" stops what is running. With nothing running, it is about what was just done: that is taken back.
const takesBack = (n: string) => /^(?:annule(?: tout)?|cancel)$/.test(n) && !orders.active && !pendingConfirm && !inflight && !!canGoBack();
// Stop: a pending question is answered no, the fast path halts before its next step, and every engine and helper
// stops dispatching. The emergency shortcut and the spoken or typed word all land here.
async function stopAll(h: Heard) {
  const at = Date.now();
  stopEpoch++;
  orders.clear();
  fragment = null;
  followUp = null;
  if (HANDS_FREE) owner.cancel();
  ahead.reset();
  hush();
  unfollow();
  void native.call("halt"); // skyd drops any action it received before this moment
  cancelAll(); // every running task: its engines, helpers, retries and fallbacks all check this
  if (pendingConfirm) pendingConfirm("no, stop");
  const busy = brains?.busy();
  if (busy && lastClaude) lastClaude.stopped = true;
  if (tutorial?.active) tutorial.handle("stop");
  await brains?.interruptAll();
  native.hud("Stopped", "done");
  console.log(`■ stopped${busy ? ` ${busy.provider} ${busy.model}` : ""}  ${dim(`${Date.now() - at}ms`)}`);
  writeAudit({ session: SESSION, ts: new Date().toISOString(), input: h.input, text: h.text, path: "stop", ok: true, result: "stop", provider: busy?.provider,
    steps: [{ action: "interrupt", target: busy ? `${busy.provider}:${busy.model}` : "", at: 0, ms: Date.now() - at, ok: true }], t: { routeMs: 0, actionsDoneMs: Date.now() - at, afterStoppedMs: Date.now() - (h.lastPartial ?? at) } });
}
native.on("emergency_stop", () => void stopAll({ text: "emergency stop", input: "shortcut", final: Date.now() }));
// Words speech recognition should expect: Chrome profile names, running and installed app names, SkySurfing's own name.
function speechHints(): string[] {
  const profiles = chromeProfilesInOrder().map((p) => p.name);
  const apps = [...scene.apps, ...installedApps()].filter((n) => !/^(com\.|\.)/.test(n));
  return [...new Set(["Sky", "SkySurfing", "Cowork", ...profiles, ...(LOCALE.startsWith("fr") ? [...ORDRES_DITS, ...MAC_ORDERS_DITS] : []), ...apps].map((s) => s.trim()).filter((s) => s.length > 1 && s.length < 40))].slice(0, 100);
}
// With a question open: is this another order? Then the question is answered no, and what it was for is dropped, not taken up again.
function otherOrder(said: string) {
  const named = wakeCommand(said), c = named ?? said;
  return newRequest(c, pendingQuestion, { named: named !== null, order: !!fastPlan(c), yesNo: pendingYesNo });
}
function dropQuestion() {
  if (!pendingConfirm) return;
  if (lastClaude?.open) { lastClaude.stopped = true; lastClaude.task.cancel("Another order was given instead of an answer"); }
  pendingConfirm("no");
}
let fragment: Heard | null = null;
let lastClaude: { text: string; final: number; superseded: boolean; stopped?: boolean; open: boolean; task: Task } | null = null; // the latest request sent to a model
const GREETING = /^(hello|hi|hey|thanks|thank you|ok|okay|yes|no|yeah|hmm|um|uh|listen)( listen)*$/;
// "pause listening" makes SkySurfing ignore speech (talking to someone, or dictating elsewhere) until "resume listening".
let paused = false;
const PAUSE = /^(pause|stop) listening$|^skysurfing (pause|sleep)$|^go to sleep$|^(arrête d'écouter|arrête de m'écouter|mets-toi en pause|pause|mets-toi en veille|en veille|rendors-toi|dors|bonne nuit|c'est bon merci|merci c'est bon|merci c'est tout)$/;
const RESUME = /^(resume|start) listening$|^skysurfing (resume|wake up)$|^wake up$|^(reprends|reprends l'écoute|écoute-moi|réveille-toi)$/;
native.on("partial", (e) => { lastPartial = e.t as number; if (!paused) native.hud(e.text as string, "listening"); });
native.on("final", (e) => {
  const h: Heard = { text: e.text as string, input: "voice", speechStart, lastPartial, final: e.t as number };
  speechStart = lastPartial = undefined;
  onFinal(h);
});
function onFinal(h: Heard) {
  h.text = plainWord(h.text);
  if (tutorial?.active && tutorial.handle(h.text)) return; // "pause", "resume", "stop" are for the tour while it's on
  if (TUTORIAL_ASK.test(h.text)) { startTutorial(); return; }
  const n = normalize(wakeCommand(h.text) ?? h.text);
  const voiceAsk = voiceRequest(wakeCommand(h.text) ?? h.text);
  if (HANDS_FREE && voiceAsk && (wakeCommand(h.text) !== null || Date.now() < awakeUntil)) { owner.asked(voiceAsk); return; }
  if (MODE === "wake" && QUIET(h.text)) { askedUntil = 0; fragment = null; void stopAll(h).then(goToSleep); return; }
  // Hands-free, the microphone also hears SkySurfing's own voice. "Stop" always counts.
  if (HANDS_FREE && !STOP.test(n) && isEcho(h.text, h.speechStart ?? 0, !!pendingConfirm)) return;
  if (MODE === "wake" && PAUSE.test(n)) { hush(); goToSleep(); return; } // its name wakes it again
  if (!paused && PAUSE.test(n)) { paused = true; native.hud("Paused. Say “resume listening”", "done"); console.log(dim("⏸ paused (say \"resume listening\")")); return; }
  if (paused) {
    if (RESUME.test(n)) { paused = false; native.hud("Listening", "done"); console.log(dim("▶ listening again")); }
    return;
  }
  // "stop" acts instantly, even while a question is open: it answers the question no and stops everything.
  if (STOP.test(n) && !takesBack(n)) { void stopAll(h); return; }
  // An answer to a confirm question is not a new command.
  // Its name followed by a whole sentence is one, though: the question is answered no and the new request runs.
  if (pendingConfirm && correction(wakeCommand(h.text) ?? h.text)) h.text = `Sky, ${requested}. ${wakeCommand(h.text) ?? h.text}`;
  else if (pendingConfirm && !otherOrder(h.text)) { pendingConfirm(h.text); return; }
  dropQuestion();
  if (MODE === "wake") {
    // Only "SkySurfing, …" is for SkySurfing; everything else is you talking to someone (or to another app).
    const command = wakeCommand(h.text);
    if (command === null && (h.speechStart ?? 0) > awakeUntil) return;
    // Its name wakes it for five minutes; after that only real requests do (see writeAudit), not talk around it.
    if (command !== null) stayAwake();
    h.text = command ?? h.text;
    if (!h.text.trim()) { native.hud("Oui ?", "listening"); speak("Oui ?"); return; }
    if (/^(?:(?:merci|merci beaucoup|bonjour|salut|coucou|d'accord|très bien|super|parfait|génial|nickel|ok|okay|voilà|s'il te pla[iî]t|euh+|hum+|hmm+|heu+|ben|bah|bon|alors|donc|ah|oh|oui|ouais)(?: |$))+$/.test(normalize(h.text)) && Date.now() > askedUntil) return;
  }
  // "Hello", "thanks", "ok": answered at once, never sent to a model (a small one answers a greeting with the last
  // thing it talked about).
  const answering = Date.now() < askedUntil;
  if (!answering && GREETING.test(n)) { native.hud("Oui ?", "done"); console.log(`⚡ ${h.text}  →  Oui ?`); return; }
  if (MODE === "ptt") { submit(h); return; } // a held key means a whole thought: no fragment guessing needed
  // A fragment said a moment ago ("open", pause, "wikipedia") is the start of this sentence.
  if (fragment && (h.speechStart ?? h.final) - fragment.final < 4000) { h.text = `${fragment.text} ${h.text}`; h.merged = fragment.text; h.speechStart = fragment.speechStart ?? h.speechStart; }
  fragment = null;
  const words = normalize(h.text).split(" ").filter(Boolean);
  if (!answering && GREETING.test(normalize(h.text))) { native.hud(`Ignored “${h.text}”`, "done"); writeAudit({ session: SESSION, ts: new Date().toISOString(), input: "voice", text: h.text, path: "ignored", ok: true, result: "greeting", steps: [], t: { routeMs: 0, actionsDoneMs: 0, afterStoppedMs: 0 } }); return; }
  if (!answering && (words.length <= 1 || (words.length <= 4 && DANGLING.test(h.text.trim()))) && !fastPlan(h.text) && !again(h.text, lastDone)) {
    if (words.length && knownApp(h.text.trim().replace(/[.!?…]+$/, ""), true)) h.text = `ouvre ${h.text}`; // an app's name alone: that app
    else { fragment = h; native.hud(`${h.text}…`, "listening"); setTimeout(() => finishFragment(h), 2500); return; }
  }
  // Said after a breath, before anything happened: it continues the command in flight, so merge instead of starting
  // over. Measured to where this speech began: the end of a long sentence comes many seconds later.
  // A whole order by itself ("ouvre Notes") is the next one, in its turn.
  if (lastClaude?.open && !fastPlan(h.text) && !lastClaude.task.actions.some((a) => a.status !== "validated") && (h.speechStart ?? h.final) - lastClaude.final < 2500) {
    lastClaude.superseded = true;
    lastClaude.task.cancel("Merged into the rest of the sentence");
    h.merged = lastClaude.text;
    h.text = `${lastClaude.text} ${h.text}`;
  }
  submit(h);
}
// A word alone, and nothing after it: done as it is, never left on the island without an answer.
function finishFragment(h: Heard) {
  if (fragment !== h) return;
  if (talkingSince) { setTimeout(() => finishFragment(h), 1000); return; }
  fragment = null;
  if (DANGLING.test(h.text.trim())) native.hud(`Je n'ai pas eu la fin : « ${h.text}… »`, "error");
  else submit(h);
}
native.on("hold", (e) => { if (!paused) native.hud(`… ${e.word}`, "listening"); });
native.on("listening", (e) => console.log(dim(`listening (${e.locale}, ${e.onDevice ? "on-device" : "server"} recognition, ${MODE === "ptt" ? "push-to-talk" : `${MODE} mode, ${SPEECH_SILENCE_MS}ms endpoint`})`)));
// "Any language" mode: the recording goes to Whisper, which says what was said and in which language.
native.on("ptt_audio", async (e) => {
  native.hud("Understanding…", "listening");
  const t0 = Date.now();
  try {
    const r = await transcribe(String(e.path));
    if (!r.text) { native.hud("Didn't catch that", "error"); return; }
    scene.language = r.language;
    console.log(dim(`   heard (${r.language ?? "?"}, ${Date.now() - t0}ms): ${r.text}`));
    native.hud(r.text, "listening");
    onFinal({ text: r.text, input: "voice", speechStart: t0 - Number(e.ms ?? 0), lastPartial: t0, final: Date.now() });
  } catch (err) { native.hud(`Speech recognition failed: ${err}`, "error"); }
});
native.on("ptt_down", () => { hush(); void scene.lookEarly(); brains?.connect(); native.hud(pendingConfirm ? "Answer: yes or no…" : `Listening… release ${pttKeyName()} to send`, "listening"); });
// Tells you why nothing was heard: no audio at all, a silent microphone, or speech it couldn't make out.
let lastPtt: { buffers: number; peak: number; mic: string; engineRunning: boolean } | null = null;
native.on("ptt_up", (e) => { lastPtt = e as never; });
native.on("ptt_empty", () => {
  const p = lastPtt;
  const why = !p ? "Didn't hear anything"
    : !p.engineRunning || p.buffers === 0 ? `No audio from the microphone (${p.mic}). Check it isn't in use or muted.`
    : p.peak < 0.01 ? `Microphone “${p.mic}” is silent (level ${p.peak.toFixed(3)}). Check System Settings → Sound → Input.`
    : `Heard sound (level ${p.peak.toFixed(2)}) but no words. Speak a little longer?`;
  native.hud(why, "error");
  console.log(dim(`   nothing recognised: ${why}`));
});
native.on("audio_restart", (e) => console.log(dim(`   microphone reconnected (${e.reason})`)));
native.on("audio_error", (e) => console.log(`microphone problem: ${e.error}`));
native.on("speech_failed", (e) => { const why = e.reason === "dictation" ? "macOS Dictation is off. Turn it on in System Settings, Keyboard" : speechFailure(e.reason === "disk" ? 0 : Infinity); console.log(`${why} (${e.code}).`); native.hud(why, "error"); });
native.on("no_mic", () => { console.log("No microphone connected (is your headset on?). SkySurfing will start listening as soon as one connects; typing works meanwhile."); native.hud("No microphone. Connect your headset", "error"); });
native.on("mic_connected", (e) => { console.log(dim(`microphone connected: ${e.mic}. Listening.`)); native.hud(`Listening on ${e.mic}`, "done"); });
native.on("mic_lost", (e) => { console.log(`microphone disconnected: ${e.mic}. Waiting for it to come back…`); native.hud(`${e.mic} disconnected`, "error"); });
native.on("exit", (code) => { console.error(`skyd exited (${code})`); process.exit(1); });

// The tour: once, after setup, the first time SkySurfing starts with voice; again whenever you ask for it.
const TUTORIAL_DONE = path.join(SKY_HOME, "tutorial-done");
const TUTORIAL_ASK = /\b(show me the|start the|replay the|play the) tutorial\b|^tutorial$|\bhow do i use (you|skysurfing)\b/i;
let tutorial: Tutorial | null = null;
function startTutorial() {
  const [w, h] = (process.env.SKY_SCREEN ?? "1920x1080").split("x").map(Number);
  tutorial = new Tutorial(native, pttKeyName(), w, h, () => { try { writeFileSync(TUTORIAL_DONE, new Date().toISOString()); } catch {} });
  tutorial.start();
}
console.log(`SkySurfing ready · ${brains ? brains.describe() : "native commands only"} · logging to ${LOG} (session ${SESSION}). ${VOICE ? "Speak, or type" : "Type"} a command; Ctrl+C quits.`);
if (STOP_KEY && STOP_KEY !== "off") console.log(dim(`Emergency stop: ${STOP_KEY} (from any app) stops everything SkySurfing is doing.`));
if (VOICE) console.log(MODE === "ptt"
  ? `Hold ${pttKeyName()} while you talk; release to send. (Change this with npm run setup.)`
  : MODE === "wake" ? "Start commands with \"Sky, …\". Everything else is ignored."
  : dim("Say \"pause listening\" before talking to anyone else; \"resume listening\" to continue."));

if (VOICE && !existsSync(TUTORIAL_DONE)) setTimeout(startTutorial, 800);

// Typed commands take the same path. The packaged app submits them through its native UI instead.
// Announce readiness before optional voice authorization, which may wait for a user response.
native.on("desktop_input", (e) => onLine(String(e.text ?? "")));
if (APP_MODE) void native.call("desktop_event", { name: "orchestrator_ready", data: { ready: true } }).catch(() => {});
// Hands-free (always or wake): the voice pipeline in src/voice/listen.ts. Push-to-talk, "any language" speech and
// SKY_VOICE=classic keep skyd's own listener.
let forSky = false;
let mapAt = 0;
// ---------- only its owner's voice (src/voice/owner.ts) ----------
const EAR = earInstalled() && LOCALE.startsWith("fr");
let whose: boolean | undefined; // the sentence being said: the owner's, someone else's, or too early to tell
const owner = new Owner({ installed: EAR, stayAwake, show: (t, state) => native.hud(t, state), log: (t) => console.log(dim(`   ${t}`)),
  reading: (l) => { if (APP_MODE) void native.call("desktop_event", { name: "voiceLearning", data: l }).catch(() => {}); },
  tell: (t, state = "done") => { native.hud(t, state); speak(t); console.log(dim(`   ${t}`)); }, cancels: (t) => STOP.test(normalize(t)) || QUIET(t) });
// Every finished sentence passes here first. False: it is dropped.
function mine(voice: number[] | null, ms: number, text: string): boolean {
  const verdict = owner.judge(voice, ms, text, () => isEcho(text, speechStart ?? 0, false), !!pendingConfirm || Date.now() < askedUntil);
  if (verdict === "no") {
    notMine();
    // Called by its name, it always answers: said nothing, an order ignored looks like one it never heard.
    const called = wakeCommand(text) !== null;
    if (voice && (called || (owner.near && ms >= 1000 && Date.now() < awakeUntil))) native.hud(called ? "Je n'ai pas reconnu ta voix. Répète, ou relis les phrases dans Réglages › Voix" : "Je n'ai pas reconnu ta voix. Répète un peu plus fort", "error");
    if (pendingConfirm) native.hud(pendingShown, "confirm"); // the question stays on the screen
    if (!voice && ms >= 1000) native.hud("Je ne peux pas encore vérifier ta voix, réessaie dans un instant", "error"); // the ear is starting, or broken
  }
  return verdict === "yes";
}
function notMine() { talking(false); speechStart = lastPartial = undefined; ahead.reset(); native.hud("", Date.now() < awakeUntil ? "awake" : "asleep"); nothingSaid(); } // its reply starts again
const HANDS_FREE = VOICE && MODE !== "ptt" && process.env.SKY_VOICE !== "classic" && process.env.SKY_STT !== "whisper" && existsSync(VOICELAB);
if (HANDS_FREE) {
  console.log(dim("starting the microphone (first run: allow Microphone and Speech Recognition)…"));
  const spokenNames = [...(process.env.SKY_NAMES ?? "").split(",").map((s) => s.trim()).filter(Boolean), ...installedApps()];
  const whisper = !EAR && process.env.SKY_WHISPER_FALLBACK !== "0" && !lowOnRoom();
  const r = await startHandsFree({ locale: LOCALE, server: !LOCAL_ONLY, hints: speechHints(), whisper, file: process.env.SKY_VOICE_FILE, ear: EAR, mine,
    fix: (t) => fixNames(t, spokenNames),
    forSky: (t) => wakeCommand(t) !== null || (!!owner.print && Date.now() < awakeUntil),
    onWhose: (v) => { if (!owner.print || owner.learning) return; whose = owner.early(v); if (!whose) notMine(); },
    onProblem: (t) => native.hud(t, "error"),
    onNothing: () => { talking(false); ahead.reset(); nothingSaid(); },
    onVoice: () => talking(true),
    onSpeechStart: () => { whose = undefined; speechStart = Date.now(); forSky = false; if (MODE !== "wake") void scene.lookEarly(); },
    onPartial: (t) => {
      if (whose === false || owner.learning) return;
      lastPartial = Date.now();
      if (othersWords(t)) cutIn();
      if (paused || isEcho(t, speechStart ?? 0, false)) return;
      // Waiting for its name, SkySurfing shows and prepares nothing for talk that isn't meant for it.
      if (!talkingSince) talking(true); // words, not just a noise
      if (!forSky && (MODE !== "wake" || pendingConfirm || Date.now() < awakeUntil || wakeCommand(t) !== null)) { forSky = true; mapAt = Date.now(); if (MODE === "wake") void scene.lookEarly(); }
      else if (forSky && Date.now() - mapAt > 5000) { mapAt = Date.now(); void scene.lookEarly(); } // a long sentence: the map of the screen lasts 8 s
      if (forSky && (!owner.print || whose || owner.recently(20_000) || wakeCommand(t) !== null)) native.hud(t, "listening"); // shown, not obeyed yet
      if (forSky) brains?.connect();
      if (forSky && (!owner.print || whose)) ahead.hear(t); // nothing opens before the voice is known to be the owner's
    },
    onHold: (w) => { if (!paused && forSky) native.hud(`… ${w}`, "listening"); },
    onHeard: (v) => { wordsFollowed(); const said = ahead.take(); speechStart = lastPartial = undefined; onFinal({ text: v.text, input: "voice", speechStart: v.speechStart, lastPartial: v.lastPartial, final: v.final, hearing: v.hearing, ahead: said }); talking(false); },
    onMic: (name) => native.hud(name === null ? "Aucun micro : branche ton casque" : `Micro prêt : ${name}`, name === null ? "error" : "done"),
    log: (m) => console.log(dim(`   ${m}`)) });
  owner.ready = r.earReady;
  if (r.ok) console.log(dim(`listening hands-free on ${r.mic} (${LOCALE}; the end of a sentence is found from the audio${whisper ? "; whisper is asked when the words aren't a command" : ""})`));
  else console.log(`Voice is off: ${r.error}. Type commands instead.`);
} else if (VOICE) {
  console.log(dim("starting the microphone (first run: click Allow on the Speech Recognition and Microphone prompts)…"));
  // This way of listening never checks who speaks. With a held key nothing needs checking.
  if (MODE !== "ptt" && loadPrint()) { const t = "Ce mode d'écoute ne reconnaît pas ta voix : j'obéis à tout le monde."; native.hud(t, "error"); speak(t); console.log(dim(`   ${t}`)); }
  const [r, werr] = await Promise.all([
    native.call("listen", { on: true, locale: LOCALE, silenceMs: SPEECH_SILENCE_MS, mode: MODE, onDeviceOnly: LOCAL_ONLY, hints: speechHints(),
      pttKeyCode: Number(process.env.SKY_PTT_KEYCODE ?? "61"), stt: process.env.SKY_STT === "whisper" ? "whisper" : "apple" }, 120000),
    process.env.SKY_STT === "whisper" ? startWhisper() : Promise.resolve(null),
  ]);
  if (!r.ok) console.log(`Voice is off: ${r.error}. Type commands instead.`);
  if (werr) console.log(`Any-language speech is off: ${werr}.`);
  else if (process.env.SKY_STT === "whisper") console.log(dim("speech: any language, detected automatically (whisper.cpp, on this Mac)"));
}

const rl = APP_MODE ? null : createInterface({ input: process.stdin });
// SKY_INPUT=<fifo>: commands can also arrive through a pipe (recorded demos drive SkySurfing this way).
if (process.env.SKY_INPUT) createInterface({ input: createReadStream(process.env.SKY_INPUT) }).on("line", onLine);
rl?.on("line", onLine);
function onLine(line: string) {
  const text = plainWord(line.trim());
  if (!text) return;
  const voiceAsk = voiceRequest(text);
  if (voiceAsk && (HANDS_FREE || voiceAsk === "forget")) { owner.asked(voiceAsk); return; }
  if (PAUSE.test(normalize(text))) { paused = true; console.log(dim("⏸ voice paused (type \"resume listening\")")); return; }
  if (RESUME.test(normalize(text))) { paused = false; console.log(dim("▶ voice listening again")); return; }
  // "voice:<ms>:<words>" plays a spoken command through the voice pipeline: the island shows the words arriving
  // over <ms>, as push-to-talk would, then it is handled exactly like speech (demos and tests without a microphone).
  if (!text.startsWith("voice:")) {
    if (tutorial?.active && tutorial.handle(text)) return;
    if (TUTORIAL_ASK.test(text)) { startTutorial(); return; }
  }
  const sim = text.match(/^voice:(\d+)(?:\+(\d+))?:(.+)$/); // "voice:<ms>+<ms>:": the second is the silence after the last word
  if (sim) { void simulateVoice(sim[3], Number(sim[1]), Number(sim[2] ?? 120)); return; }
  if (MODE === "wake" && QUIET(text)) { askedUntil = 0; void stopAll({ text, input: "typed", final: Date.now() }).then(goToSleep); return; }
  if (STOP.test(normalize(text)) && !takesBack(normalize(text))) { void stopAll({ text, input: "typed", final: Date.now() }); return; }
  if (pendingConfirm && !otherOrder(text)) { pendingConfirm(text); return; }
  dropQuestion();
  submit({ text, input: "typed", final: Date.now() });
}
async function simulateVoice(words: string, ms: number, silence: number) {
  const start = Date.now();
  native.hud(`Listening… release ${pttKeyName()} to send`, "listening");
  void scene.lookEarly();
  const list = words.split(" ");
  for (let i = 1; i <= list.length; i++) {
    await new Promise((r) => setTimeout(r, ms / list.length));
    lastPartial = Date.now();
    native.hud(list.slice(0, i).join(" "), "listening");
    ahead.hear(list.slice(0, i).join(" "));
  }
  await new Promise((r) => setTimeout(r, silence)); // the key comes up
  onFinal({ text: words, input: "voice", speechStart: start, lastPartial, final: Date.now(), ahead: ahead.take() });
}
rl?.on("close", () => {
  if (VOICE) return;
  const quit = setInterval(() => { if (inflight === 0) { clearInterval(quit); native.close(); process.exit(0); } }, 100);
});
function shutdown() { native.close(); stopWhisper(); process.exit(0); }
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
