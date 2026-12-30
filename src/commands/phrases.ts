// The user's own phrases: "quand je dis bonne nuit, coupe le son et éteins l'écran". Said later, the phrase becomes those words.
import { named, nameKey } from "../core/named.ts";
import { polite } from "./french.ts";
const file = named("phrases.json", (v): v is string => typeof v === "string" && v.length > 0 && v.length <= 500);
export const phrases = file.read, forgetPhrase = file.remove;
export function savePhrase(said: string, does: string): string | null {
  if (nameKey(said) === nameKey(does)) return "Cette phrase s'appellerait elle-même.";
  if (!does.trim()) return "Dis-moi ce que je dois faire.";
  return does.length > 500 ? "C'est trop long." : file.save(said, does);
}
// Once: a phrase that names another one doesn't unfold further.
export const meant = (said: string): string | undefined => { const all = phrases(), key = nameKey(polite(said)); return Object.hasOwn(all, key) ? all[key] : undefined; };
