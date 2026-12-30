// The steps a model may ask for: their shape, what each needs, and the native command each becomes.
import { z } from "zod";
import type { ToolGroup } from "./tools.ts";

export const MESSAGE_FIELD = "message";

// Which tools a model is offered depends on its group: every tool-capable model gets "core", "vision" needs a vision
// model and screenshots allowed for that provider, "creative" and "parallel" need a capable model.
export const TOOL_GROUPS: Record<string, ToolGroup> = {
  open_app: "lite", open_url: "lite", press_keys: "lite", type_text: "lite", click_named: "lite",
  do: "core", snapshot: "core", read_page: "core", highlight: "core", switch_tab: "core", find_text: "core", apps: "core",
  chrome_profiles: "core", tile: "core", mac: "core", find_actions: "core", terminal: "core", confirm: "ask", remember: "memory",
  look: "vision", click: "vision", drag: "vision", handwrite: "vision",
  canvas: "creative", canvas_hide: "creative", draw: "creative", desktop: "creative", parallel: "parallel",
};

export const Step = z.object({
  action: z.enum(["press", "set_value", "type", "key", "open_app", "open_url", "applescript", "volume", "appearance", "wait"]),
  profile: z.string().optional().describe("for open_app: a Chrome profile directory from chrome_profiles, e.g. Profile 14"),
  ref: z.string().optional().describe("for press / set_value: an id from a snapshot, never words; \"message\" = the message field of app's window, no snapshot needed"),
  text: z.string().optional().describe("for set_value / type"),
  combo: z.string().optional().describe("for key, e.g. cmd+t, return, escape"),
  app: z.string().optional().describe("target app: for type / key acts in the background; for open_url picks the browser"),
  name: z.string().optional().describe("for open_app; for press without ref: the exact words of a button or of an item of the app's menus (\"Export as PDF…\", or \"View > Zoom In\"), with app"),
  url: z.string().optional().describe("for open_url"),
  source: z.string().optional().describe("for applescript"),
  level: z.number().optional().describe("for volume: 0 to 100"),
  change: z.number().optional().describe("for volume: a step, e.g. 10 or -10"),
  mute: z.boolean().optional().describe("for volume"),
  dark: z.boolean().optional().describe("for appearance: the whole Mac's dark mode, on or off"),
  ms: z.number().optional().describe("for wait"),
});

export type StepArgs = z.infer<typeof Step>;
// What each action needs. A batch with a step missing its argument is rejected before anything runs.
export function stepProblem(s: StepArgs): string | null {
  const need: Record<string, keyof StepArgs> = { press: "ref", set_value: "ref", type: "text", key: "combo", open_app: "name", open_url: "url", applescript: "source" };
  if (s.action === "volume" && s.level === undefined && s.change === undefined && s.mute === undefined) return "volume needs level, change or mute";
  if (s.action === "appearance" && s.dark === undefined) return "appearance needs dark";
  const k = need[s.action];
  if (s.action === "press" && !s.ref && s.name) return s.app ? null : "press with name needs app"; // whose window: the private app rules need it
  if (s.action === "set_value" && s.ref === MESSAGE_FIELD && !s.app) return 'set_value with ref "message" needs app';
  return k && (s[k] === undefined || s[k] === "") ? `${s.action} needs ${k}` : null;
}
// The native command a step becomes, for the shared policy check.
export function asNative(s: StepArgs): { cmd: string; args: Record<string, unknown> } {
  switch (s.action) {
    case "press": return { cmd: "press", args: s.ref ? { ref: s.ref } : { name: s.name, app: s.app } };
    case "set_value": return { cmd: "set_value", args: { ref: s.ref, text: s.text, app: s.app } };
    case "type": return { cmd: "type", args: { text: s.text, app: s.app } };
    case "key": return { cmd: "key", args: { combo: s.combo, app: s.app } };
    case "open_app": return { cmd: "open_app", args: { name: s.name, profile: s.profile } };
    case "open_url": return { cmd: "open_url", args: { url: s.url, app: s.app } };
    case "applescript": return { cmd: "applescript", args: { source: s.source } };
    case "volume": return { cmd: "volume", args: { set: s.level === undefined ? undefined : Math.round(s.level), change: s.change === undefined ? undefined : Math.round(s.change), mute: s.mute } };
    case "appearance": return { cmd: "appearance", args: { dark: s.dark } };
    case "wait": return { cmd: "wait", args: { ms: s.ms } };
  }
}
