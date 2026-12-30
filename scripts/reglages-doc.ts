// Writes docs/settings.md and docs/fr/reglages.md: everything that can be set, its default and where it is, or why it stays hidden.
//   node scripts/reglages-doc.ts          test/reglages.test.ts fails when the file is out of date
import { writeFileSync } from "node:fs";
import { SECTIONS, SETTINGS } from "../ui/src/desktop/schema.ts";

const TEST = "sert aux tests et aux mesures", SET_BY_APP = "posé par l'app à chaque lancement ; le changer la casserait";
export const HIDDEN: Record<string, string> = {
  SKY_APP: SET_BY_APP, APP_SHELL: "option de compilation, pas un réglage", SKY_HOME: SET_BY_APP, SKY_LOG: SET_BY_APP, SKY_RESOURCES: SET_BY_APP, SKY_NATIVE_SOCKET: SET_BY_APP,
  SKY_WHISPER_BINARY: SET_BY_APP, SKY_WHISPER_PORT: SET_BY_APP, SKY_SCREEN: "taille de l'écran, mesurée au démarrage", SKY_MCP_CLIENT: "écrit par la liaison ChatGPT pour se faire reconnaître",
  SKY_RESTART_PID: "interne au redémarrage", SKY_RESTART_PATH: "interne au redémarrage", SKY_KEYCHAIN: "`off` coupe la lecture du Trousseau ; " + TEST, SKY_NETWORK_GUARD: "barrière réseau du mode local, posée par le moteur", SKY_USAGE_LEDGER: TEST,
  SKY_DEBUG: "journal détaillé pour développeur", SKY_DRY: TEST, SKY_APPS: TEST, SKY_DRY_SCREEN: TEST, SKY_AS_SPOKEN: TEST, SKY_INPUT: TEST, SKY_VOICE_FILE: TEST, SKY_TEST: TEST, SKY_TEST_NO_KEYCHAIN: TEST, SKY_VERIFY_RESOURCES: "interne à la vérification de l'app", SKY_SIGN: "certificat de signature, à la construction",
  SKY_CLAUDE_CACHE: "réduit déjà le coût ; aucun intérêt à le couper", SKY_CLAUDE_THINKING: "réglé par « Effort de Claude »", SKY_EFFORT: "ancien moteur Agent SDK seulement ; remplacé par « Effort de Claude »", SKY_ANT: TEST, SKY_CLAUDE_EXECUTABLE: "chemin de développement",
  SKY_EAGER: "essai de vitesse, bon par défaut", SKY_EARLY: "essai de vitesse, bon par défaut", SKY_ONESHOT: "essai de vitesse, bon par défaut", SKY_TEMPERATURE: TEST, SKY_RETRY_DELAY_MS: TEST, SKY_ROLLOVER_TOKENS: "seuil interne d'économie", SKY_WATCH_MS: "rythme interne du suivi de Cowork",
  SKY_TILE_BOTTOM: "marge interne du côte à côte", SKY_TILE_SOLO: TEST, SKY_CUSTOM_API_KEY: "une clé : elle se saisit dans Cerveau et va dans le Trousseau",
  ...Object.fromEntries(["ANTHROPIC", "OPENAI", "GEMINI", "DEEPSEEK", "OPENROUTER", "GROQ"].map((p) => [`SKY_${p}_URL`, "adresse officielle du fournisseur ; « Mon serveur » couvre les autres cas"])),
};

export function inventory(): string {
  const out = ["# Tout ce qui se règle dans SkySurfing", "",
    "Écrit par `node scripts/reglages-doc.ts` depuis `ui/src/desktop/schema.ts`, la liste que la fenêtre affiche. Un test compare cette page au code.", "",
    "Ordre de lecture : variable d'environnement, puis `.env` (copie de développement seulement), puis `~/Library/Application Support/SkySurfing/config.json`. Chaque choix est enregistré aussitôt ; « Appliquer » relance le moteur seul, en deux secondes.", ""];
  for (const section of SECTIONS) {
    const rows = SETTINGS.filter((s) => s.section === section.id);
    if (!rows.length) continue;
    out.push(`## ${section.label.fr}`, "", section.help.fr, "", "| Réglage | Ce que ça change | Par défaut | Où | Nom interne |", "| --- | --- | --- | --- | --- |");
    for (const s of rows) {
      const d = s.kind === "toggle" ? (s.def === "1" ? "oui" : "non") : s.options?.find((o) => o.v === s.def)?.label.fr ?? (s.per ? `${Number(s.def) / s.per} ${s.unit!.fr}` : s.def && `${s.def}${s.unit ? ` ${s.unit.fr}` : ""}`);
      out.push(`| ${s.label.fr} | ${s.help.fr} | ${d || "vide"} | Réglages, ${section.label.fr}${s.advanced ? ", options avancées" : ""}${s.when ? " (visible quand il sert)" : ""} | \`${s.key}\` |`);
    }
    out.push("");
  }
  out.push("## Ce qui se règle sans variable", "", "| Réglage | Par défaut | Où |", "| --- | --- | --- |",
    "| Clés API, une par fournisseur | aucune | Cerveau. Vérifiées par une demande gratuite, puis gardées dans le Trousseau de macOS (service « skysurfing »), jamais dans un fichier ni un journal |",
    "| Apprends ma voix, oublie ma voix | tout le monde peut lui parler | Voix et langue. Demande le français, le mode mains libres et le module d'écoute |",
    "| Test du micro | | Voix et langue, et accueil des nouveaux venus |",
    "| Choix du micro | celui de macOS | Voix et langue ouvre les réglages Son de macOS |",
    "| Voix qui répond | la meilleure voix française installée | Voix et langue ouvre les voix de macOS |",
    "| Whisper, toutes les langues (180 Mo) | non installé | Voix et langue, options avancées |",
    "| Liaison à chaque compte Claude (dont Cowork) | non reliés | Comptes. Une copie du fichier d'origine est gardée à côté |",
    "| Liaison à ChatGPT et Codex | non reliés | Comptes |",
    "| Accessibilité, micro, reconnaissance vocale, enregistrement de l'écran | refusés | Autorisations macOS |",
    "| Historique des ordres | gardé sur ce Mac | Historique : relire, relancer, tout effacer |",
    "| Accueil des nouveaux venus | une fois | Application, le relancer |",
    "| Visite dessinée à l'écran | sur demande | Aide |",
    "| Mains libres, réponse à voix haute | non | Aussi dans l'icône de la barre de menus |", "",
    "## Ce qui ne se règle pas, exprès", "",
    "- Les confirmations avant un envoi, une suppression ou une fermeture. Les paiements restent toujours à toi.",
    "- L'îlot en haut de l'écran : c'est là qu'il pose ses questions. Le couper cacherait une demande de confirmation.",
    "- Les terminaux : il n'y tape et n'y clique jamais.", "",
    "## Ce qui reste caché", "", "Ces variables existent dans le code. Elles ne sont pas dans la fenêtre, pour la raison donnée.", "", "| Variable | Pourquoi |", "| --- | --- |",
    ...Object.entries(HIDDEN).sort(([a], [b]) => a.localeCompare(b)).map(([k, why]) => `| \`${k}\` | ${why} |`), "");
  return out.join("\n");
}
export function inventoryEn(): string {
  const out = ["# Settings", "", "[Français, avec les variables internes](fr/reglages.md)", "",
    "Written by `node scripts/reglages-doc.ts` from `ui/src/desktop/schema.ts`, the list the window shows. A test compares this page with the code.", "",
    "Read in this order: environment variable, then `.env` (development checkout only), then `config.json` in `~/Library/Application Support/SkySurfing` (the app) or `~/.skysurfing` (a checkout). API keys are never settings: they live in the macOS Keychain.", ""];
  for (const section of SECTIONS) {
    const rows = SETTINGS.filter((s) => s.section === section.id);
    if (!rows.length) continue;
    out.push(`## ${section.label.en}`, "", section.help.en, "", "| Setting | What it changes | Default | Internal name |", "| --- | --- | --- | --- |");
    for (const s of rows) {
      const d = s.kind === "toggle" ? (s.def === "1" ? "on" : "off") : s.options?.find((o) => o.v === s.def)?.label.en ?? (s.per ? `${Number(s.def) / s.per} ${s.unit!.en}` : s.def && `${s.def}${s.unit ? ` ${s.unit.en}` : ""}`);
      out.push(`| ${s.label.en}${s.advanced ? " (advanced)" : ""} | ${s.help.en} | ${d || "empty"} | \`${s.key}\` |`);
    }
    out.push("");
  }
  return out.join("\n");
}
if (import.meta.main) {
  writeFileSync(new URL("../docs/settings.md", import.meta.url), inventoryEn());
  writeFileSync(new URL("../docs/fr/reglages.md", import.meta.url), inventory());
}
