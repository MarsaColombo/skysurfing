// SkySurfing's voice: short spoken replies (macOS `say`, on this Mac), and the name that wakes it in hands-free mode.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { NAME, WAKE } from "../commands/french.ts";
import { NAME_ELSEWHERE, otherLanguage } from "../commands/languages.ts";

const FR = () => (process.env.SKY_LOCALE ?? "").startsWith("fr");

// What follows its name (french.ts has the spellings), or null when the sentence isn't for it.
export function wakeCommand(text: string): string | null {
  const m = text.match(WAKE) ?? (otherLanguage() ? text.match(NAME_ELSEWHERE) : null);
  return m ? text.slice(m[0].length) : null;
}

// The ear's words, with the name the live recogniser heard when the ear wrote it another way: cut where the order begins.
export function withName(heard: string, live: string): string {
  const order = wakeCommand(live);
  if (order === null || wakeCommand(heard) !== null) return heard;
  const said = heard.split(/\s+/), first = wordsOf(order)[0], at = first ? said.slice(0, 5).findIndex((w) => wordsOf(w)[0]?.slice(0, 4) === first.slice(0, 4)) : -1; // "descends", "descend"
  if (!first && said.length <= 2) return "Sky";
  return `Sky, ${at >= 0 ? said.slice(at).join(" ") : heard.replace(/^(?:[^\s,]+ ){0,3}[^\s,]+,\s*|^(?:sk|scai|esq)\S*\s*/i, "")}`;
}

// The most natural voice installed for their language, from `say -v ?`: Premium, then Enhanced (macOS translates that word),
// then the basic one every Mac has (Thomas in French). "Flo (Français (France))" is a basic voice too, despite its parentheses.
export function bestVoice(list: string, tag = "fr_FR"): string {
  const all = list.split("\n").map((l) => l.match(/^(.+?)\s+([a-z]{2,3}_\w+)\s+#/)).filter((m) => m && !/\(.*\(/.test(m[1])) as RegExpMatchArray[];
  const near = all.filter((m) => m[2] === tag), mine = (near.length ? near : all.filter((m) => m[2].split("_")[0] === tag.split("_")[0])).map((m) => m[1]), better = mine.filter((n) => /\(/.test(n));
  return better.find((n) => /premium/i.test(n)) ?? better[0] ?? (tag === "fr_FR" ? "Thomas" : mine[0] ?? "");
}
// The voice picked in System Settings wins, except the compact one every Mac starts with. A Siri voice, the most natural, is never in
// `say -v ?`: it only speaks as the system voice, so `say` gets no name then.
export const systemVoiceIsChosen = (selections: string, language = "fr") => {
  const id = selections.match(new RegExp(`boundLanguage = "?${language}\\b[^}]*?voiceId = "?([^";\\s]+)`))?.[1];
  return !!id && !/compact/i.test(id);
};
const EN = () => /^en/i.test(process.env.SKY_LOCALE || "en"), TAG = () => (FR() ? "fr_FR" : (process.env.SKY_LOCALE ?? "").replace("-", "_"));
let voice = FR() ? "Thomas" : ""; // "" is the system voice
// Looked up at the start and after each reply, so a voice downloaded meanwhile is used without a restart.
const findVoice = () => {
  if (EN() || process.env.SKY_SPEAK !== "1") return;
  execFile("/usr/bin/defaults", ["read", "com.apple.Accessibility", "SpokenContentDefaultVoiceSelectionsByLanguage"], (e, chosen) => {
    if (!e && systemVoiceIsChosen(chosen, TAG().split("_")[0])) { voice = ""; return; }
    execFile("/usr/bin/say", ["-v", "?"], (e, out) => { if (!e) voice = bestVoice(out, TAG()); }).unref();
  }).unref();
};
findVoice();

// What the model answers when an overheard sentence wasn't meant for SkySurfing. Never spoken, and it doesn't keep SkySurfing awake.
export const NOT_FOR_ME = (reply = "") => /^[\s."'…]+$/.test(reply);

let talking: ChildProcess | null = null, said = "", endedAt = 0;
// What SkySurfing is saying aloud, for the island; null when it stops.
let onSpeaking: (text: string | null) => void = () => {};
export const whenSpeaking = (f: typeof onSpeaking) => { onSpeaking = f; };
export function hush() { if (talking) onSpeaking(null); talking?.kill(); talking = null; endedAt = 0; said = ""; }
// "Tais-toi, Sky": stops everything and sleeps; only its name wakes it. Recognition also writes "tait toi", "t'es toi".
const SHUT_UP = new RegExp(`^(?:${NAME} )?(?:(?:tais|tait|taie|tai|t'es|tes) toi|taisez vous|silence|chut)(?: (?:${NAME}|maintenant|s'il te plaît))*$`, "u");
export const QUIET = (text: string) => SHUT_UP.test(text.toLowerCase().replace(/’/g, "'").replace(/[-,.!?]/g, " ").replace(/\s+/g, " ").trim());

// Someone talks over SkySurfing: it stops at once. If no words follow (a cough, a door), it says its reply again.
let cut = "";
export function cutIn(): boolean { if (!talking) return false; const was = said; hush(); cut = was; return true; }
export function nothingSaid() { const was = cut; cut = ""; if (was) speak(was); }
export const wordsFollowed = () => { cut = ""; };
// Through loudspeakers the microphone hears SkySurfing too: only words that aren't its own are someone else's.
export function othersWords(heard: string, spoken = said): boolean {
  const own = new Set(wordsOf(spoken));
  return wordsOf(heard).slice(-3).filter((w) => !own.has(w)).length >= 2;
}
// An English reply isn't read with a French accent: "say" gets the Mac's English voice.
export const inEnglish = (t: string) => {
  const w = t.toLowerCase().match(/[\p{L}']+/gu) ?? [], n = (l: RegExp) => w.filter((x) => l.test(x)).length;
  return n(/^(the|is|it|it's|i|i'm|you|your|and|to|of|for|with|that|this|done|what|not|don't|have|has|my|are)$/) > n(/^(le|la|les|un|une|des|du|de|est|c'est|je|j'ai|tu|ton|ta|tes|et|à|dans|pour|avec|que|qui|pas|il|elle|sur|l'.+|d'.+)$/);
};
const OURS = /^(?:Done\.|Okay, |Sorry, |Yes\?)/; // in the other languages, only its own few fixed replies are English
export function speak(text: string) {
  if (process.env.SKY_SPEAK !== "1") return;
  const words = text.replace(/\[\[|\]\]|[*_`#]/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  if (!words) return;
  hush(); cut = "";
  const p = spawn("/usr/bin/say", [...(!EN() && (FR() ? inEnglish(words) : OURS.test(words)) ? ["-v", "Samantha"] : !EN() && voice ? ["-v", voice] : []), "-f", "-"], { stdio: ["pipe", "ignore", "ignore"] });
  talking = p; said = words; endedAt = Infinity;
  onSpeaking(words);
  const done = () => { if (talking === p) { talking = null; endedAt = Date.now() + 400; onSpeaking(null); } findVoice(); }; // the speaker's tail
  p.on("exit", done); p.on("error", done);
  p.stdin.on("error", () => {});
  p.stdin.end(words);
}
process.on("exit", hush);

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
// Did the microphone hear SkySurfing itself? Only speech that began while SkySurfing was talking can be. An answer to a question
// never counts then: SkySurfing reading its own question aloud must not be able to approve it.
export function isEcho(heard: string, startedAt: number, answering: boolean, spoken = said, until = endedAt): boolean {
  if (startedAt >= until) return false;
  if (answering) return true;
  const own = new Set(wordsOf(spoken)), w = wordsOf(heard);
  return !w.length || w.filter((x) => own.has(x)).length / w.length >= 0.5;
}

const ASKS: Record<string, string> = {
  "Quit": "Quitter", "Close tab or window": "Fermer l'onglet ou la fenêtre", "Delete": "Supprimer", "Delete or remove": "Supprimer",
  "Send or publish": "Envoyer ou publier", "Submit or confirm": "Valider", "Send mail or use shortcut": "Envoyer le message",
  "Press Enter (may send or submit)": "Appuyer sur Entrée, ce qui peut envoyer", "Activate unlabeled button": "Appuyer sur un bouton sans nom",
};
// The native check asks in English ("Delete in Finder?").
export function inFrench(question: string): string {
  const m = question.match(/^(.+?) in (.+)\?$/);
  return FR() && m && ASKS[m[1]] ? `${ASKS[m[1]]} ${m[1] === "Quit" ? "" : "dans "}${m[2]} ?` : question;
}

// The spoken reply to a finished request. SkySurfing's own messages are English and technical, so French gets short ones;
// a model already answers in one short sentence in your language.
export function replyFor(a: { path: string; ok: boolean; result?: string; error?: string }): string {
  if (a.path === "stop" || a.path === "ignored") return "";
  if (NOT_FOR_ME(a.result)) return "";
  if (a.ok) return a.path === "model" ? a.result ?? "" : FR() ? "C'est fait." : "Done.";
  if (/superseded|stopped/i.test(a.error ?? "")) return "";
  if (/not approved|didn't agree|no answer/i.test(`${a.error} ${a.result}`)) return FR() ? "D'accord, j'annule." : "Okay, cancelled.";
  return FR() ? "Désolé, ça n'a pas marché." : "Sorry, that didn't work.";
}
