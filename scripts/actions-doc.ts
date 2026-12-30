// Writes docs/actions.md and docs/fr/actions.md: everything the agent can do on a Mac, and what it can't.
//   node scripts/actions-doc.ts          test/abilities.test.ts fails when the file is out of date
import { writeFileSync } from "node:fs";
import { ACTIONS } from "../src/mac/actions.ts";
import { ABILITIES } from "../ui/src/desktop/abilities.ts";

// Checked on macOS 26 and in the public documentation, not guessed.
const NOT = [
  ["Payer, virer de l'argent", "bloqué exprès : l'argent reste entre tes mains"], ["Taper un mot de passe, passer Touch ID", "bloqué exprès, et macOS le refuse aux apps"],
  ["Agir quand l'écran est verrouillé", "bloqué exprès : n'importe qui pourrait parler"], ["Écrire dans un terminal ouvert", "bloqué exprès : une phrase mal comprise pourrait y lancer une commande"],
  ["Une photo avec la webcam", "l'agent ouvre Photo Booth"], ["Se déclencher à un claquement de doigts", "le mot « Sky » et le raccourci clavier font ce travail"],
  ["Fabriquer un raccourci dans l'app Raccourcis", "Apple n'offre pas de commande pour cela ; « quand je dis… » et les recettes couvrent le besoin"], ["True Tone", "seulement sur les écrans qui l'ont"],
];
const NOT_EN = [
  ["Pay or move money", "blocked on purpose: money stays in your hands"], ["Type a password, pass Touch ID", "blocked on purpose, and macOS refuses it to apps"],
  ["Act while the screen is locked", "blocked on purpose: anyone could be speaking"], ["Type in an open terminal", "blocked on purpose: a misheard sentence could run a command"],
  ["Take a webcam picture", "the agent opens Photo Booth"], ["React to a finger snap", "the word “Sky” and the shortcut key do that job"],
  ["Build a shortcut in the Shortcuts app", "Apple offers no command for it; “when I say…” and recipes cover the need"], ["True Tone", "only on screens that have it"],
];
export function actionsDocEn(): string {
  const all = ABILITIES.flatMap((f) => f.items), out = ["# Everything SkySurfing can do on a Mac", "", "[Français](fr/actions.md)", "",
    `Written by \`node scripts/actions-doc.ts\`. ${Object.keys(ACTIONS).length} direct actions, plus anything the mouse and keyboard can do in any app.`, "",
    "⚡: understood on the Mac itself, with no AI model, so instant and free. The other sentences go to the model you chose.", ""];
  for (const f of ABILITIES) out.push(`## ${f.title.en}`, "", "| What it does | Say, for example | |", "| --- | --- | --- |", ...f.items.map((i) => `| ${i.what.en} | “${i.say.en}” | ${i.free ? "⚡" : ""} |`), "");
  out.push("## What it doesn't do", "", "| What | Why |", "| --- | --- |", ...NOT_EN.map(([w, y]) => `| ${w} | ${y} |`), "",
    `${all.filter((i) => i.free).length} of ${all.length} examples need no model.`, "");
  return out.join("\n");
}
export function actionsDoc(): string {
  const all = ABILITIES.flatMap((f) => f.items), out = ["# Tout ce que SkySurfing sait faire sur un Mac", "",
    `Écrit par \`node scripts/actions-doc.ts\`. ${Object.keys(ACTIONS).length} actions directes, plus tout ce qui se fait à la souris et au clavier dans n'importe quelle app.`, "",
    "⚡ : compris sur le Mac lui-même, sans modèle, donc immédiat et gratuit. Les autres phrases passent par le modèle choisi.", ""];
  for (const f of ABILITIES) out.push(`## ${f.title.fr}`, "", "| Ce qu'il fait | Dis par exemple | |", "| --- | --- | --- |", ...f.items.map((i) => `| ${i.what.fr} | « ${i.say.fr} » | ${i.free ? "⚡" : ""} |`), "");
  out.push("## Ce qu'il ne fait pas", "", "| Quoi | Pourquoi |", "| --- | --- |", ...NOT.map(([w, y]) => `| ${w} | ${y} |`), "",
    `${all.filter((i) => i.free).length} exemples sur ${all.length} se font sans modèle.`, "");
  return out.join("\n");
}
if (import.meta.main) {
  writeFileSync(new URL("../docs/actions.md", import.meta.url), actionsDocEn());
  writeFileSync(new URL("../docs/fr/actions.md", import.meta.url), actionsDoc());
}
