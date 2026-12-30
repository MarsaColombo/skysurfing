export const APP_NAME = "SkySurfing";

// What the island says, in French. The code writes these lines in English; anything not listed passes through as it is.
// "Listening…", "Answer: yes or no…" and "Splitting…" stay in English: the island recognises and translates them itself.
const LINES: [RegExp, string][] = [
  [/^Listening$/, "J'écoute"], [/^Listening on (.+)$/, "J'écoute avec $1"],
  [/^Paused\. Say “resume listening”$/, "En pause. Dis « reprends l'écoute »"],
  [/^Stopped$/, "Arrêté"], [/^Done$/, "C'est fait"], [/^Failed: /, "Raté : "],
  [/^Something went wrong\. SkySurfing stopped this command\.$/, "Un problème est survenu : SkySurfing a arrêté cet ordre."],
  [/^Didn't catch that$/, "Je n'ai pas compris"], [/^Didn't hear anything$/, "Je n'ai rien entendu"],
  [/^No audio from the microphone \((.+)\)\. Check.*$/, "Aucun son du micro ($1). Vérifie qu'il n'est ni coupé ni déjà pris."],
  [/^Microphone “(.+)” is silent.*$/, "Le micro « $1 » est muet. Regarde Réglages Système, Son, Entrée."],
  [/^Heard sound .* but no words\..*$/, "J'entends du son, mais pas de mots. Parle un peu plus longtemps ?"],
  [/^Speech recognition failed: .*$/, "La reconnaissance vocale a échoué"],
  [/^The disk is full: Apple's speech.*$/, "Disque plein : la reconnaissance vocale ne peut pas marcher. Libère de la place."],
  [/^macOS Dictation is off\..*$/, "La Dictée de macOS est coupée. Active-la dans Réglages, Clavier."],
  [/^Apple's speech recognition isn't answering\..*$/, "La reconnaissance vocale d'Apple ne répond pas. Redémarre le Mac si ça dure."],
  [/^No microphone\. Connect your headset$/, "Aucun micro : branche ton casque"], [/^(.+) disconnected$/, "$1 déconnecté"],
  [/^That needs an AI model\. .*$/, "Il faut un modèle d'IA pour ça. Choisis-en un dans Réglages, Cerveau."],
  [/^That needs a(?:n AI| reasoning)? ?model[,:.] .*$/, "Il faut un modèle d'IA pour ça. Choisis-en un dans Réglages, Cerveau."],
  [/^That needs a model that can see the screen.*$/, "Il faut un modèle qui voit l'écran. Choisis-en un dans Réglages, Cerveau."],
  [/^Couldn't put them side by side: .*$/, "Je n'ai pas pu les mettre côte à côte"],
  [/^(.+) and (.+) side by side$/, "$1 et $2 côte à côte"], [/^(.+) and (.+) are side by side\.$/, "$1 et $2 sont côte à côte."],
  [/^(.+) and (.+) should be side by side.*$/, "$1 et $2 devraient être côte à côte (pas pu vérifier)."],
  [/^Ignored “(.*)”$/, "Ignoré : « $1 »"], [/^Remembered: /, "Retenu : "],
  [/^Canvas open\. Describe what to draw$/, "Tableau ouvert. Dis ce qu'il faut dessiner"], [/^Canvas closed$/, "Tableau fermé"], [/^Updating canvas$/, "Je mets le tableau à jour"],
  [/^Looking at the screen$/, "Je regarde l'écran"], [/^Reading the screen$/, "Je lis l'écran"],
  [/^Looking at /, "Je regarde "], [/^Reading /, "Je lis "], [/^Running script$/, "Je lance un script"], [/^Drawing$/, "Je dessine"], [/^Drag$/, "Je fais glisser"],
  [/^Writing “(.*)”$/, "J'écris « $1 »"], [/^Write “(.*)” and send$/, "Écrire « $1 » et envoyer"], [/^Write “(.*)”$/, "Écrire « $1 »"],
  [/^Type “(.*)” in (.+)$/, "Écrire « $1 » dans $2"], [/^Type “(.*)”$/, "Écrire « $1 »"], [/^Find “(.*)” on the page$/, "Chercher « $1 » dans la page"],
  [/^Search (.+?): /, "Chercher sur $1 : "], [/^Open (.+) and (.+)$/, "Ouvrir $1 et $2"], [/^Open /, "Ouvrir "], [/^Quit /, "Quitter "],
  [/^Go to the (.+) tab$/, "Aller à l'onglet $1"], [/^Switch(?:ed)? to (?:the )?(.+) tab$/, "Onglet $1"], [/^Press /, "Appuyer sur "], [/^Click$/, "Clic"], [/^Click /, "Cliquer sur "],
  [/^Back$/, "Page précédente"], [/^Forward$/, "Page suivante"], [/^Close all tabs in this window$/, "Fermer tous les onglets"], [/^Close tab$/, "Fermer l'onglet"], [/^Reopen tab$/, "Rouvrir l'onglet"],
  [/^Full screen$/, "Plein écran"], [/^Move the selected file to the Trash$/, "Mettre le fichier choisi à la corbeille"], [/^New document$/, "Nouveau document"], [/^Screenshot to the desktop$/, "Capture d'écran sur le bureau"],
  [/^Mute$/, "Son coupé"], [/^Unmute$/, "Son rétabli"], [/^Volume up$/, "Son plus fort"], [/^Volume down$/, "Son moins fort"], [/^Music: /, "Musique : "],
  [/^Zoom in$/, "Agrandir"], [/^Zoom out$/, "Réduire"], [/^Reset zoom$/, "Taille normale"], [/^Scroll to bottom$/, "Aller en bas"], [/^Scroll to top$/, "Aller en haut"],
  [/^Dark mode$/, "Mode sombre"], [/^Light mode$/, "Mode clair"],
];
const swap = (s: string, table: typeof LINES) => { const hit = table.find(([re]) => re.test(s)); return hit ? s.replace(hit[0], hit[1]) : s; };
// "command" and "listening" carry the user's own words: only SkySurfing's fixed prompts are translated there.
export function islandText(text: string, state: string, locale = process.env.SKY_LOCALE ?? "en"): string {
  if (state === "command" || state === "lang") return text;
  const fr = locale.startsWith("fr");
  if (state === "listening") return fr && text === "Understanding…" ? "Je comprends…" : text;
  if (!fr) return text;
  const [, body, note] = /^(.*?)( \(already like that\)| didn't take effect)?$/s.exec(text)!;
  return body.split(" · ").map((part) => swap(part, LINES)).join(" · ") + (note ? (note.startsWith(" (") ? " (c'était déjà le cas)" : " : sans effet") : "");
}
