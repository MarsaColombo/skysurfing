// From what a recogniser heard to a command SkySurfing can carry out, with no model. Three parts:
//   intentOf(text)   what SkySurfing would do with these words, or "model" when no instant command fits
//   correct(text)    near-miss words fixed against SkySurfing's own commands ("open profile files" -> "open profile five"),
//                    only when the words as heard aren't a command and one known command is clearly closest
//   choose(...)      the live recogniser's words, or a second opinion (whisper) when the live ones aren't a command
import { fastPlan, namesMore, normalize, WRITE, type Plan, type Step } from "../commands/fastpath.ts";
import { polite, RETRACT } from "../commands/french.ts";
import { wakeCommand } from "./voice.ts";
import { isProfileCommand, PROFILE_LIST } from "../commands/profiles.ts";
import { chromeProfilesInOrder, likeness, ordinal, rank, resolveApp } from "../commands/names.ts";

// Questions SkySurfing answers by reading the Mac (main.ts), no model needed.
export const COUNT_TABS = /^(?:(?:can|could) you )?(?:please )?(?:(?:tell|show) me )?(?:how many|the number of)\b.{0,40}\btabs?\b/i;
export const LIST_APPS = /^(?:(?:can|could) you )?(?:please )?(?:(?:what|which)\b.{0,30}\b(?:apps|applications|programs)\b.{0,25}\b(?:running|open|active)\b|(?:list|show(?: me)?|tell me)\b.{0,20}\b(?:running|open|active)?\s*(?:apps|applications|programs)\b(?!.*\b(?:folder|store)\b))/i;

const clean = (s: string) => s.replace(/[“”"?!.,]/g, " ").replace(/\s+/g, " ").trim();

// What SkySurfing would do, as a short label: "open_app:Kiro", "key:cmd+w", "profile:ecultify", "profile#5", "model".
export function intentOf(raw: string): string {
  const text = clean(raw);
  if (!text) return "nothing";
  if (PROFILE_LIST.test(text)) return "list_profiles";
  if (COUNT_TABS.test(text)) return "count_tabs";
  if (LIST_APPS.test(text)) return "list_apps";
  const profiles = chromeProfilesInOrder();
  if (isProfileCommand(text) && profiles.length) {
    const n = ordinal(text);
    if (n) return `profile#${n}`;
    const top = rank(text, profiles, (p) => p.name)[0];
    return top && top.score >= 0.72 ? `profile:${top.item.name.toLowerCase()}` : "profile:?";
  }
  const plan = fastPlan(text);
  if (!plan) return "model";
  return plan.steps.map((s) => {
    const a = s.args ?? {};
    if (s.cmd === "open_app" || s.cmd === "quit_app") {
      const r = resolveApp(String(a.name ?? ""));
      if ("name" in r) return `${s.cmd}:${r.name}`;
      if ("generic" in r) return `${s.cmd}:?`;
      // Not an app on this Mac but a Chrome profile's name ("open travail"): that profile.
      const p = rank(String(a.name ?? ""), profiles, (x) => x.name)[0];
      return s.cmd === "open_app" && p && p.score >= 0.85 ? `profile:${p.item.name.toLowerCase()}` : `${s.cmd}:${a.name} (not installed)`;
    }
    if (s.cmd === "key") return `key:${a.combo}`;
    if (s.cmd === "applescript") return "music";
    if (s.cmd === "appearance") return `appearance:${a.dark ? "dark" : "light"}`;
    if (s.cmd === "volume") return `volume:${a.mute !== undefined ? (a.mute ? "mute" : "unmute") : typeof a.set === "number" ? `set ${a.set}` : Number(a.change) < 0 ? "down" : "up"}`;
    if (s.cmd === "open_url") { const q = String(a.url).match(/[?&]q=([^&]+)/); return q ? `search:${decodeURIComponent(q[1]).toLowerCase()}` : `open_url:${String(a.url).replace(/^https?:\/\//, "").replace(/\/$/, "")}`; }
    return `${s.cmd}:${JSON.stringify(a)}`;
  }).join(" + ");
}
export const understood = (intent: string) => intent !== "model" && intent !== "nothing" && !intent.includes("?") && !intent.includes("(not installed)") && !/^search:(for|the|a|on|about|me)?$/.test(intent);
// Commands that are complete as soon as they're said. "Open Notes" and "search for" often go on ("…and type buy
// milk", "…best pizza"), so those wait the usual time; so does anything ending on a word like "and", "for", "the".
const ENDS = /^(key:(?!return|cmd\+delete)|volume:|music|count_tabs|list_apps|list_profiles|quit_app:|profile[#:])/;
// Not \b: after "è" it sees a new word, and "bibliothèque" would end on "que".
export const DANGLING = /(?<![\p{L}\p{N}_])(and|then|for|the|a|an|to|of|in|on|with|type|write|open|search|my|at|from|into|about|called|named|et|puis|ouvre|cherche|écris|ferme|quitte|le|la|les|un|une|de|du|des|dans|sur|avec|pour|mon|ma|mes|que|qui|je|tu|il|au|aux|à|en|par|ou|mais|ce|cette|ces|sa|ses|ton|ta|tes|est-ce|ensuite|[a-zé]['’])$/iu;
// The second pass over a recording is the better one, but now and then it comes back empty or drops part of a sentence
// that the live pass did hear. Two more words live: those are what was said.
export const fuller = (final: string, live: string) => { const n = (s: string) => s.split(/\s+/).filter(Boolean).length; return n(live) >= n(final) + 2 || !final.trim() ? live : final; };
// The first part of a sentence still being said, once a second part has begun: "ouvre Safari" in "ouvre Safari et cherche".
export const earlyClause = (heard: string) => heard.match(/^\s*(.+?),?\s+(?:et|puis|ensuite|and|then)\s+\S/i)?.[1];
export const completeNow = (raw: string) => { const text = wakeCommand(raw) ?? raw; const i = intentOf(correct(text).text); return understood(i) && ENDS.test(i.split(" + ").at(-1)!) && !DANGLING.test(clean(text)); };

// ---------- before the end of the sentence ----------
// Done on half a sentence: only what undoes nothing and can be done twice. Sending, deleting, closing, quitting,
// writing, pasting and searching (the words go on) wait for the whole of it.
const HARMLESS_KEYS = /^(?:pageup|pagedown|cmd\+[1-9]|ctrl\+(?:shift\+)?tab)$/;
const harmless = (p: Plan) => !p.only && p.steps.every((s) => s.cmd === "open_app" || s.cmd === "switch_tab" || (s.cmd === "open_url" && !/[?&](?:q|search_query)=/.test(String(s.args?.url))) || (s.cmd === "key" && HARMLESS_KEYS.test(String(s.args?.combo))));
const STABLE_MS = 300, DICTATED_MS = 700, MAX_DROPS = 2;
const FREE_TEXT = /(?<!\p{L})(?:demande|dis|écri[st]|écrire|rédige|note|tape|type|write|ask|tell)(?!\p{L})/iu; // people pause while they make it up
const canon = (s: string) => polite(wakeCommand(s) ?? s).toLowerCase().replace(/[“”"?!.,:;…]/g, " ").replace(/(?<!\p{L})(?:euh|hum|heu)(?!\p{L})/gu, " ").replace(/\s+/g, " ").trim();
// Is the request prepared still the one being made? Punctuation and politeness don't change it; any other word does.
export const sameRequest = (a: string, b: string) => canon(a) === canon(b);
const starts = (steps: Step[], acted: Step[]) => acted.length <= steps.length && acted.every((s, i) => JSON.stringify(s) === JSON.stringify(steps[i]));
// The plan of the whole sentence without what was done while it was being said.
export function restOf(plan: Plan, acted: Step[] = []): Plan {
  let n = 0;
  while (n < acted.length && JSON.stringify(plan.steps[n]) === JSON.stringify(acted[n])) n++;
  return n ? { ...plan, steps: plan.steps.slice(n), preferTab: undefined } : plan;
}

export type Anticipation = { act?: Step[]; preferTab?: string; prepare?: string; drop?: true };
// What may be done now with the words heard so far. Pure: the caller keeps the state and passes it back.
//   stableMs  since the words last changed        acted    steps already done in this sentence
//   prepared  the request already sent to Claude  dropped  how many were thrown away in this sentence
// act: do these steps now. prepare: send Claude this request, its actions held until the sentence ends.
// drop: throw the prepared one away. Nothing: wait.
export function anticipate(o: { text: string; stableMs: number; acted?: Step[]; prepared?: string; dropped?: number }): Anticipation {
  const said = (wakeCommand(o.text) ?? o.text).trim(), acted = o.acted ?? [], out: Anticipation = {};
  const stale = o.prepared !== undefined && !sameRequest(o.prepared, said);
  if (stale) out.drop = true;
  // The parts already complete, longest first: each ends where "et", "puis", "and"… starts another.
  const joins = [...said.matchAll(/,?\s+(?:et|puis|ensuite|and|then)\s+(?=\S)/gi)].reverse();
  const parts = joins.map((j) => ({ part: said.slice(0, j.index), next: said.slice(j.index + j[0].length) }));
  if (o.stableMs >= STABLE_MS) parts.unshift({ part: said, next: "" });
  for (const { part, next } of parts) {
    const plan = fastPlan(part);
    if (!plan) continue;
    if (!harmless(plan)) continue;
    const last = plan.steps.at(-1)!;
    // "va sur YouTube et cherche …" is one page, the results: the site alone isn't opened first.
    if (last.cmd === "open_url" && next && /^(?:c|ch|che|cher|cherc|cherch|cherche|f|fa|fai|fais|re\w*|s|se|sea|sear|searc|search|l|lo|loo|look|t|tr\w*)(?:\s|$)/i.test(next)) continue;
    if (next && /^(?:p|pu|pui|puis|pas|e|en|n|no|non|not|ne|finalement|laisse|ensuite|après|and|then|stop|arrête|annule|attends|oublie|wait|cancel|don't)(?:\s|$)/i.test(next)) continue; // "… et puis non"
    // After a pause alone, only an app is opened: "monte… le son", "va sur YouTube… et cherche" would do something else.
    if (!next && (last.cmd !== "open_app" || namesMore(last))) continue; // "ouvre Claude": Admin, Privé?
    if (!understood(intentOf(part))) continue;
    const todo = starts(plan.steps, acted) ? plan.steps.slice(acted.length) : RETRACT.test(said) ? plan.steps : [];
    if (todo.length) { out.act = todo; if (plan.preferTab && todo.length === plan.steps.length) out.preferTab = plan.preferTab; }
    break;
  }
  const dropped = (o.dropped ?? 0) + (stale ? 1 : 0), tail = said.split(/\s(?:et|puis|ensuite|and|then)\s/i).at(-1)!;
  if ((o.prepared === undefined || stale) && dropped < MAX_DROPS && o.stableMs >= (FREE_TEXT.test(said) ? DICTATED_MS : STABLE_MS) * 2 ** dropped
    && said.split(/\s+/).length >= 4 && tail.trim().split(/\s+/).length >= 2 && !DANGLING.test(clean(said)) && !fastPlan(said)) out.prepare = said;
  return out;
}

// How much silence ends the sentence, when the words alone say it is over: 260 ms if doing it by mistake costs nothing
// and nothing usually follows, 350 ms if it does ("monte" le son, "ferme cet onglet"). undefined: the listener's own
// delays, longer for a sentence that goes on.
export function endpointMs(text: string): number | undefined {
  if (!completeNow(text)) return undefined;
  const p = fastPlan(wakeCommand(text) ?? text);
  return p?.steps.every((s) => s.cmd === "volume" || (s.cmd === "key" && /^(?:cmd\+[1-9]|ctrl\+(?:shift\+)?tab)$/.test(String(s.args?.combo)))) ? 260 : 350;
}

// SkySurfing's own commands, the way people say them. A slot word ({n}, {app}) matches any word there.
const COMMANDS = [
  "close all the tabs", "close this tab", "get rid of this tab", "new tab", "open a new tab", "next tab", "previous tab", "reopen the tab",
  "go to my {n} tab", "go to tab {n}", "go back", "go back a page", "go forward", "reload the page",
  "make the text bigger", "make the text smaller", "zoom in", "zoom out", "scroll down", "scroll up",
  "turn the sound up", "turn the sound down", "turn the sound down a little", "turn the sound up a little", "mute", "unmute",
  "open profile {n}", "open the {n} profile", "what profiles do i have", "how many tabs do i have", "what apps are running",
  "open {app}", "close {app}", "quit {app}", "switch to {app}",
];
const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "last"];
const SMALL = new Set(["the", "a", "an", "this", "that", "my", "to", "of", "in", "on", "it"]);
const FILLER = new Set(["please", "uh", "um", "now", "ok", "okay", "so", "just", "hey", "skysurfing", "can", "you", "could", "would"]);
const wordsOf = (s: string) => normalize(clean(s)).split(" ").filter((w) => w && !FILLER.has(w));
// How a heard word fits a command word: 1 the same or alike enough, 0 not.
const fits = (heard: string, want: string) => (want === "{app}" ? 1 : want === "{n}" ? (NUMBERS.some((n) => likeness(heard, n) >= 0.6) ? 1 : 0) : heard === want || likeness(heard, want) >= 0.6 ? 1 : 0);
function alignment(heard: string[], want: string[]): number {
  // "quit {app}": the command's words must all fit the start; whatever follows is the app, however many words.
  if (want.at(-1) === "{app}") {
    const head = want.slice(0, -1);
    return heard.length > head.length && head.every((w, i) => fits(heard[i], w)) ? 1 : 0;
  }
  const d = Array.from({ length: heard.length + 1 }, () => Array(want.length + 1).fill(0));
  for (let i = 1; i <= heard.length; i++) for (let j = 1; j <= want.length; j++) d[i][j] = Math.max(d[i - 1][j], d[i][j - 1], d[i - 1][j - 1] + fits(heard[i - 1], want[j - 1]));
  // Every word that carries the meaning ("sound", "tab", "bigger") must have a match: "turn the light down" isn't the
  // volume. Only small words ("the", "a", "this") may be misheard as other small words.
  if (!want.filter((w) => !SMALL.has(w)).every((w) => heard.some((h) => fits(h, w)))) return 0;
  return d[heard.length][want.length] / Math.max(heard.length, want.length);
}
// Near-miss words fixed against SkySurfing's commands, keeping the heard word for {app} and the closest number for {n}.
export function correct(raw: string): { text: string; from?: string } {
  const text = clean(raw);
  // The near misses below are English: "quitte la conversation" must not become "quit la conversation", nor "cierra" anything else.
  if (!(process.env.SKY_LOCALE ?? "en").startsWith("en")) return { text };
  if (understood(intentOf(text))) return { text };
  const heard = wordsOf(text);
  if (heard.length < 1 || heard.length > 8) return { text };
  const scored = COMMANDS.map((c) => ({ c, score: alignment(heard, c.split(" ")) })).sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || best.score < 0.75 || (next && best.score - next.score < 0.1 && best.c.split(" ").length === next.c.split(" ").length)) return { text };
  // Rebuild: the command's words, the heard words in the slots.
  const want = best.c.split(" ");
  const out: string[] = [];
  let i = 0;
  for (const w of want) {
    if (w === "{app}") { out.push(heard.slice(i).join(" ")); i = heard.length; continue; }
    while (i < heard.length && !fits(heard[i], w) && heard.length - i > want.length - out.length) i++;
    if (w === "{n}") { const h = heard[i] ?? ""; out.push(NUMBERS.map((n) => ({ n, s: likeness(h, n) })).sort((a, b) => b.s - a.s)[0].n); }
    else out.push(w);
    if (i < heard.length && fits(heard[i], w)) i++;
  }
  const fixed = out.join(" ").trim();
  return understood(intentOf(fixed)) ? { text: fixed, from: text } : { text };
}

// The words to act on: the live recogniser's (corrected), or the second opinion's when the live ones aren't a command
// and the second opinion's are. secondOpinion is called only then, so it costs time only for those commands.
// One sentence, heard several times: the ear first, then Apple's recogniser from the recording, then live. The ear is the
// best on long sentences; but when it turns an order known at once into something that isn't one ("Baisse le son" heard
// as "Besançon"), another hearing that is an order wins. Measured: bench/transcription.ts.
export function bestHeard(ear: string, others: string[], known: (text: string) => boolean): string {
  const n = (s: string) => s.split(/\s+/).filter(Boolean).length;
  return known(ear) ? ear : others.find((o) => n(o) > 0 && n(ear) <= n(o) + 2 && known(o)) ?? ear;
}

export async function choose(live: string, secondOpinion?: () => Promise<string>): Promise<{ text: string; intent: string; used: "live" | "second"; corrected?: string }> {
  // No words from the live recogniser: a breath, a cough, a sound. whisper would make words up, so it isn't asked.
  if (!clean(live)) return { text: "", intent: "nothing", used: "live" };
  // Dictated words keep their punctuation: "écris Ça va, Paul ?" is typed as it was said.
  if (WRITE.test(polite(wakeCommand(live) ?? live))) return { text: live.trim(), intent: intentOf(live), used: "live" };
  // The words as heard, commas included ("Safari, non, Notes"), unless a near miss was corrected. The last full stop goes:
  // a recogniser puts one on a sentence cut short too.
  const asHeard = (c: { text: string; from?: string }, raw: string) => c.from ? c.text : raw.replace(/[\s.…]+$/, "").trim();
  const a = correct(live), ia = intentOf(a.text);
  if (understood(ia) || !secondOpinion) return { text: asHeard(a, live), intent: ia, used: "live", corrected: a.from };
  const second = await secondOpinion().catch(() => ""), b = correct(second), ib = intentOf(b.text);
  if (understood(ib)) return { text: asHeard(b, second), intent: ib, used: "second", corrected: b.from };
  return { text: asHeard(a, live), intent: ia, used: "live", corrected: a.from };
}
