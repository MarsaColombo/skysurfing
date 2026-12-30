// Which model a request deserves, and how much room this Mac has to run one.
import { execFileSync } from "node:child_process";
import { statfsSync } from "node:fs";
import { homedir } from "node:os";

export const FAST_MODEL = "claude-haiku-5-5";
export const SMART_MODEL = "claude-sonnet-5-5";

// Planning, writing, multi-part and multi-tab requests go to the stronger model; quick actions stay on the fast one.
// How much room the Mac has: memory (macOS's own "percent available") and free disk. Swap needs disk, so both matter.
export function resources(): { memFreePct: number; diskFreeGB: number } {
  let memFreePct = 100, diskFreeGB = 100;
  try { memFreePct = Number(execFileSync("sysctl", ["-n", "kern.memorystatus_level"]).toString().trim()) || 100; } catch {}
  try { const st = statfsSync(homedir()); diskFreeGB = Math.round((st.bavail * st.bsize) / 1e8) / 10; } catch {}
  return { memFreePct, diskFreeGB };
}
export const lowOnRoom = (r = resources()) => r.memFreePct < 15 || r.diskFreeGB < 2;

// Work split across apps at once: the main agent only delegates (cheap model); helpers do the looking.
export const PARALLEL = /\b(same time|simultaneous\w*|parallel|side by side|both|two browsers)\b/i;

// The user telling SkySurfing off: it reacts in character (a sketch) before fixing things.
export const SCOLD = /\b(you got (it|that|this|some of that|them) wrong|(that|this) was (bad|terrible|awful|rubbish|pathetic|pretty bad|so bad)|bad (job|skysurfing|bot)|you messed (it |that )?up|you (failed|suck)|shame on you|come on,? skysurfing|what was that|useless)\b/i;

// The same in French: writing and comparing, or a long sentence with several steps in it.
const FRENCH_SMART = /(?<!\p{L})(?:compare[rz]?|résume[rz]?|rédige[rz]?|explique[rz]?|planifie[rz]?|réponds|dessine[rz]?|en même temps|chaque|pourquoi)(?!\p{L})/iu;
const FRENCH_THEN = /(?<!\p{L})(?:et|puis|ensuite|après|enfin)(?!\p{L})/iu;
export function needsSmart(command: string): boolean {
  if (SCOLD.test(command)) return true;
  const words = command.trim().split(/\s+/).length;
  if (FRENCH_SMART.test(command) || (words >= 18 && FRENCH_THEN.test(command))) return true;
  return (words >= 20 && /\band\b/.test(command)) || /\b(and then|then|each|every|different|all the .* (versions|years)|versions|compare|plan|architect\w*|diagram|canvas|whiteboard|draw|reply|respond|email|mail|write|draft|summari[sz]e|research|explain|why|figure out|game|games|captcha|robot|play|puzzle|sketch|look at|same time|simultaneous\w*|parallel|both)\b/i.test(command);
}
