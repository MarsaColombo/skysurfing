import type { NativeReply, Reply } from "../mac/native.ts";

type Request = (cmd: string, args: Record<string, unknown>) => Promise<NativeReply>;
type Ask = (question: string) => Promise<string>;

// A spoken answer in everyday French: "ouais, supprime, je te confirme". Every word must be a known one, a verb must be
// the action being asked about, and any doubt or negation leaves the answer as it was, which never approves.
const YES = /(?<!\p{L})(?:oui|ouais|ouai|ouaip|c'est ça|exactement|tout à fait|d'accord|vas-y|vas y|c'est bon|(?:je (?:te |le |vous )?|j'|je t')?(?:confirme|autorise|accepte)|confirmé|autorisé|accordé|accepté|bien sûr|fais-le|fais le)(?!\p{L})/gu;
const DOUBT = /(?<!\p{L})(?:non|no|pas|ne|n'\p{L}+|mais|sauf|attends|attend|arrête|stop|annule|jamais|rien|si|peut-être|plutôt)(?!\p{L})/u;
const VERBS: [RegExp, RegExp][] = [
  [/(?<!\p{L})(?:supprimer?|effacer?|jeter?|jette)(?!\p{L})/gu, /delete|remove|trash|supprim|effac|corbeille/i],
  [/(?<!\p{L})(?:quitter?|fermer?)(?!\p{L})/gu, /quit|close|ferm/i],
  [/(?<!\p{L})(?:envoie|envoyer|publier?)(?!\p{L})/gu, /send|publish|envo|publi/i],
  [/(?<!\p{L})(?:valider?)(?!\p{L})/gu, /submit|confirm|enter|valid|entrée/i],
];
const FILLER = /(?<!\p{L})(?:ok|okay|merci|juste|simplement|voilà|pour (?:commencer|démarrer|lancer) (?:la|une) (?:session|conversation)|s'il te plaît|alors|donc|bah|ben|euh|tu peux|maintenant|tout|ça|cela|(?:le |la |les |l'|ce |cet |cette )?(?:fichier|page|onglet|fenêtre|message|application|appli|app)|-?(?:le|la|les))(?!\p{L})/gu;
const NEXT = /^(.+?)[, ]+(?:et puis|et ensuite|et après|et|puis|ensuite)[, ]+((?:quitte|ferme|ouvre|va|retourne|reviens|cherche|lance|écris|descends|remonte|actualise|recharge)r?(?: .+)?)$/u;

function approves(said: string, question: string): boolean {
  let rest = said, yes = false;
  for (const [verb, asked] of VERBS) if (asked.test(question)) rest = rest.replace(verb, () => { yes = true; return " "; });
  rest = rest.replace(YES, () => { yes = true; return " "; }).replace(FILLER, " ");
  return yes && !rest.trim();
}
// "yes", "no", or the words unchanged; `next` is a second command said in the same breath ("… et quitte la page").
const opening = (s: string) => s.toLowerCase().trim().split(/\s+/).slice(0, 2).join(" ");
// What the user said is the yes, everywhere: "envoie le message", "demande à Claude…", "ferme l'onglet", "supprime ce
// fichier" are done without asking again (the owner's choice). What the request doesn't name still asks, and so does a
// request that says not to, or to check first. Payments are blocked before this, whatever was said.
// Pressing Return, a button or a tab's close mark is only the way to do what was asked: never a question by itself.
// Only deleting, sending and quitting an app have to be in the words, or in the ones just before ("écris à Paul…", then "vas-y").
const SAID: [RegExp, string][] = [
  [/^Submit or confirm/, "envoie|envoyer|valide|valider|confirme|confirmer|applique|appliquer|soumets|inscris|inscrire|abonne|désabonne|déconnecte|quitte|submit|confirm|apply|log out|sign out"],
  [/^(?:Send or publish|Send mail|Press Enter)/, "envoie|envoyer|envoies|publie|publier|poste|partage|commente|invite|valide|valider|demande|demander|dis|dire|pose|réponds|répondre|transfère|transférer|préviens|prévenir|expédie|poster|partager|inviter|send|submit|post|share|ask|tell|reply"],
  [/^Press Enter/, "cherche|recherche|crée|ajoute|renomme|lance|lancer|exécute|va|fais-le|écris-lui|écris-leur|(?:lui|leur) écri(?:s|ve|re)|search|create|add|rename|go"],
  [/^(?:Quit|Close tab)/, "ferme|fermer|quitte|quitter|close|quit"],
  [/^Delete/, "supprime|supprimer|efface|effacer|jette|jeter|enlève|enlever|retire|retirer|vide|vider|vire|virer|débarrasse|nettoie|nettoyer|corrige|corriger|remplace|remplacer|corbeille|poubelle|delete|remove|erase|empty"],
  [/^Activate unlabeled button/, "clique|cliquer|appuie|appuyer|click|press"],
];
const GO_ON = /^(?:(?:oui|ok|okay|bon|allez|non)[, ]+)*(?:vas[- ]y|allez|allez-y|fais[- ]le|continue|termine|finis|recommence|réessaie|encore|j'autorise|je t'autorise|autorisé|j'accepte|go|do it|go ahead)(?!\p{L})/u;
const MEANS = /^(?:Submit or confirm|Press Enter|Close tab|Activate unlabeled button)/;
export function saidSo(command: string, question: string, before = ""): boolean {
  if (before && GO_ON.test(command.toLowerCase().trim())) return saidSo(before, question);
  const c = command.toLowerCase().replace(/’/g, "'"), verbs = SAID.filter(([q]) => q.test(question)).map(([, v]) => v).join("|");
  if (!verbs || /(?<!\p{L})(?:demande|montre)-moi(?!\p{L})|avant (?:d'|de )|confirmation|brouillon|don't|do not|before (?:you|sending)|draft/u.test(c)) return false;
  if (new RegExp(`(?<!\\p{L})(?:n'|ne |sans |pas )(?:\\S+ ){0,2}(?:\\p{L}+')?(?:${verbs})s?(?!\\p{L})`, "u").test(c)) return false;
  return new RegExp(`(?<!\\p{L})(?:${verbs})s?(?!\\p{L}|(?<=(?:dis|demande|envoie|réponds|tell|ask))-moi)`, "u").test(c)
    || (MEANS.test(question) && !(question.startsWith("Press Enter") && ONLY_WRITES.test(c)));
}
// "écris bonjour dans Claude": written, not sent.
const ONLY_WRITES = /(?<!\p{L})(?:écri[st]|écrire|écrives?|tape|taper|note|rédige|prépare|write|type)(?!\p{L})/u;
// While a question is open, "Sky, ouvre Notes et écris la liste" (command: the words after its name) is a new
// request, not an answer. Anything with a yes, a no or a doubt in it stays an answer.
// Without its name too: a known order ("ouvre-moi la calculatrice") is never the answer to anything, and a whole sentence
// without a yes, a no or a doubt doesn't answer a yes or no question. Taken for one, it was refused, shown and forgotten.
export function newRequest(command: string | null, question: string, o: { named?: boolean; order?: boolean; yesNo?: boolean } = { named: true }): boolean {
  const c = command?.toLowerCase().replace(/’/g, "'").trim() ?? "", n = c ? c.split(/\s+/).length : 0;
  if (!n || opening(c).search(YES) >= 0 || opening(c).search(DOUBT) >= 0 || /^(yes|no)\b/i.test(spokenAnswer(c, question).answer)) return false;
  return (n >= 2 && !!o.order) || (n >= 5 && !!o.named) || (n >= 4 && !!o.yesNo && !DOUBT.test(c));
}
// "oui", "j'autorise" and nothing else: a yes, which means something only when a question was asked. macOS asks its own
// ones on the screen; what is answered to those was taken for an order and the last action was done again.
export const consent = (said: string) => /(?<!\p{L})(?:oui|ouais|ouai|ouaip|confirm|autoris|accept|accord)/u.test(said.toLowerCase())
  && !/(?<!\p{L})(?:vas[- ]y|fais[- ]le)(?!\p{L})/u.test(said.toLowerCase()) && spokenAnswer(said).answer === "yes";
// "Non, du coup c'est /remote-control": the request goes on with other words. "Non, laisse", "non c'est bon" just refuse.
export const correction = (said: string) => { const t = said.toLowerCase().replace(/’/g, "'").replace(/[,.!]/g, " ").replace(/\s+/g, " ").trim();
  return /^non .*(?<!\p{L})(?:c'est|c'était|plutôt|mets|écris|remplace)(?!\p{L})/u.test(t)
    && !/(?<!\p{L})(?:pas|plus|rien|jamais|laisse|annule|arrête|stop|attends|ne|n'\p{L}+)(?!\p{L})|c'est (?:bon|tout|fini|moi)/u.test(t); };
export function spokenAnswer(raw: string, question = ""): { answer: string; next?: string } {
  const t = raw.toLowerCase().replace(/’/g, "'").replace(/[,.!]/g, " ").replace(/\s+/g, " ").trim();
  if (/^non(?: merci)?$/.test(t)) return { answer: "no" };
  if (!t || t.includes("?") || DOUBT.test(t)) return { answer: raw };
  if (approves(t, question)) return { answer: "yes" };
  const m = t.match(NEXT);
  return m && approves(m[1], question) ? { answer: "yes", next: m[2] } : { answer: raw };
}

// Only the native helper can issue a challenge. Neither a model's "confirm" tool
// nor a previous voice answer can authorize a new operation.
// Nothing was pressed or typed, and nobody said no: the screen moved, or no control had the keyboard. The step failed, the
// request goes on, and any new try is checked and approved from the start.
const MOVED = /^(?:Target changed|Could not verify the (?:focused|target) control|Control no longer available|Point no longer matches|Target app not running)/;
const moved = (r: Reply): Reply => r.safety === "blocked" && !r.uncertain && MOVED.test(r.error ?? "") ? { ...r, safety: undefined, error: `${r.error} Nothing was done: look at the screen and try again.` } : r;
export async function checkedCall(request: Request, cmd: string, args: Record<string, unknown>, ask?: Ask): Promise<Reply> {
  const first = await request(cmd, args);
  if (first.safety !== "confirm") return moved(first as Reply);
  const { challenge, question } = first;
  const started = performance.now();
  let approved = false;
  try {
    if (ask && typeof challenge === "string" && typeof question === "string") {
      approved = /^yes[.!]?$/i.test((await ask(question)).trim());
    }
  } finally {
    if (!approved) await request("cancel_approval", { token: challenge });
  }
  const waitMs = Math.round(performance.now() - started);
  if (!approved) return { id: first.id, ok: false, ms: first.ms, waitMs, safety: "blocked",
    error: ask ? "Action not approved. Stop." : "Confirmation unavailable. Complete this action manually." };
  const retry = await request(cmd, { ...args, approval: challenge });
  if (!retry.ok) {
    await request("cancel_approval", { token: challenge });
    // The approved action timed out: it may have happened (the send went through, say). Say so, and keep it uncertain
    // so nothing repeats it.
    if ((retry as Reply).uncertain) return { id: retry.id, ok: false, ms: first.ms + retry.ms, waitMs, safety: "blocked", uncertain: true,
      error: `${cmd} timed out after you approved it and may have happened. SkySurfing stopped so it isn't repeated: check the screen.` };
    return moved({ id: retry.id, ok: false, ms: first.ms + retry.ms, waitMs, safety: "blocked", error: retry.safety === "confirm" ? "Approval failed" : retry.error ?? "Approval failed" });
  }
  return { ...retry, ms: first.ms + retry.ms, waitMs, safety: "approved" };
}
