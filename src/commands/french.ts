// Everyday French commands, turned into the English ones the fast path already knows: no model call.
// Every pattern covers the whole sentence. Anything longer or unclear returns null and goes to a model.
import { installedApps, likeness, resolveApp } from "./names.ts";
// "Il diminue le son" is how "diminue le son" is often heard.
const IL = "(?:il |elle |et )?", BIT = "(?: un peu| encore| d'un cran| beaucoup| plus)*", AGAIN = "(?: à nouveau| encore| de nouveau| normal| comme avant)?";
const FIXED: [RegExp, string][] = [
  [/^(?:ouvre |ouvrir |crée )?(?:un )?nouvel onglet$/, "new tab"], [/^(?:ouvre |ouvrir |crée )?(?:une )?nouvelle fenêtre$/, "new window"],
  [/^(?:ferme|quitte)r? (?:l'onglet|cet onglet|mon onglet|la page|cette page)$/, "close tab"], [/^ferme(?:r)? (?:la|cette|ma) fenêtre$/, "close window"],
  [/^(?:rouvre|rouvrir) (?:l'|le dernier )onglet$/, "reopen tab"], [/^(?:(?:va|passe|bascule|aller?|passer) (?:à |sur )?)?(?:l')?onglet (?:suivant|d'après|de droite)$/, "next tab"],
  [/^(?:(?:va|passe|bascule|reviens|retourne|aller?|revenir) (?:à |sur )?)?(?:l')?onglet (?:précédent|d'avant|de gauche)$/, "previous tab"],
  [/^(?:minimise|minimiser|réduis|réduire)(?: (?:la|cette|ma) fenêtre)?$/, "minimize"], [/^(?:cache|masque) (?:la fenêtre|cette fenêtre|l'app(?:li|lication)?|cette app(?:li|lication)?)$/, "hide this app"],
  [/^(?:(?:appuie|tape|clique) sur |fais )?(?:la touche )?entrée$|^valide$/, "press enter"], [/^(?:(?:appuie|tape) sur |fais )?(?:la touche )?(?:échap|échappe|escape)$/, "escape"],
  [/^(?:descends?|descendre|défile vers le bas|fais défiler vers le bas)(?: un peu| encore)?(?: (?:dans )?la (?:page|conversation))?$|^scroll (?:un peu|vers le bas)$/, "scroll down"],
  [/^(?:monte|remonte|défile vers le haut|fais défiler vers le haut)(?: un peu)?$/, "scroll up"],
  [/^(?:va |descends? |descendre )?(?:tout )?en bas(?: de (?:la|cette) (?:page|conversation))?$/, "scroll to the bottom"], [/^(?:va |remonte |monte )?(?:tout )?en haut(?: de (?:la|cette) (?:page|conversation))?$/, "scroll to the top"],
  [/^(?:zoome(?: un peu| encore)?|zoom avant|agrandis(?: la page| le texte)?)$/, "zoom in"], [/^(?:dézoome(?: un peu| encore)?|zoom arrière|réduis (?:la page|le texte))$/, "zoom out"],
  [/^(?:reviens en arrière|retour(?: en arrière)?|page précédente)$/, "go back"], [/^page suivante$/, "go forward"],
  [/^(?:actualise|recharge|rafraîchis)(?: la page)?$/, "reload"], [/^(?:supprime|supprimer|efface|jette) (?:le|la|les|ce|ces|mon) (?:fichier|dossier|élément)s?(?: sélectionné(?:e|s|es)?)?(?: dans le finder| du finder)?$|^(?:mets|mettre) (?:le|ce) fichier à la corbeille$/, "trash the selected file"],
  [/^copie(?:r)?(?: ça)?$/, "copy"], [/^colle(?:r)?(?: ça)?$/, "paste"],
  [/^annule(?:r)? la dernière action$/, "undo"], [/^(?:sélectionne tout|tout sélectionner)$/, "select all"], [/^(?:enregistre|sauvegarde)$/, "save"],
  [new RegExp(`^${IL}(?:remonte|monte|augmente|hausse)r?${BIT} le (?:son|volume)${BIT}$|^(?:mets le (?:son|volume) )?(?:encore )?(?:un peu )?(?:encore )?plus fort$`), "volume up"],
  [new RegExp(`^${IL}(?:baisse|rebaisse|diminue|réduis|réduire)r?${BIT} le (?:son|volume)${BIT}$|^(?:mets le (?:son|volume) )?(?:encore )?(?:un peu )?(?:encore )?moins fort$`), "volume down"],
  [new RegExp(`^(?:(?:re)?coupe[rz]?|(?:re)?mute[rz]?|enlève|éteins) (?:le (?:son|volume)|le mac)${AGAIN}$|^(?:le |la )?(?:re)?mute[rz]?${AGAIN}$|^(?:mets|met) (?:le (?:son|mac) )?en (?:sourdine|muet)$`), "mute"],
  [new RegExp(`^(?:remets|remettre|remet|rétablis|rétablir|réactive|réactiver|rallume) le (?:son|volume)${AGAIN}$|^(?:démute|unmute)[rz]?(?: le son)?$`), "unmute"],
  [/^(?:fais|prends) une capture d'écran$/, "take a screenshot"],
];
const APPS: Record<string, string> = {
  calculatrice: "calculator", calendrier: "calendar", rappels: "reminders", musique: "music", "aperçu": "preview", contacts: "contacts",
  "météo": "weather", horloge: "clock", raccourcis: "shortcuts", dictaphone: "voice memos", localiser: "findmy", messagerie: "mail",
  "réglages": "system settings", "réglages système": "system settings", "paramètres": "system settings", "text edit": "textedit",
};
const LINK = /(?:^|\s)(?:et|puis|ensuite|après|dans|sur|avec|pour|de|du|des|en|mon|ma|mes|un|une|le|la|les|ce|cette|quand|si)(?=\s|$)|,/; // more than a bare name
// "close Safari no", "ouvre Safari plus tard": a doubt or a delay after the name, so not that name now.
export const NOT_NOW = /(?:^|\s)(?:no|not|non|pas|jamais|never|wait|attends|sorry|pardon|actually|later|tard|tomorrow|demain|tonight|ce soir|if|si|now|other|me|of|from|laisse|stop)(?=\s|$)/i;
const THING = /(?:^|\s)(?:fichier|dossier|document|page|lien|fenêtre|onglet|site|bouton|menu|mail|message|résultat|vidéo)s?(?=\s|$)/;
const FR_SITES: Record<string, string> = { amazon: "www.amazon.fr", wikipedia: "fr.wikipedia.org", "wikipédia": "fr.wikipedia.org" };
// Words that start an order, in both languages. After "et", "puis", "and"…, one of these is a second order.
const VERBS = "ouvr(?:e|es|ir)|lances?|lancer|démarre|vas?|aller|retourne|reviens|passe|bascule|fermes?|fermer|quittes?|quitter|clique|appuie|dis|lis|lire|montre|joue|cherche|recherche|écris|écrit|écrire|tape|notes?|trouve|envoies?|envoyer|valides?|enregistre|supprime|efface|mets|met|fais|donne|résume|crées?|créer|descends?|descendre|remonte|monte|baisse|coupe|copie|colle|recharge|actualise|rafraîchis|zoome|dézoome|sélectionne|annule|prends|affiche|demande|explique|compare|traduis|ajoute|attends|rappelle|corriges?|sauvegarde|imprime|partage|souligne|relis|entrée|réserve|préviens|achète|réponds|"
  + "open|close|go|switch|search|look|type|write|send|press|hit|scroll|create|make|play|pause|read|tell|show|click|find|set|turn|mute|reload|refresh|zoom|quit|launch|start|take|save|paste|put|ask|give|add|delete|sign|new|nouvelle|book|buy|fix|print|share|order|reply|enter";
const JOIN = "(?:[,;.]\\s*)?(?:(?:et|puis|ensuite|après|and|then)\\s+)+(?:(?:tu |you )(?:me |m')?|aussi |also )?|\\s*[,;.]\\s+";
export const NEXT_ORDER = new RegExp(`(?:\\s+|(?=[,;.]))(?:${JOIN})(?=(?:${VERBS})(?![\\p{L}']))`, "iu");
// "ouvre Safari… non, Notes": the speaker changes their mind.
export const RETRACT = /(?:^|[\s,.…])(?:(?:euh|enfin|ah|mais) )*(?:non|pardon|plutôt|en fait|je veux dire|attends|no wait|sorry|actually|i mean)(?=[\s,.!]|$)/iu;

// "ferme, euh, supprime ma corbeille": a verb left alone, then another one. Only the last was meant.
const CHANGED_VERB = new RegExp(`^(?:${VERBS}|vider?)(?:[\\s,.…]+(?:euh+|heu+|enfin|non|pardon|plutôt|en fait|attends|je veux dire|je voulais dire))+[\\s,.…]+(?=(?:${VERBS}|vider?)(?![\\p{L}']))`, "iu");

// The names it answers to, "Sky" or "SkySurfing", as recognisers write them ("Skaï", "Skye surfing", "ski surfin"), in
// every language and every way of listening.
export const NAME = "(?:(?:sky|skye|ski|skaï|skaille|esquille)[ -]?(?:sur ?fing|surfin|surfeur|surfer)|sky[ -]?surf|(?:sky|skye|skaï|skai)(?![ -]?surf))";
// "Sky surfing is a sport", "Sky Sports": the word itself, not a call.
const NOT_CALLED = `(?! (?:sports?|news|tv|team|blue|est(?! ce)|était|is|was|c'est (?:un|une|le|la|très|trop)|(?:et|ou|and|or)(?! (?:${VERBS})(?!\\p{L})))(?![\\p{L}-]))`;
// "Sky" also comes out as an everyday word: that one counts only when an order or a question follows.
const MISHEARD = `(?:skis?|skype|skaille|scaille|esquille)(?!\\p{L})(?=[\\s,.:!?…]*(?:${VERBS}|est[- ]ce|tu (?:peux|pourrais)|peux[- ]tu|quel(?:le)?s?|combien|comment|où|qu'est|c'est quoi|arrête|stop|tais|onglet|what|how many|can you|could you|please)(?!\\p{L}))`;
export const WAKE = new RegExp(`^\\s*(?:(?:hey|hé|eh|ok|okay|dis)[, ]+)?(?:${NAME}(?!\\p{L})${NOT_CALLED}|${MISHEARD})[\\s,.:!?…]*`, "iu");
const CALLED = new RegExp(`^(?:(?:hey|hé|eh|ok|okay|dis)[, ]+)?${NAME}(?!\\p{L})[\\s,.:!?…]*`, "iu");

// Words that begin a dictation (src/commands/fastpath.ts reads the rest).
export const WRITE = /^(?:écri[st]|écrire|écrivez|tapes?|taper|type|write)(?:-lui)?(?=[\s:])/iu;
const DICTATES = /(?<!\p{L})(?:écri[st]|écrire|tapes?|taper|type|write|demande|dis|ask|tell)(?!\p{L})/iu; // someone's words follow: kept as said
// The words of an order without SkySurfing's name and the politeness around it.
export function polite(raw: string): string {
  let s = raw.replace(/’/g, "'").replace(/\s+/g, " ").trim().replace(CALLED, "").replace(/^(ouvre|lance|ferme|quitte)-(?!moi|l[aeu]|les|nous|en|y)(?=\p{L})/iu, "$1 ") // "ouvre-note"
    .replace(/^mais (?=(?:le |la |en |\p{Lu}\S* à ))/iu, "mets "); // "mets le son", the way the ear writes it
  for (let before = ""; before !== s;) { before = s; s = s.replace(/^(?:s'il te pla[iî]t|stp|est-ce que tu (?:peux|pourrais)|tu peux|peux[- ]tu|tu pourrais|pourrais[- ]tu|(?:je (?:veux|voudrais|voulais|aimerais)|j'aimerais(?: bien)?|il (?:faut|faudrait)|faut)(?: juste| seulement| simplement)? que tu|non(?=[, ]+(?:non|je (?:veux|voudrais)|montre|affiche|ouvre|ferme|mets)(?!\p{L}))|ok|okay|d'accord|vas[- ]y|allez|ah|oui|maintenant|alors|bon|donc|euh|voilà|du coup|et|puis|ensuite)[, ]+/iu, "").replace(CHANGED_VERB, ""); }
  if (WRITE.test(s) || /^(?:dans|sur|in|on) .*(?<!\p{L})(?:écri[st]|écrire|tapes?|type|write)(?!\p{L})/iu.test(s)) return s; // "écris je pars maintenant": the end is theirs
  if (!DICTATES.test(s)) s = s.replace(/[\s,…]+(?:euh+|heu+|hum+)(?=[\s,.…]|$)[,…]*/gi, "").trim();
  return s.replace(/^(?:me |m')(?=ouvr|lire|mett|lanc|cherch|cré|ferm|mont|affich)/i, "").replace(/^(ouvres?|lis|mets|lance|crée|cherche|démarre)[- ]moi (?=\S)/i, "$1 ")
    .replace(/(?:, ?|(?<=pla[iî]t|stp) )merci(?=\s*[.!?]*$)/i, "").replace(/(?:,? (?:s'il te pla[iî]t|stp|maintenant|pour moi|please))+(?=\s*[.!?]*$)/i, "").trim();
}
// Is this really an app here? "ouvre la porte" and "ferme la bouche" name none, whatever sounds a little alike.
// exact: said with an article ("le film"), an everyday word; only an app's own name counts, not one that sounds like it.
export function knownApp(name: string, exact = false): boolean {
  const apps = installedApps(), r = resolveApp(name, apps);
  if (!("name" in r)) return false;
  const q = name.toLowerCase(), n = r.name.toLowerCase();
  return !apps.length || apps.some((a) => { const x = a.toLowerCase(); return x === n && (x === q || !exact && (/^(?:chrome|settings|vs ?code|code|word|excel|powerpoint|teams|outlook|itunes)$/.test(q) || likeness(q, a) >= 0.8)) || !exact && q.length >= 4 && !/^(?:claude|google|image|script|photo)/.test(q) && x.startsWith(`${q} `); });
}

// Apps whose name sounds like some words of the sentence ("la calque lattrice"): a hint for the model, never an order.
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function soundsLike(said: string): string[] {
  const words = fold(said).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean), names = [...new Set([...installedApps(), ...Object.keys(APPS)])].filter((n) => n.length >= 5);
  const found = new Map<string, number>();
  for (let i = 0; i < words.length; i++) for (let n = 1; n <= 3 && i + n <= words.length; n++) {
    const run = words.slice(i, i + n).join("");
    if (run.length < 5) continue;
    for (const name of names) {
      const key = fold(name).replace(/[^a-z0-9]/g, ""), gap = Math.abs(key.length - run.length);
      if (key === run || gap > 3 || key[0] !== run[0]) continue; // written right: nothing to guess
      const score = likeness(run, key); if (score >= (n === 1 ? 0.8 : 0.68)) found.set(name, Math.max(found.get(name) ?? 0, score));
    }
  }
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);
}

// Not a web search: something of theirs or on this Mac, another site, a doubt, a delay, or no subject at all.
const NOT_WEB = new RegExp("^(?:dans|mon|ma|mes|ton|ta|tes|son|sa|ses|nos|notre|vos|votre|leurs?|moi|toi|lui|pas|plus|encore|bien|mieux|ailleurs|à|ça|ce|cette|quelqu'un|où|si|rien|jamais|partout|ici|là|vite|tout|un peu|avec|les|en cours|approfondie|avancée|sur|deux secondes|ces|le$|celle|celui|chez|en ligne|en anglais|autre chose|quelque chose|un truc|qui a|comment on|this|that|it|at|in|the file|amazon for)(?:\\s|$)"
  + "|^(?:le |la |les |l'|un |une )?(?:fichier|dossier|document|mail|message|onglet|bouton|facture|contrat|conversation|session|mot|note|réponse|erreur|fenêtre|app|appli|application|fichiers pdf|photo de moi|premier résultat|meilleur résultat|bug|numéro (?:de|d'))s?(?:\\s|$)"
  + "|\\s(?:euh|sans|chez) |\\s(?:avec|dans|in|on) (?:safari|chrome|chatgpt|claude|whatsapp|mail|notes|slack)|\\s(?:et|and) (?:\\S+ \\S+ \\S+|\\S+-(?:le|la|les|moi)$)|\\s(?:dans|sur) (?:ce|cette|le|la|mon|ma|mes|l'|whatsapp|mail|drive|gmail|messages|slack|notes)|\\s(?:plus tard|demain|quand|seulement|pas|dans \\S+ (?:minute|heure|seconde)s?)(?:\\s|$)", "i");
const OTHER_SITE = / (?:sur|on|in|dans) (?:le |la |l')?(?:booking|airbnb|amazon|fnac|le bon coin|leboncoin|vinted|ebay|cdiscount|wikip[eé]dia|github|linkedin|twitter|x|(?:google )?maps|spotify|netflix|reddit|instagram|tiktok|deezer|facebook|pinterest|zara|ikea|seloger|prime video|google flights)$/;
export const notWeb = (query: string) => NOT_WEB.test(query) || OTHER_SITE.test(query);

export function frenchToEnglish(raw: string): string | null {
  const said = polite(raw);
  // "open la calculatrice", "close l'onglet": an English verb on French words.
  const t = said.toLowerCase().replace(/\s*[.!?]+$/, "").replace(/^(open|launch|close|quit|go to|reload|refresh) (?=(?:l'|le |la |les |cet |cette |un |une |mon |ma ))/, (_, v: string) => `${{ open: "ouvre", launch: "ouvre", close: "ferme", quit: "ferme", "go to": "va sur" }[v] ?? "recharge"} `);
  for (const [re, en] of FIXED) if (re.test(t)) return en === t ? null : en; // "mute" is already English

  const tab = t.match(/^(?:(?:va|passe|aller?|bascule) (?:à |sur )?)?(?:l'onglet (?:numéro )?([1-8]|un|deux|trois|quatre|cinq|six|sept|huit)|(?:le |au )(premier|deuxième|second|troisième|quatrième|cinquième|dernier) onglet)$/);
  if (tab) return `go to the ${{ un: "one", premier: "one", "1": "one", deux: "two", "2": "two", "deuxième": "two", second: "two", trois: "three", "3": "three", "troisième": "three", quatre: "four", "4": "four", "quatrième": "four", cinq: "five", "5": "five", "cinquième": "five", six: "six", "6": "six", sept: "seven", "7": "seven", huit: "eight", "8": "eight", dernier: "last" }[tab[1] ?? tab[2]]} tab`;

  const level = t.match(/^(?:mets|met|règle|monte|baisse|remets) le (?:son|volume) (?:à |au )(\d{1,3}|fond|maximum|max|minimum|moitié|la moitié)(?: ?%| pour ?cents?)?$/);
  if (level) return `set volume to ${{ fond: 100, maximum: 100, max: 100, minimum: 6, "moitié": 50, "la moitié": 50 }[level[1]] ?? level[1]}`;

  let m = t.match(/^(?:cherche|recherche|chercher|rechercher|(?:fais(?:-moi)?|faire) une recherche(?: sur(?! google| youtube))?)(?: (?:sur )?(google|youtube)(?= )(?: sur)?)? (.+?)(?: sur (google|youtube))?$/);
  // "cherche dans mes mails", "cherche le fichier …", "cherche pas", "… sur Booking": not a web search.
  if (m) {
    m[2] = m[2].replace(/^(?:sur )?(?:internet|le web) (?=\S)/, "").replace(/ sur (?:internet|le web)$/, "");
    return NEXT_ORDER.test(t) || RETRACT.test(m[2]) || notWeb(m[2]) ? null
      : `search for ${m[2]} on ${m[3] ?? m[1] ?? "google"}`;
  }

  m = t.match(/^(ouvres?|ouvrir|lances?|lancer|démarre|vas? (?:sur|dans)|aller (?:sur|dans)|(?:retourne|reviens|repasse|bascule|passe|switche?|go) (?:sur|dans|à)|fermes?|fermer|quittes?|quitter)(?: (?:l'application|l'app|l'appli))? (l'|le |la |les )?(.+)$/);
  if (m) {
    const name = m[3], quit = /^(?:ferme|quitte)/.test(m[1]);
    if (LINK.test(name) || (THING.test(name) && (m[2] || !/^(?:mail|messages)$/.test(name))) || name.split(" ").length > 3 || NOT_NOW.test(name) || (/^lance/.test(m[1]) && m[2] && name === "musique")) return null;
    if (!quit && FR_SITES[name]) return `open ${FR_SITES[name]}`;
    const app = APPS[name] ?? (name === "note" && !m[2] ? "notes" : name); // "ouvre Notes" is heard without its s
    if (m[2] && !APPS[name] && !knownApp(app, true) && !/^(?:l')/.test(m[2]) && (quit || knownApp(app))) return null; // "le film" isn't FilmCraft
    return quit ? (knownApp(app, !!m[2]) ? `quit ${app}` : null) : `open ${app}`;
  }
  return null;
}

// Said most often: Apple's recogniser is told to expect them, so "baisse le son" isn't heard as "Besançon".
export const ORDRES_DITS = ["Ouvre", "Ferme", "Quitte", "Va sur", "Cherche", "Monte le son", "Baisse le son", "Coupe le son", "Remets le son", "Mets le son à", "Encore un peu plus fort", "Un peu moins fort", "Mets le mode sombre", "Mets le mode clair",
  "Change le thème", "Ferme cet onglet", "Ouvre un nouvel onglet", "Onglet suivant", "Descends", "Remonte", "Remonte tout en haut", "Reviens en arrière", "Recharge la page", "Mets en pause", "Nouvelle session dans Claude", "Écris", "Réponds", "Résume cette page", "GitHub", "YouTube", "Google", "Gmail"];
