// Recipes: a run of actions that worked, saved under a name ("enregistre ça comme mode travail") and done again with no
// model ("lance la recette mode travail"). One local file, readable by its owner only. Nothing private goes in it:
// no dictated text, no search, no address with a query or a token, no Return (it would send whatever is written that day); such a run isn't saved at all. A replayed recipe goes through
// executePlan like any order, so every step is checked again, and closing asks as usual.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fastPlan, playerScript, type Plan, type Step } from "./fastpath.ts";
import { polite } from "./french.ts";
import { writablePath } from "../core/paths.ts";

export const RECIPES = writablePath("recettes.json");
const MAX_STEPS = 12, MAX_RECIPES = 100;
const keyOf = (name: string) => name.toLowerCase().replace(/’/g, "'").replace(/[«»"“”.,!?]/g, "").replace(/\s+/g, " ").trim();
const words = (said: string) => polite(said).replace(/\s*[.!?]+$/, "");

// The same rule when saving and when reading the file back: an edited file can't add anything else.
function cleanStep(s: Step): Step | null {
  const a = s?.args ?? {}, name = (v: unknown) => typeof v === "string" && v.length > 0 && v.length < 60 && !/["\n]/.test(v);
  const app = a.app === undefined ? {} : name(a.app) ? { app: a.app } : null;
  if (!app) return null;
  switch (s?.cmd) {
    case "open_app": case "quit_app": return name(a.name) && !a.profile ? { cmd: s.cmd, args: { name: a.name } } : null;
    case "key": return typeof a.combo === "string" && /^[a-z0-9+\-=[\]]{1,30}$/.test(a.combo) && !/return|enter|delete/.test(a.combo) ? { cmd: "key", args: { combo: a.combo, ...app } } : null;
    case "volume": return [a.change, a.set].some((v) => typeof v === "number" && Math.abs(v) <= 100) || typeof a.mute === "boolean" ? { cmd: "volume", args: { ...(a.mute !== undefined ? { mute: a.mute === true } : a.set !== undefined ? { set: a.set } : { change: a.change }) } } : null;
    case "tile": return Array.isArray(a.apps) && a.apps.length === 2 && a.apps.every(name) ? { cmd: "tile", args: { apps: a.apps } } : null;
    case "wait": return typeof a.ms === "number" && a.ms >= 0 && a.ms <= 3000 ? { cmd: "wait", args: { ms: a.ms } } : null;
    case "applescript": return (["pause", "play", "next track"] as const).some((p) => playerScript(p) === a.source) ? { cmd: "applescript", args: { source: a.source } } : null;
    case "open_url": {
      try {
        const u = new URL(String(a.url).includes("://") ? String(a.url) : `https://${a.url}`);
        return /^https?:$/.test(u.protocol) && !u.search && !u.hash && !u.username && !u.password && !/[\w%.~-]{25,}/.test(u.pathname) ? { cmd: "open_url", args: { url: a.url, ...app } } : null;
      } catch { return null; }
    }
  }
  return null;
}
const cleanSteps = (steps: unknown): Step[] | null => {
  if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS) return null;
  const out = steps.map(cleanStep);
  return out.every((s) => s !== null) ? out as Step[] : null;
};

export function recipes(file = RECIPES): Record<string, Step[]> {
  try {
    const all = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, cleanSteps(v)]).filter(([, v]) => v)) as Record<string, Step[]>;
  } catch { return {}; } // none yet, or damaged
}
// The file as it is, recipes that can't run today included (their player isn't installed any more): saving another one
// doesn't erase them. A damaged file throws instead of being replaced.
function raw(file: string): Record<string, unknown> {
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> : {};
}
function write(all: Record<string, unknown>, file: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(all, null, 1), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

// "enregistre ça comme …", "oublie la recette …", or null: not about recipes.
export function recipeAsk(said: string): { save: string } | { forget: string } | null {
  const t = words(said);
  let m = t.match(/^(?:enregistre|sauvegarde|mémorise|retiens|remember|save) (?:ça|cela|cette suite|this|that) (?:comme|sous le nom(?: de)?|as)(?: (?:la |une |a )?(?:recette|recipe)(?: called)?)? (.+)$/i);
  if (m) return m[1].split(" ").length <= 5 && !/[./\\]/.test(m[1]) && !/^(?:un|une|le|la|les|brouillon|pdf|a|the)(?:\s|$)/i.test(m[1]) ? { save: keyOf(m[1]) } : null;
  m = t.match(/^(?:oublie|supprime|efface|forget|delete) (?:la recette|the recipe) (.+)$/i);
  return m ? { forget: keyOf(m[1]) } : null;
}

// Saves the steps that just worked. Returns what to tell the user when they can't be saved, or null once they are.
export function save(name: string, steps: Step[], file = RECIPES): string | null {
  const key = keyOf(name), kept = cleanSteps(steps);
  let all: Record<string, unknown>;
  try { all = raw(file); } catch { return "Le fichier des recettes est abîmé : je n'y touche pas."; }
  if (!key) return "Il me faut un nom.";
  if (fastPlan(key) || fastPlan(`lance ${key}`) && !/^mode /.test(key)) return `« ${key} » est déjà un ordre. Choisis un autre nom.`;
  if (!steps.length) return "Je n'ai rien à enregistrer : aucune action ne vient de réussir.";
  if (!kept) return "Je n'enregistre pas cette suite : elle contient un texte, une recherche ou une étape que je ne peux pas refaire à l'identique.";
  if (!Object.hasOwn(all, key) && Object.keys(all).length >= MAX_RECIPES) return "J'ai déjà cent recettes. Oublies-en une d'abord.";
  write(Object.fromEntries([...Object.entries(all).filter(([k]) => k !== key), [key, kept]]), file);
  return null;
}
export function forget(name: string, file = RECIPES): boolean {
  const key = keyOf(name);
  let all: Record<string, unknown>;
  try { all = raw(file); } catch { return false; }
  if (!Object.hasOwn(all, key)) return false;
  write(Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)), file);
  return true;
}

// The recipe asked for, as a plan for executePlan. Only by a verb and its exact name: a name alone is just talk.
export function recipePlan(said: string, file = RECIPES): Plan | null {
  const m = words(said).match(/^(?:lance|joue|rejoue|refais|fais|exécute|run|play) (?:(?:la|ma|the|my) (?:recette|recipe) |le |la |mon |ma |the |my )?(.+)$/i);
  if (!m) return null;
  const all = recipes(file), key = keyOf(m[1]);
  return Object.hasOwn(all, key) ? { label: `Recette : ${key}`, steps: all[key] } : null;
}
