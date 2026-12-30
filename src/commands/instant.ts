// Requests SkySurfing answers by itself, with no plan and no model: the canvas, the windows back, two apps side by side,
// Chrome profiles, counting tabs, saved recipes. It says what happened; src/main.ts shows, logs and speaks it.
import type { Native, Reply } from "../mac/native.ts";
import type { Focus } from "../mac/focus.ts";
import { taskRecord, type Audit } from "../core/audit.ts";
import type { Task } from "../core/task.ts";
import { CANVAS_HTML, chromeProfiles } from "../brain/agent.ts";
import { COUNT_TABS, LIST_APPS } from "../voice/hearing.ts";
import { appName, closestProfile, normalize, type Step } from "./fastpath.ts";
import { isProfileCommand, profileCommand } from "./profiles.ts";
import { forget, recipeAsk, save } from "./recettes.ts";
import { check } from "./verify.ts";

const CANVAS_SHOW = /^(?:(?:open|show|start|give me|i want|i need|bring up)(?: me)?(?: a| the| my)? (?:canvas|whiteboard|blank canvas)|hide (?:the|my) screen)$/;
const CANVAS_HIDE = /^(?:close|hide|exit|dismiss|clear away)(?: the)? (?:canvas|whiteboard)$/;
const WINDOWS_BACK = /\b(bring|put|get)\b.*\bwindows? back\b|\brestore (my |the )?windows\b|\bhide (the )?desktop\b/i;
const SIDE_BY_SIDE = /\b(?:open|put|bring up|show)\s+(?:up\s+)?(.+?)\s+and\s+(.+?)\s+side[- ]by[- ]side\b/i;

type Deps = {
  native: Native; focus: Focus; task: Task; dry: boolean; canvasOpen: boolean;
  ask: (question: string, options?: string[]) => Promise<string>;
  browser: () => string | undefined;
  lastDone: Step[]; // "enregistre ça comme…" saves it
  t0: number; // performance.now() at the start of the request
};
export type Instant = {
  ok: boolean; message: string; steps: Audit["steps"];
  result?: string; // for the log, when it isn't the message
  error?: string; outcome?: Audit["outcome"]; task?: Audit["task"];
  waited?: number; // milliseconds spent waiting for the user's answer
  say?: string; canvas?: boolean;
};

const DRY_REPLY: Reply = { id: 0, ok: true, ms: 0 };
const step = (action: string, target: string, r: Reply) => ({ action, target, at: 0, ms: r.ms, ok: r.ok, error: r.error });

// null: not one of these. "stopped": the user said no, nothing to report.
export async function instant(text: string, d: Deps): Promise<Instant | "stopped" | null> {
  const said = normalize(text), { native } = d;
  if (CANVAS_SHOW.test(said) || CANVAS_HIDE.test(said)) {
    const show = CANVAS_SHOW.test(said);
    const r = d.dry ? DRY_REPLY : await native.call("canvas", show ? { action: "show", html: CANVAS_HTML } : { action: "hide" });
    return { ok: r.ok, message: show ? "Canvas open. Describe what to draw" : "Canvas closed", result: show ? "canvas show" : "canvas hide", error: r.error, steps: [step("canvas", show ? "show" : "hide", r)], canvas: show };
  }
  // The desktop view ends, drawings go.
  if (WINDOWS_BACK.test(text)) {
    const [r]: Reply[] = d.dry ? [DRY_REPLY] : await Promise.all([native.call("show_desktop", { on: false }), native.call("draw", { clear: true })]);
    return { ok: r.ok, message: r.ok ? "Windows are back." : `Couldn't bring them back: ${r.error}`, steps: [step("show_desktop", "off", r)] };
  }
  if (d.canvasOpen) return null; // with the canvas open, speech is about the diagram
  const side = text.match(SIDE_BY_SIDE);
  if (side) return sideBySide([side[1], side[2]].map(appName), said, d);
  // Matched against the real profile list (profiles.ts).
  if (isProfileCommand(text)) {
    const r = await profileCommand(text, d);
    if (r) return { ok: r.ok, message: r.message, steps: r.run?.steps ?? [], outcome: r.run?.outcome, task: taskRecord(d.task) };
  }
  // SkySurfing can read these itself, so no model guesses at them.
  if (COUNT_TABS.test(text)) {
    const app = d.browser(), r = await native.call("tabs", { app }), n = (r.tabs as unknown[] | undefined ?? []).length;
    return { ok: r.ok, message: r.ok ? `${n} tab${n === 1 ? "" : "s"} open in ${String(r.app ?? app ?? "the browser")}'s front window.` : `Couldn't read that: ${r.error}`, steps: [step("tabs", app ?? "", r)] };
  }
  if (LIST_APPS.test(text)) {
    const r = await native.call("apps"), names = (r.apps as { name: string }[] | undefined ?? []).map((a) => a.name);
    return { ok: r.ok, message: r.ok ? `Running: ${names.join(", ")}.` : `Couldn't read that: ${r.error}`, steps: [step("apps", "", r)] };
  }
  const recipe = recipeAsk(text);
  if (recipe) {
    const why = "save" in recipe ? save(recipe.save, d.lastDone) : forget(recipe.forget) ? null : "Je ne connais pas cette recette.";
    const message = why ?? ("save" in recipe ? `C'est enregistré : ${recipe.save}.` : "C'est oublié.");
    return { ok: !why, message, say: message, steps: [] };
  }
  return null;
}

// "open Chrome and Opera GX side by side": only the profile question, when Chrome has several.
async function sideBySide(apps: string[], said: string, { native, dry, ask, task, t0 }: Deps): Promise<Instant | "stopped"> {
  let waited = 0, label = apps.join(" and ");
  const steps: Audit["steps"] = [];
  for (const app of apps) {
    let profile: { dir: string; name: string } | undefined;
    if (app === "Google Chrome") {
      const profiles = chromeProfiles();
      profile = profiles.find((p) => p.name.length > 2 && said.includes(normalize(p.name)));
      if (!profile && profiles.length > 1) {
        const options = [...new Map(profiles.map((p) => [p.name.toLowerCase(), p])).values()].slice(0, 4);
        const asked = performance.now();
        const answer = await ask("Which Chrome profile should I open?", options.map((p) => p.name));
        waited += performance.now() - asked;
        // A stop, a no or no answer ends the command: it never falls back to the first profile.
        if (task.cancelled || /^(no\b|no answer|stop)/i.test(answer.trim())) { native.hud("Stopped", "done"); return "stopped"; }
        profile = closestProfile(answer, profiles) ?? options[0];
      }
      if (profile) label = label.replace("Google Chrome", `Chrome (${profile.name})`);
    }
    const at = performance.now();
    const r = dry ? DRY_REPLY : await native.call("open_app", { name: app, profile: profile?.dir, profileName: profile?.name });
    steps.push({ action: "open_app", target: app, at: Math.round(at - t0), ms: Math.round(performance.now() - at), ok: r.ok, error: r.error });
  }
  await new Promise((r) => setTimeout(r, 700)); // new windows appear
  const at = performance.now();
  const r = dry ? DRY_REPLY : await native.call("tile", { apps });
  // The frames each window ended up with: verified, failed, or unverified when they can't be read (no Accessibility).
  const c = r.ok && !dry ? await check(native, "tile", { apps }, r, {}) : undefined;
  steps.push({ action: "tile", target: apps.join(" | "), at: Math.round(at - t0), ms: Math.round(performance.now() - at), ok: r.ok && c !== "failed", error: c === "failed" ? "the windows didn't land side by side" : r.error });
  const bad = steps.find((s) => !s.ok);
  return { ok: !bad, steps, waited,
    message: bad ? `Couldn't put them side by side: ${bad.error ?? r.error}` : c === "verified" ? `${label} are side by side.` : `${label} should be side by side (SkySurfing couldn't check the windows).`,
    outcome: bad ? (steps.some((x) => x.ok) ? "partial" : "failed") : c === "verified" ? "completed" : "unverified" };
}
