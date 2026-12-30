// Runs a plan with no model in it: a fast-path command, or an intent a local model extracted. Fills in the browser and
// app the user means, checks every step against the shared policy before the first one runs, tries an open tab first
// when the plan prefers one, runs the steps in order, stops at the first failure, and checks each outcome afterwards.
import { noteDry } from "../mac/undo.ts";
import type { Plan } from "./fastpath.ts";
import type { Native, Reply } from "../mac/native.ts";
import type { Step } from "../core/trace.ts";
import { checkStep, type Origin } from "../safety/policy.ts";
import type { Task } from "../core/task.ts";
import { before, check, outcome, type Check, type Outcome } from "./verify.ts";
import { resolveApp } from "./names.ts";
import { frenchToEnglish } from "./french.ts";
import { BEHIND, runMac, type MacArgs, type MacResult } from "../mac/actions.ts";

export type FastRun = { steps: (Step & { check?: Check; uncertain?: boolean })[]; error?: string; waited: number; uncertain: boolean; switchedTab?: string; label: string; outcome: Outcome; say?: string; watch?: Watch }; // say: words to read to the user (Claude's answer)
export type Watch = { app: number; who: string; sent: string; url: string }; // a conversation to tell the end of; app: its pid
type FocusLike = { ensure(): Promise<{ ok: boolean; switchedTo?: string; error?: string }> };

export async function executePlan(plan: Plan, o: {
  native: Pick<Native, "call">; focus: FocusLike; browser?: string; app?: string; dry?: boolean; stopped?: () => boolean; t0?: number;
  task?: Task; userCommand?: string; origin?: Origin; verify?: boolean;
}): Promise<FastRun> {
  const t0 = o.t0 ?? performance.now();
  const verify = o.verify ?? !o.dry;
  plan = { ...plan, steps: plan.steps.map((s) => ({ ...s })) }; // filled in below; the caller's plan stays as it was
  // Nothing has run yet: a model gets the same words (handOff).
  const refused = (action: string, error: string): FastRun => ({ label: plan.label, error, waited: 0, uncertain: false, outcome: "failed", steps: [{ action, target: "", at: 0, ms: 0, ok: false, error }] });
  const inClaude = /^claude\b/i.test(o.app ?? "");
  if (plan.only === "claude" && !inClaude) return refused("focus", "Claude isn't the app in front");
  // "Claude" with no more said is the copy in front. "écris …" there goes in its message field.
  if (inClaude) {
    if (plan.steps.some((s) => s.args?.app === "Claude")) for (const s of plan.steps) {
      if (s.args?.app === "Claude") s.args = { ...s.args, app: o.app };
      if (s.cmd === "open_app" && s.args?.name === "Claude") s.args = { ...s.args, name: o.app };
    }
    for (const s of plan.steps) {
      if (s.cmd === "type" && !s.args?.app) s.args = { ...s.args, app: o.app };
      if (s.cmd === "quit_app" && /^claude$/i.test(String(s.args?.name))) s.args = { ...s.args, name: o.app };
    }
  }
  for (const s of plan.steps) {
    if (s.cmd === "switch_tab" || s.cmd === "find_text") s.args = { ...s.args, app: s.args?.app ?? o.browser };
    if (s.cmd === "press_text" || s.cmd === "point") s.args = { ...s.args, app: s.args?.app ?? o.app };
    // a site or search opens in the browser you're using, not just the system default
    if (s.cmd === "open_url" && !s.args?.app && o.browser) s.args = { ...s.args, app: o.browser };
  }
  // Spoken app names are matched to installed apps ("hero spelt K I R O" is Kiro). "open app" names no app.
  for (const s of plan.steps) {
    if ((s.cmd !== "open_app" && s.cmd !== "quit_app") || typeof s.args?.name !== "string" || s.args.profile) continue;
    const r = resolveApp(s.args.name);
    if ("generic" in r) return { label: plan.label, error: "Which app? Say its name.", waited: 0, uncertain: false, outcome: "failed",
      steps: [{ action: "open_app", target: s.args.name, at: 0, ms: 0, ok: false, check: "failed", error: "Which app? Say its name." }] };
    // Each copy of Claude is another account: one that isn't here is never replaced by a neighbour.
    if (/^claude \S/i.test(s.args.name) && (!("name" in r) || plain(r.name) !== plain(s.args.name))) return refused(s.cmd, `no app named ${s.args.name}`);
    // One order of several names an app that isn't here: none of them starts.
    if ("unknown" in r && plan.steps.length > 1) return refused("open_app", `no app named ${s.args.name}`);
    if ("name" in r && r.changed) {
      const was = s.args.name, same = (x: unknown) => (x === was ? r.name : x);
      for (const x of plan.steps) x.args = { ...x.args, ...(x.args?.app === was ? { app: r.name } : {}), ...(Array.isArray(x.args?.apps) ? { apps: x.args.apps.map(same) } : {}) };
      s.args = { ...s.args, name: r.name };
    }
  }
  // The whole plan is checked before its first step, so a refused later step can't leave the first ones half done.
  const words = o.userCommand ?? o.task?.userCommand ?? "";
  // "colle" asks for the clipboard as plainly as "paste", the word the policy knows.
  const said = frenchToEnglish(words) === "paste" ? `${words} (paste)` : words;
  for (const s of plan.steps) {
    const v = checkStep(s, { userCommand: said, origin: o.origin ?? "user" });
    if (v.kind !== "ok") return { label: plan.label, error: v.reason, waited: 0, uncertain: false, outcome: "blocked",
      steps: [{ action: s.cmd, target: String(Object.values(s.args ?? {})[0] ?? ""), at: 0, ms: 0, ok: false, safety: "blocked", error: v.reason }] };
  }
  if (plan.preferTab && o.browser && !o.dry && !o.stopped?.()) {
    const at = performance.now();
    const r = await o.native.call("switch_tab", { app: o.browser, query: plan.preferTab });
    if (r.ok) return { label: `Switched to the ${plan.preferTab} tab`, switchedTab: String(r.tab ?? ""), waited: 0, uncertain: false, outcome: "unverified",
      steps: [{ action: "switch_tab", target: String(r.tab ?? ""), at: Math.round(at - t0), ms: r.ms, ok: true, check: "unverified" }] };
  }
  const steps: FastRun["steps"] = [];
  let waited = 0, error: string | undefined, uncertain = false, cancelled = false, say: string | undefined, watch: Watch | undefined;
  const halted = () => !!(o.stopped?.() || o.task?.cancelled);
  for (const [n, s] of plan.steps.entries()) {
    const at = performance.now();
    const target = s.cmd === "type" ? "" : s.cmd === "mac" ? String(s.args?.action) : String(Object.values(s.args ?? {})[0] ?? "");
    if (halted()) { cancelled = true; error = "Stopped"; steps.push({ action: s.cmd, target, at: Math.round(at - t0), ms: 0, ok: false, safety: "blocked", error }); break; }
    if (s.cmd === "wait") {
      const next = plan.steps[n + 1], to = String(next?.args?.app ?? "");
      if (o.dry) continue;
      if (next?.cmd !== "type" || !/^claude\b/i.test(to)) { await nap(Number(s.args?.ms ?? 0)); continue; }
      if (await newSession(o.native, to, Number(s.args?.ms ?? 0))) continue;
      error = "the new session didn't open"; steps.push({ action: s.cmd, target: to, at: Math.round(at - t0), ms: Math.round(performance.now() - at), ok: false, error }); break;
    }
    if ((s.cmd === "key" || s.cmd === "type") && !s.args?.app) {
      const f = await o.focus.ensure();
      if (!f.ok) { steps.push({ action: "focus", target: "", at: Math.round(at - t0), ms: Math.round(performance.now() - at), ok: false, error: f.error }); error = f.error; break; }
      if (f.switchedTo) steps.push({ action: "focus", target: f.switchedTo, at: Math.round(at - t0), ms: Math.round(performance.now() - at), ok: true });
    }
    // Closing asks first, and answering may put SkySurfing in front: name the app now so your yes is for this window.
    if (s.cmd === "key" && !o.dry && !s.args?.app && /^cmd\+(shift\+)?w$/.test(String(s.args?.combo ?? ""))) {
      const { name } = await o.native.call("frontmost");
      if (typeof name === "string" && name) s.args = { ...s.args, app: name };
    }
    const rec = o.task?.begin(s.cmd, target, s.args ?? {});
    if (rec && "refused" in rec) {
      if (rec.already) { steps.push({ action: s.cmd, target, at: Math.round(at - t0), ms: 0, ok: true, check: "already", error: "already done: skipped" }); continue; }
      error = rec.refused; steps.push({ action: s.cmd, target, at: Math.round(at - t0), ms: 0, ok: false, safety: "blocked", error }); break;
    }
    const b = verify ? await before(o.native, s.cmd, s.args) : {};
    const app = String(s.args?.app ?? ""), ofClaude = /^claude\b/i.test(app);
    const r: Reply = o.dry ? { id: 0, ok: true, ms: 0 }
      : s.cmd === "type" && ofClaude ? await writeMessage(o.native, app, String(s.args?.text ?? ""), plan.steps.slice(n + 1).some(isSend), halted)
      : s.cmd === "text" && s.args?.answer ? await readAnswer(o.native, app, String(plan.steps.slice(0, n).findLast((x) => x.cmd === "type")?.args?.text ?? ""), halted)
      : isSend(s) && ofClaude && !plan.steps.slice(0, n).some((x) => x.cmd === "type") && !(await messageField(o.native, app))?.chars ? { id: 0, ok: false, ms: 0, error: "Nothing is written in Claude's message field" }
      : s.cmd === "cowork" ? await openCowork(o.native, app, halted)
      : s.cmd === "stop_answer" ? await stopAnswer(o.native, s.args?.app as string | number)
      : s.cmd === "watch" ? await startWatch(o.native, app, plan.steps.slice(0, n).some((x) => x.cmd === "cowork"), halted)
      : isSend(s) && ofClaude ? await send(o.native, app, s.args ?? {}, String(plan.steps.slice(0, n).findLast((x) => x.cmd === "type")?.args?.text ?? ""), halted)
      : s.cmd === "mac" ? macReply(await runMac(String(s.args?.action), (s.args?.with ?? {}) as MacArgs, { native: o.native, said: words }), at)
      : await o.native.call(s.cmd, s.args ?? {});
    if (s.cmd === "watch" && r.ok && !o.dry) watch = { app: Number(r.pid), who: String(s.args?.who), url: String(r.url), sent: String(plan.steps.slice(0, n).findLast((x) => x.cmd === "type")?.args?.text ?? "") };
    if (typeof r.say === "string") say = r.say;
    if (s.cmd === "open_app" && r.ok) {
      // From here on "Claude" is the copy that came forward, even if you click on another one meanwhile.
      if (s.args?.name === "Claude" && /^claude \S/i.test(String(r.name))) for (const x of plan.steps.slice(n + 1)) if (x.args?.app === "Claude") x.args = { ...x.args, app: r.name };
      // An app that was just started takes no keys before it has a window of its own.
      if (r.launched && n < plan.steps.length - 1) for (let i = 0; i < 50 && !halted(); i++) {
        const w = await o.native.call("front_window", {}, 800);
        if (w.title && plain(String(w.app)) === plain(String(r.name))) break;
        await nap(100);
      }
    }
    if (rec) o.task!.finish(rec, r);
    if (o.dry) {
      console.log(`   [dry] ${s.cmd} ${JSON.stringify(s.args ?? {})}`);
      if (/^(?:undo|redo)_/.test(target)) await runMac(target, {}, { native: o.native, said: words }); else noteDry(s.cmd === "mac" ? target : s.cmd, s.cmd === "mac" ? (s.args?.with as object) : s.args);
    }
    waited += r.waitMs ?? 0;
    if (r.uncertain) uncertain = true;
    const dispatchedMs = Math.max(0, Math.round(performance.now() - at) - (r.waitMs ?? 0));
    const c: Check | undefined = verify && r.ok ? await check(o.native, s.cmd, s.args ?? {}, r, b) : undefined;
    if (rec && c) rec.verification = c === "already" ? "verified" : c;
    if (rec && c === "verified") rec.status = "verified_success";
    if (rec && c === "failed") rec.status = "verified_failed";
    steps.push({ action: s.cmd, safety: r.safety, waitMs: r.waitMs, target, at: Math.round(at - t0), ms: dispatchedMs, ok: r.ok, error: r.error, check: c, uncertain: r.uncertain });
    if (!r.ok) { error = r.error ?? "Action failed"; break; }
    if (c === "failed") { error = `${s.cmd} didn't take effect`; break; }
  }
  if (!error && !o.dry && !halted() && steps.some((s) => !/^(?:open_app|open_url|quit_app|volume|appearance|mac|tile|cowork|watch|stop_answer)$/.test(s.action)) && !BEHIND.test(words)) await o.native.call("present", {}, 2500); // what was asked for ends up in front
  return { steps, error, waited, uncertain, label: plan.label, outcome: outcome(steps, cancelled), ...(say ? { say } : {}), ...(watch ? { watch } : {}) };
}

const macReply = (r: MacResult, at: number): Reply => ({ id: 0, ms: Math.round(performance.now() - at), ...r } as Reply);

// ---------- the Claude app, without a model ----------
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const plain = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f\u200e]/g, "").toLowerCase();
const isSend = (s: { cmd: string; args?: Record<string, unknown> }) => s.cmd === "key" && s.args?.combo === "return";
type Field = { ref: string; chars: number; value?: string }; // value: its first 60 characters, when read from a snapshot
// The one place to write in the window, with the keyboard in it, or nothing when that isn't certain.
// ponytail: the snapshot below serves a skyd without the "field" command; delete it once every build has it.
async function messageField(native: Pick<Native, "call">, app: string, waitMs = 0): Promise<Field | undefined> {
  const f = await native.call("field", { app, focus: true, wait: waitMs }, waitMs + 2000);
  if (f.ok && f.ref) return f.focused === false ? undefined : { ref: String(f.ref), chars: Number(f.chars ?? 0) };
  if (!/unknown cmd/.test(f.error ?? "")) return undefined;
  for (const until = performance.now() + waitMs; ;) {
    const tree = String((await native.call("snapshot", { app, max: 220 }, 2000)).tree ?? "");
    const all = [...tree.matchAll(/^\[(\w+)\] TextArea(?: "([^"]*)")?(?: ="([\s\S]*?)")?$/gm)].map((m) => ({ ref: m[1], label: m[2] ?? "", value: m[3] ?? "", chars: (m[3] ?? "").length }));
    const named = all.filter((x) => /claude|message|prompt|répon|reply|écri|write/i.test(x.label));
    const one = all.length === 1 ? all[0] : named.length === 1 ? named[0] : undefined;
    if (one || performance.now() > until) return one;
    await nap(150);
  }
}
// After cmd+n: is the empty conversation really there? Without that, the message would go to the one before.
async function newSession(native: Pick<Native, "call">, app: string, ms: number): Promise<boolean> {
  const f = await native.call("field", { app, new: true, focus: true, wait: 4000 }, 6000);
  if (f.ok || !/unknown cmd/.test(f.error ?? "")) return f.ok;
  await nap(ms);
  const t = await native.call("text", { app, max: 60_000 }, 5000);
  return t.ok && !/Vous avez dit|You said/.test(String(t.text ?? ""));
}
// Puts the words in the message field and looks that they are there. Sent at once, they replace a draft, as the model
// is told to do; only written, they are typed after it, so two "écris …" in a row don't lose the first.
async function writeMessage(native: Pick<Native, "call">, app: string, text: string, sending: boolean, halted: () => boolean): Promise<Reply> {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
  const field = await messageField(native, app, 1800);
  if (halted()) return { id: 0, ok: false, ms: ms(), safety: "blocked", error: "Stopped" };
  if (!field) return { id: 0, ok: false, ms: ms(), error: "Claude's message field wasn't found" };
  if (field.chars && !sending) return native.call("type", { text, app });
  const r = await native.call("set_value", { ref: field.ref, text });
  if (!r.ok) return r;
  for (let i = 0; i < 6; i++) {
    const now = await messageField(native, app);
    if (now && (now.value === undefined ? Math.abs(now.chars - text.length) <= 2 : now.value.replace(/\s+/g, " ").startsWith(text.slice(0, 40)))) return { ...r, ms: ms() };
    await nap(100);
  }
  return { id: 0, ok: false, ms: ms(), error: "the words didn't land in Claude's message field" };
}
// Presses Return. A page that was still loading renames its field between the check and the key, and skyd then refuses
// (nothing was pressed): once more, only if the keyboard is still in the message field with the same words in it.
async function send(native: Pick<Native, "call">, app: string, args: Record<string, unknown>, text: string, halted: () => boolean): Promise<Reply> {
  const r = await native.call("key", args);
  if (r.ok || !/^Target changed/.test(r.error ?? "") || halted()) return r;
  const f = await messageField(native, app, 1000);
  return f && (text ? Math.abs(f.chars - text.length) <= 2 : f.chars > 0) && !halted() ? native.call("key", args) : r;
}
// What Claude answered last, in the window's text, short enough to be said: null while there is no answer yet.
// The page announces an answer (its first words, twice), then shows it, the time, and the message field with its buttons.
export function lastAnswer(text: string): string | null {
  const you = Math.max(text.lastIndexOf("Vous avez dit"), text.lastIndexOf("You said"));
  const after = you < 0 ? undefined : text.slice(you).split(/^#* *Claude (?:a répondu|responded|said)\s*:?/m).slice(1).at(-1);
  if (after === undefined) return null;
  const flat = (x: string) => x.replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  const lines = after.replace(/\n\[field\][\s\S]*$/, "").replace(/\n\d{1,2}:\d{2}(?: [AP]M)?\s*$/, "").replace(/\n(?:Vous avez interrompu|You interrupted)[^\n]*$/, "")
    .split("\n").filter((l, i, all) => !(l.startsWith("#") && l.replace(/^#+ */, "") === all[i + 1])); // a title is there twice too
  const said = flat(lines[0]).replace(/(?:…|\.{3})$/, "");
  if (said && flat(lines.slice(1).join(" ")).startsWith(said)) lines.shift();
  const words = lines.join("\n").replace(/```[\s\S]*?(?:```|$)/g, " ").split("\n").filter((l) => !/^\[(?:field|link)\]/.test(l)).join(" ").replace(/[#*`]/g, "").replace(/\s+/g, " ").trim();
  if (!words) return null;
  if (words.length <= 380) return words;
  const part = words.slice(0, 340), end = Math.max(part.lastIndexOf(". "), part.lastIndexOf("? "), part.lastIndexOf("! "));
  return `${end > 80 ? part.slice(0, end + 1) : `${part.slice(0, part.lastIndexOf(" "))}.`} La suite est à l'écran.`;
}
// Waits for Claude to finish (40 s at most), then reads the end of the conversation. sent: the message just sent, which
// must be the last one there: an older answer is never read as the new one.
async function readAnswer(native: Pick<Native, "call">, app: string, sent: string, halted: () => boolean): Promise<Reply> {
  const t0 = performance.now(), ms = () => Math.round(performance.now() - t0), fail = (error: string): Reply => ({ id: 0, ok: false, ms: ms(), error });
  const flat = (x: string) => x.replace(/\s+/g, " ").toLowerCase();
  const mine = (t: string) => !sent || flat(t.slice(Math.max(t.lastIndexOf("Vous avez dit"), t.lastIndexOf("You said"), 0))).includes(flat(sent).slice(0, 40));
  for (let before = "", same = 0; ;) {
    let r = await native.call("wait_for", { app, for: "answer", max: 40_000 - ms(), chars: 60_000 }, 43_000);
    const old = !r.ok && /unknown cmd/.test(r.error ?? "");
    if (old) r = await native.call("text", { app, max: 60_000 }, 5000);
    if (halted()) return { id: 0, ok: false, ms: ms(), safety: "blocked", error: "Stopped" };
    if (!r.ok) return r;
    if (r.truncated) return fail("the conversation is too long to read its end");
    const now = String(r.text ?? ""), say = mine(now) ? lastAnswer(now) : null;
    same = now === before ? same + 1 : 0; before = now;
    if (say && (old ? same >= 3 : r.finished !== false)) return { id: r.id, ok: true, ms: ms(), say };
    if (ms() > 39_000 || (!sent && !say && same >= 2 && !/Vous avez dit|You said/.test(now))) return fail(say ? "Claude is still writing" : "Claude hasn't answered yet");
    await nap(500);
  }
}

// ---------- Claude Cowork: a task of its own ----------
const failed = (error: string): Reply => ({ id: 0, ok: false, ms: 0, error });
const pageOf = async (native: Pick<Native, "call">, app: string | number) => String((await native.call("text", { app, max: 200 }, 3000)).url ?? "");
// Two pages, seen on 2026-12-29: /task/new, or in newer accounts /new, shared with ordinary chats, with a Cowork switch.
const PROVISIONAL = /\/cowork\/(?:local|cse)_/; // a new task goes through these for a second or two, then to /chat/<id>
const NEW_TASK = /^https:\/\/[^/]+\/(?:task\/)?new\/?(?:[?#]|$)/;
async function onNewTask(native: Pick<Native, "call">, app: string): Promise<boolean> {
  const url = await pageOf(native, app);
  if (!NEW_TASK.test(url)) return false;
  return /\/task\//.test(url) || /RadioButton "Cowork" ="1"/.test(String((await native.call("snapshot", { app, max: 900 }, 4000)).tree ?? ""));
}
// The Claude app's own link for an empty Cowork task. With several copies running it could reach another account, so
// nothing is written before this copy's window shows that page.
async function openCowork(native: Pick<Native, "call">, app: string, halted: () => boolean): Promise<Reply> {
  const r = await native.call("open_url", { url: "claude://cowork/new", app });
  if (!r.ok) return r;
  for (const until = performance.now() + 8000; performance.now() < until; await nap(150)) {
    if (halted()) return { ...failed("Stopped"), safety: "blocked" };
    if (await onNewTask(native, app)) return r;
  }
  return failed("Cowork ne s'est pas ouvert dans cette fenêtre de Claude, rien n'a été écrit");
}
// The control beside the message field, by its exact name: a conversation in the sidebar may have "arrêter" in its title.
async function stopAnswer(native: Pick<Native, "call">, app: string | number): Promise<Reply> {
  const tree = String((await native.call("snapshot", { app, max: 900 }, 4000)).tree ?? "");
  const ref = [...tree.matchAll(/^\[(\w+)\] Button "([^"]*)"/gm)].findLast((m) => /^(?:stop|interrupt|arrêter|interrompre)(?: (?:la |the )?(?:réponse(?: de claude)?|response|claude|claude[’']s response|session))?$/i.test(m[2]))?.[1];
  return ref ? native.call("press", { ref }) : failed("rien n'est en cours");
}
// Which conversation to watch. After a new task was sent: the page it moved to, which also shows that it was taken.
async function startWatch(native: Pick<Native, "call">, app: string, isNew: boolean, halted: () => boolean): Promise<Reply> {
  const f = await native.call("field", { app });
  if (!f.ok || !f.pid) return failed("aucune conversation à suivre");
  for (let was = "", until = performance.now() + 10_000; performance.now() < until; await nap(400)) {
    if (halted()) return { ...failed("Stopped"), safety: "blocked" };
    const url = await pageOf(native, Number(f.pid));
    if (url && !(isNew && NEW_TASK.test(url)) && (!isNew || url === was)) return { ...f, url };
    was = url;
  }
  return failed(isNew ? "Cowork n'a pas pris la demande, regarde sa fenêtre" : "aucune conversation à suivre");
}
// Waits, in short looks so the Mac stays free, until that conversation has its answer. undefined: stopped. While
// another conversation is shown in that window, it says nothing: the end of the wrong one would be announced.
export async function untilDone(native: Pick<Native, "call">, w: Watch, halted: () => boolean, pause = 2500, max = 2 * 3600_000): Promise<{ say?: string; error?: string } | undefined> {
  const flat = (x: string) => x.replace(/\s+/g, " ").toLowerCase();
  for (const until = performance.now() + max; performance.now() < until; await nap(pause)) {
    if (halted()) return undefined;
    const r = await native.call("wait_for", { app: w.app, for: "answer", max: 1800, chars: 60_000 }, 6000);
    if (halted()) return undefined;
    if (/not running/.test(r.error ?? "")) return { error: "Claude was closed" };
    if (!r.ok || r.finished !== true) continue;
    const text = String(r.text ?? ""), say = lastAnswer(text), ours = !w.sent || flat(text).includes(flat(w.sent).slice(0, 40)), url = await pageOf(native, w.app);
    if (url !== w.url) { if (PROVISIONAL.test(w.url) && w.sent && ours) w.url = url; continue; } // looked at once more under its real address
    if (say && ours) return { say };
  }
  return { error: "no end seen after two hours" };
}

// Steps a model could do a second time in another way, which the task's own record wouldn't recognise: words written in
// a field, a message sent, the volume changed. After one of them the user is told what failed instead.
const DONE_ONCE = (s: FastRun["steps"][number]) => s.ok && (["type", "volume", "applescript", "quit_app"].includes(s.action) || (s.action === "key" && /return|delete/.test(s.target)));
// After a failed native step, a model may try the same words, but not after a block, a stop or an uncertain outcome,
// and not after a step that ran but didn't take effect (the model would repeat it). Nor for Cowork: a model would press
// cmd+n, which opens a Code session or a chat instead.
export const handOff = (run: FastRun) => !!run.error && !run.uncertain && !run.steps.some(DONE_ONCE) && !run.steps.some((s) => s.action === "cowork" || s.action === "stop_answer") && run.steps.at(-1)?.safety !== "blocked" && run.steps.at(-1)?.check !== "failed" && run.outcome !== "cancelled";
