// The fast path: common commands mapped straight to actions with no model call.
// Anything not matched here goes to Claude. Keep this list boring and unambiguous.

import { frenchToEnglish, knownApp, NEXT_ORDER, NOT_NOW, notWeb, polite, RETRACT, WRITE } from "./french.ts";
import { installedApps } from "./names.ts";
import { macOrder } from "./mac-orders.ts";

export type Step = { cmd: string; args?: Record<string, unknown> };
// only "claude": the words name no app ("envoie", "nouvelle session"); they mean the Claude in front, and nothing else.
export type Plan = { label: string; steps: Step[]; preferTab?: string; only?: "claude" };

const KEYS: Record<string, string> = {
  "new tab": "cmd+t", "close tab": "cmd+w", "next tab": "ctrl+tab", "previous tab": "ctrl+shift+tab",
  "reload": "cmd+r", "refresh": "cmd+r", "reload page": "cmd+r", "go back": "cmd+[", "back": "cmd+[",
  "go forward": "cmd+]", "forward": "cmd+]", "copy": "cmd+c", "paste": "cmd+v", "cut": "cmd+x",
  "undo": "cmd+z", "redo": "cmd+shift+z", "select all": "cmd+a", "save": "cmd+s", "new window": "cmd+n",
  "find": "cmd+f", "scroll down": "pagedown", "scroll up": "pageup", "page down": "pagedown", "page up": "pageup",
  "enter": "return", "press enter": "return", "escape": "escape", "spotlight": "cmd+space",
  "zoom in": "cmd+=", "zoom out": "cmd+-", "mission control": "ctrl+up", "close window": "cmd+w",
  "reopen tab": "cmd+shift+t", "minimize": "cmd+m", "hide this app": "cmd+h", "new incognito window": "cmd+shift+n", "address bar": "cmd+l",
};

const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com", gmail: "https://mail.google.com", github: "https://github.com",
  google: "https://www.google.com", twitter: "https://x.com", x: "https://x.com", linkedin: "https://www.linkedin.com",
  instagram: "https://www.instagram.com", "google drive": "https://drive.google.com", drive: "https://drive.google.com",
  "google docs": "https://docs.google.com", "google sheets": "https://sheets.google.com", chatgpt: "https://chatgpt.com",
  claude: "https://claude.ai", netflix: "https://www.netflix.com", amazon: "https://www.amazon.in", reddit: "https://www.reddit.com",
  wikipedia: "https://en.wikipedia.org", wiki: "https://en.wikipedia.org", "google maps": "https://maps.google.com", maps: "https://maps.google.com",
  "whatsapp web": "https://web.whatsapp.com", flipkart: "https://www.flipkart.com", hotstar: "https://www.hotstar.com", "prime video": "https://www.primevideo.com",
  facebook: "https://www.facebook.com", "google calendar": "https://calendar.google.com", "google news": "https://news.google.com", perplexity: "https://www.perplexity.ai",
};

const WORD_KEYS: Record<string, string> = {
  command: "cmd", cmd: "cmd", control: "ctrl", ctrl: "ctrl", option: "opt", alt: "opt", shift: "shift",
  enter: "return", return: "return", escape: "escape", space: "space", tab: "tab", delete: "delete", backspace: "delete",
  up: "up", down: "down", left: "left", right: "right", plus: "=", minus: "-",
};

export function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[,!?]/g, "")
    .replace(/\.+$/, "")
    .replace(/^(hey |ok |okay )?skysurfing\b[, ]*/, "")
    .replace(/^(please |can you |could you |would you |kindly |just )+/, "")
    .replace(/( please| now| for me)+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

// A spoken address may arrive as "example. com"; a sentence that merely ends in one ("a new tab and go to github.com") is not one.
const spokenUrl = (s: string) => s.replace(/\s*\.\s*/g, ".");
const looksLikeUrl = (s: string) => !/\s/.test(spokenUrl(s)) && (/^(https?:\/\/|www\.)/.test(s) || /\.(com|fr|bj|in|org|io|net|dev|ai|co|app|me|so)(\/|$)/.test(spokenUrl(s)));
// "… and open the first result", "… then go to …": a second action means a plan, which is a model's job.
const SECOND_ACTION = /\b(and (then )?|then |, ?)(open|click|press|go|tell|read|show|play|search|type|close|find|switch|sign)\b|\bgo to\b.*\band\b/;

// URL paths are case-sensitive, so a URL is cut from the original words, not the lower-cased ones.
function original(raw: string, piece: string): string {
  const i = raw.toLowerCase().indexOf(piece);
  return i >= 0 ? raw.slice(i, i + piece.length) : piece;
}

// A well-known site by its spoken name ("youtube", "google maps"), or null.
export function siteUrl(name: string): string | null {
  return SITES[name.toLowerCase().replace(/^(the )/, "").replace(/ (website|site|dot com)$/, "").replace(/\.com$/, "").trim()] ?? null;
}

function urlFor(target: string, raw: string): string | null {
  const t = target.replace(/^(the )/, "").replace(/ (website|site|dot com)$/, "").trim();
  if (SITES[t]) return SITES[t];
  if (looksLikeUrl(t)) return spokenUrl(original(raw, t));
  return null;
}

function comboFromWords(words: string): string | null {
  const parts = words.replace(/\+/g, " ").split(" ").filter(Boolean).map((w) => WORD_KEYS[w] ?? w);
  if (!parts.length || parts.some((p) => p.length > 1 && !Object.values(WORD_KEYS).includes(p) && !/^(f\d+|pageup|pagedown|home|end)$/.test(p))) return null;
  return parts.join("+");
}

const BROWSER = "(chrome|google chrome|safari|opera|opera gx|brave|edge|arc|firefox)";

// Every order, one or several in a row. An order with a part not understood is null as a whole: it is never half done.
export function fastPlan(raw: string): Plan | null {
  const said = polite(raw);
  // "descends deux fois": keys and the sound only.
  const times = said.match(/^(.+?),? (deux|trois|quatre|cinq|[2-5]) fois[.!]?$/i);
  if (times) {
    const one = fastPlan(times[1]), n = { deux: 2, trois: 3, quatre: 4, cinq: 5 }[times[2].toLowerCase()] ?? Number(times[2]);
    return one?.steps.length === 1 && /^(?:key|volume)$/.test(one.steps[0].cmd) && !/return|delete|cmd\+[wn]/.test(String(one.steps[0].args?.combo)) ? { ...one, steps: Array.from({ length: n }, () => one.steps[0]) } : null;
  }
  return said ? cowork(said) ?? showMe(said) ?? sequence(said, {}) : null;
}

// One order, English words or French ones.
function single(raw: string): Plan | null {
  const french = frenchToEnglish(raw);
  if (french) {
    // An everyday word after "ouvre" is an app only if it is one: "ouvre la porte" isn't.
    const p = single(french), s = p?.steps[0];
    return s?.cmd === "open_app" && /^open /.test(french) && !knownApp(String(s.args?.name)) ? null : p;
  }
  const t = normalize(raw);
  if (!t) return null;

  // "in chrome (open a new tab and) go to wikipedia.org" → open the URL in that browser
  const inBrowser = t.match(new RegExp(`^(?:in|on|using) ${BROWSER},? (?:open a new tab and |open a tab and |new tab and )?(?:go to|open|visit) (.+)$`));
  if (inBrowser) {
    const url = urlFor(inBrowser[2], raw);
    if (url) return { label: `Open ${url} in ${inBrowser[1]}`, steps: [{ cmd: "open_url", args: { url, app: inBrowser[1] } }] };
  }

  const key = KEYS[t] ?? KEYS[t.replace(/^(open )?(a )?/, "")];
  if (key) return { label: t, steps: [{ cmd: "key", args: { combo: key } }] };

  const spoken = everyday(t);
  if (spoken) return spoken;

  // "command f for terra on the page" / "find kipling on this page": box every match on screen, no model call
  const onPage = t.match(/^(?:command f|cmd f|control f|find|highlight|look for|search for)(?: for)? (.+?)(?: on| in)(?: the| this) page$/);
  if (onPage) return { label: `Find “${onPage[1]}” on the page`, steps: [{ cmd: "find_text", args: { query: onPage[1], highlight: true } }] };

  // "open the kipling link" / "click the sign in button": press it by its text, no model call
  const press = t.match(/^(?:open|click|click on|press|tap|hit|follow)(?: the| that)? (.+?) (link|button)(?: on (?:this|the) page)?$/);
  if (press && SECOND_ACTION.test(press[1])) return null;
  if (press && /^(?:the|a|that|this)$/.test(press[1])) return null; // "press the button": which one?
  if (press) return { label: `Press “${press[1]}” ${press[2]}`, steps: [{ cmd: "press_text", args: { query: press[1] } }] };

  // "close all the tabs": the front browser window, all its tabs. Closing asks for your yes (the native check).
  if (CLOSE_ALL_TABS.test(t.replace(CLOSE_ALL_TAIL, "").replace(/^(?:(?:now|no|naa|ok|okay|so|and|then|yes)[, ]+)+/, "")) || /^(?:the )?tabs (?:that are |which are )?open,? close (?:them|it) all$/.test(t))
    return { label: "Close all tabs in this window", steps: [{ cmd: "key", args: { combo: "cmd+shift+w" } }] };
  // "go to the twitch tab": switch to an open tab instead of opening anything
  let m = t.match(/^(?:go back to|back to|return to|go to|switch to|switch back to|open|show)(?: the| my)? (.+?) tab$/);
  // "open a fresh tab" / "open up a blank tab" ask for a new tab, not one whose title has "fresh" in it: a model's call.
  if (m && /^(?:up |a |an |another\b|one more\b|new\b)/.test(m[1]) && m[1] !== "new") return null;
  // A tab title is a few words: a long, misheard sentence that happens to end in "tab" is a model's call.
  if (m && m[1].split(" ").length > 5) return null;
  if (m && m[1] !== "new" && m[1] !== "next" && m[1] !== "previous" && m[1] !== "last") {
    return { label: `Switch to ${m[1]} tab`, steps: [{ cmd: "switch_tab", args: { query: m[1] } }] };
  }

  m = t.match(/^search (youtube|google) for (.+)$/);
  if (m) return single(`search ${m[2]} on ${m[1]}`);
  m = t.match(/^(?:search|google|look up)(?: the web| online| the internet| google| on google)?(?: for)? (.+?)(?: on (youtube|google))?$/);
  if (m && (SECOND_ACTION.test(m[1]) || NEXT_ORDER.test(raw) || RETRACT.test(m[1]) || notWeb(m[1]) || /^(?:my|his|her|our|again|from|party|is|was|m'|ne|n'|a|est)(?:\s|(?<=')|$)|\s(?:in my \S+|on amazon)$/.test(m[1]))) return null;
  if (m && /^google (?:chrome|drive|maps|docs|sheets|calendar|agenda|photos|meet)$/.test(t)) return single(`open ${t}`);
  if (m && /^google (?:chrome|drive|maps|docs) /.test(t)) return null; // "Google Chrome ne marche pas"
  if (m) {
    const q = encodeURIComponent(m[1]);
    const url = m[2] === "youtube" ? `https://www.youtube.com/results?search_query=${q}` : `https://www.google.com/search?q=${q}`;
    return { label: `Search ${m[2] ?? "Google"}: ${m[1]}`, steps: [{ cmd: "open_url", args: { url } }] };
  }
  // "open the hero app, spelt K I R O": the spelled letters are the app (matched to an installed app in fastrun.ts).
  m = t.match(/^(?:open|launch|start)\b.*\b(?:spelt|spelled|spelling|spell)\s+(?:it\s+|as\s+)?((?:[a-z]\b\s*){2,}|[a-z0-9]{2,})$/);
  if (m) { const name = m[1].replace(/\s+/g, ""); return { label: `Open ${name}`, steps: [{ cmd: "open_app", args: { name } }] }; }
  m = t.match(/^(?:open|launch|start|switch to|go to|show)(?: up)? (.+)$/);
  if (m) {
    const target = m[1];
    const url = urlFor(target, raw);
    const site = target.replace(/^(the )/, "").trim();
    // A known site may already be open in a tab: switch to it rather than opening it again.
    // "ouvre Claude" with the Claude app installed means the app, not claude.ai.
    if (url && !(SITES[site] && installedApps().some((a) => a.toLowerCase() === site))) return { label: `Open ${url}`, steps: [{ cmd: "open_url", args: { url } }], preferTab: SITES[site] ? site : undefined };
    // "the calculator app" is Calculator. A possessive ("my notes") or anything longer is a model's call.
    const app = target.replace(/^the /, "").replace(/ (app|application)$/, "");
    if (/^(?:the|my) /.test(target) && !/ (?:app|application)$/.test(target) && !knownApp(app, true)) return null; // "open the window"
    if (app.split(" ").length <= 3 && !NOT_NOW.test(app) && !/(?<!\p{L})(and|then|with|in|to|on|the|the latest|my|a|an|et|puis|ensuite|dans|la|le|les|un|une)(?!\p{L})/u.test(app)) {
      return { label: `Open ${app}`, steps: [{ cmd: "open_app", args: { name: app } }] };
    }
    return null;
  }

  m = raw.trim().match(/^(?:type|write)\s+(.+)$/i);
  // "type hello into slack and send it": the tail is another instruction, not text to type. A model's call.
  if (m && (NEXT_ORDER.test(m[1]) || /^(?:an?|the) .*\b(?:poem|email|message|letter|note|list|sentence|story|text|reply|summary)\b/i.test(m[1]))) return null;
  if (m && (DOUBTS.test(m[1]) || !verbatim(m[1], false))) return null; // "write a haiku", "type hello later"
  if (m && (/^(?:it|that|this|me|back|down|less|more|faster|slower|again|to \p{Lu}\p{L}+|\p{Lu}\p{L}+ an?)(?:\s|$)/u.test(m[1]) || /(?:don't|do not|not|without) (?:send|yet)|(?:^|\s)no,? wait(?:\s|$)|\sin (?:all caps|capitals)$/i.test(m[1]) || knownApp(m[1].match(/ (?:in|into|dans|on) (\S+)$/i)?.[1] ?? "-") && !TYPE_INTO.test(m[1]))) return null;
  if (m && /\b(and|then|,)\s*(then\s+)?(send|press|hit|save|submit|enter|click|post|close|delete|search|open)\b/i.test(m[1])) return null;
  if (m) {
    // "type ls into the terminal": the last words name where, not what. Only for app names, so "type I'm going into
    // the city" is still typed whole. The shared policy then refuses a terminal before anything is typed.
    const into = m[1].match(TYPE_INTO);
    if (into) {
      const app = TYPE_TARGETS[into[2].toLowerCase().replace(/\s+/g, " ")];
      return { label: `Type “${into[1]}” in ${app}`, steps: [{ cmd: "type", args: { text: into[1], app } }] };
    }
    return { label: `Type “${m[1]}”`, steps: [{ cmd: "type", args: { text: m[1] } }] };
  }

  m = t.match(/^(?:press|hit)(?: the)? (.+?)(?: key)?$/);
  if (m) {
    const combo = comboFromWords(m[1]);
    if (combo) return { label: `Press ${combo}`, steps: [{ cmd: "key", args: { combo } }] };
  }

  m = t.match(/^(?:quit|close) (?!(?:tab|window|the|all|this|that|it|my|every|these|those)\b)(.+)$/);
  if (m && m[1].split(" ").length <= 3) {
    const name = m[1].replace(/"/g, "");
    if (NOT_NOW.test(name) || (name.includes(" ") && !knownApp(name))) return null; // "close Safari later", "quit playing games"
    return { label: `Quit ${name}`, steps: [{ cmd: "quit_app", args: { name } }] };
  }
  return null;
}

// Common ways people say everyday commands. Each pattern is anchored to the whole sentence, so a longer command
// with more in it ("close this tab and open notes") falls through to a model instead of doing half of it.
const ORDINAL: Record<string, number> = { first: 1, "1st": 1, one: 1, second: 2, "2nd": 2, two: 2, third: 3, "3rd": 3, three: 3, fourth: 4, "4th": 4, four: 4,
  fifth: 5, "5th": 5, five: 5, sixth: 6, "6th": 6, six: 6, seventh: 7, "7th": 7, seven: 7, eighth: 8, "8th": 8, eight: 8, last: 9 };
const VOLUME_STEP = { little: 6, bit: 6, lot: 20, default: 10 };
function everyday(t: string): Plan | null {
  let m: RegExpMatchArray | null;
  // Volume: "turn the sound down a little", "volume up", "louder", "mute", "set the volume to 30"
  if ((m = t.match(/^(?:turn |make |put )?(?:the |my )?(?:volume|sound|audio)(?: level)? (up|down|louder|quieter|softer|higher|lower)(?: (?:a )?(little|bit|lot)(?: bit)?(?: more)?)?$/))
    || (m = t.match(/^(?:turn|make) (?:it|the sound|the volume|the audio) (up|down|louder|quieter|softer)(?: (?:a )?(little|bit|lot))?$/))
    || (m = t.match(/^(louder|quieter|softer)(?: (?:a )?(little|bit|lot))?$/))) {
    const up = /up|louder|higher/.test(m[1]);
    const step = VOLUME_STEP[(m[2] as keyof typeof VOLUME_STEP) ?? "default"] ?? VOLUME_STEP.default;
    return { label: `Volume ${up ? "up" : "down"}`, steps: [{ cmd: "volume", args: { change: up ? step : -step } }] };
  }
  if ((m = t.match(/^set (?:the )?(?:volume|sound) to (\d{1,3})(?: percent| %|%)?$/)) && Number(m[1]) <= 100) return { label: `Volume ${m[1]}%`, steps: [{ cmd: "volume", args: { set: Number(m[1]) } }] };
  if (/^(?:mute|silence)(?: the)?(?: sound| volume| audio| mac| computer)?$/.test(t)) return { label: "Mute", steps: [{ cmd: "volume", args: { mute: true } }] };
  if (/^unmute(?: the)?(?: sound| volume| audio| mac| computer)?$/.test(t)) return { label: "Unmute", steps: [{ cmd: "volume", args: { mute: false } }] };
  // Tabs by position: "go to my second tab", "switch to the last tab" (cmd+1…8, cmd+9 is the last tab in Chrome and Safari)
  if ((m = t.match(/^(?:go to|switch to|open|show|jump to)(?: the| my)? (first|1st|one|second|2nd|two|third|3rd|three|fourth|4th|four|fifth|5th|five|sixth|6th|six|seventh|7th|seven|eighth|8th|eight|last) tab$/))) {
    return { label: `Go to the ${m[1]} tab`, steps: [{ cmd: "key", args: { combo: `cmd+${ORDINAL[m[1]]}` } }] };
  }
  if (/^(?:close|get rid of|kill|shut)(?: this| the| my)?(?: current)? tab$/.test(t)) return { label: "Close tab", steps: [{ cmd: "key", args: { combo: "cmd+w" } }] };
  if (/^(?:reopen|bring back|restore|undo close)(?: the)?(?: last| closed| last closed)? tab$/.test(t)) return { label: "Reopen tab", steps: [{ cmd: "key", args: { combo: "cmd+shift+t" } }] };
  if (/^(?:go )?back (?:a|one) page$|^(?:go to )?(?:the )?previous page$/.test(t)) return { label: "Back", steps: [{ cmd: "key", args: { combo: "cmd+[" } }] };
  if (/^(?:go )?forward (?:a|one) page$|^(?:go to )?(?:the )?next page$/.test(t)) return { label: "Forward", steps: [{ cmd: "key", args: { combo: "cmd+]" } }] };
  // Zoom: "make the text bigger", "make it smaller", "reset the zoom"
  if ((m = t.match(/^(?:make |put )?(?:the )?(?:text|page|font|it|everything) (bigger|larger|smaller)$|^(?:make )?(bigger|larger|smaller)$/))) {
    const big = /bigger|larger/.test(m[1] ?? m[2]);
    return { label: big ? "Zoom in" : "Zoom out", steps: [{ cmd: "key", args: { combo: big ? "cmd+=" : "cmd+-" } }] };
  }
  if (/^(?:reset|clear)(?: the)? zoom$|^actual size$/.test(t)) return { label: "Reset zoom", steps: [{ cmd: "key", args: { combo: "cmd+0" } }] };
  if (/^scroll (?:to the |all the way )?(?:top|up to the top)$/.test(t)) return { label: "Scroll to top", steps: [{ cmd: "key", args: { combo: "cmd+up" } }] };
  if (/^scroll (?:to the |all the way )?(?:bottom|down to the bottom|end)$/.test(t)) return { label: "Scroll to bottom", steps: [{ cmd: "key", args: { combo: "cmd+down" } }] };
  // The file selected in Finder goes to the Trash. SkySurfing asks first (the native check), so nothing here decides that.
  if (/^trash the selected files?$/.test(t)) return { label: "Move the selected file to the Trash", steps: [{ cmd: "open_app", args: { name: "Finder" } }, { cmd: "key", args: { combo: "cmd+delete", app: "Finder" } }] };
  if (/^take a (?:screenshot|screen shot)(?: of the (?:whole )?screen)?$/.test(t)) return { label: "Screenshot to the desktop", steps: [{ cmd: "key", args: { combo: "cmd+shift+3" } }] };
  // Apps: "fire up calculator", "bring up notes", "pull up safari", "bring safari to the front"
  if ((m = t.match(/^(?:fire up|bring up|pull up|start up|boot up|load up) (?:the )?(.+?)(?: app| application)?$/)) || (m = t.match(/^get (?:the )?(.+?)(?: app| application)? (?:going|open|up|started|running)$/))
    || (m = t.match(/^bring (?:the )?(.+?)(?: app| application)? (?:to the front|forward|up front)$/))) {
    const app = m[1].trim();
    if (app.split(" ").length <= 3 && !/\b(and|then|with|in|to|on|the|my|a|an|me|it|this|that|some|menu|window|tab)\b/.test(app)) return { label: `Open ${app}`, steps: [{ cmd: "open_app", args: { name: app } }] };
  }
  return null;
}

// Spoken app names to real ones.
const TYPE_TARGETS: Record<string, string> = {
  terminal: "Terminal", iterm: "iTerm2", iterm2: "iTerm2", warp: "Warp", ghostty: "Ghostty", alacritty: "Alacritty", kitty: "kitty", wezterm: "WezTerm",
  notes: "Notes", textedit: "TextEdit", "text edit": "TextEdit", pages: "Pages", mail: "Mail", messages: "Messages", slack: "Slack",
  safari: "Safari", chrome: "Google Chrome", "google chrome": "Google Chrome", word: "Microsoft Word", "microsoft word": "Microsoft Word",
};
const TYPE_INTO = new RegExp(`^(.+?)\\s+(?:in|into|inside)\\s+(?:the |my )?(${Object.keys(TYPE_TARGETS).join("|")})(?: app| window)?[.!]?$`, "i");

// "close all the tabs", with the words people put around it: "now", "that are open in chrome", "right now".
const CLOSE_ALL_TABS = /^(?:(?:can|could|would) you |please |just )*(?:close|shut)(?: down)? (?:all|every)(?: of)?(?: the| my)?(?: (?:current|open|opened))? tabs?$/;
const CLOSE_ALL_TAIL = /(?: (?:that are|which are|that's|thats)?(?: currently)? (?:open|opened))?(?: (?:in|on) (?:this|the|my)? ?(?:window|browser|chrome|google chrome|safari))?(?: (?:right now|right|now|please|for me))*$/;

export function appName(spoken: string): string {
  const s = normalize(spoken).replace(/^(the|my)\s+/, "");
  if (/^(google )?chrome$/.test(s)) return "Google Chrome";
  if (/^opera( gx)?$/.test(s)) return "Opera GX";
  return spoken.trim().replace(/[.,]$/, "");
}

// The profile a spoken answer means, forgiving mishearing ("eaglify" -> ecultify): letter-pair overlap with each name.
export function closestProfile(answer: string, profiles: { dir: string; name: string; email: string }[]) {
  const pairs = (w: string) => new Set([...w.toLowerCase().replace(/[^a-z0-9]/g, "")].map((c, i, a) => c + (a[i + 1] ?? "")).slice(0, -1));
  const words = normalize(answer).split(" ").filter((w) => w.length > 2 && !/^(select|open|the|one|profile|please|and|use|it)$/.test(w));
  let best: { p: (typeof profiles)[number]; score: number } | undefined;
  for (const p of profiles) for (const w of words) {
    const a = pairs(w), b = pairs(p.name);
    const score = (2 * [...a].filter((x) => b.has(x)).length) / Math.max(1, a.size + b.size);
    if (!best || score > best.score) best = { p, score };
  }
  return best && best.score >= 0.3 ? best.p : undefined;
}


// ---------- several orders in a row, and the Claude app ----------
// What the sentence has set so far: the app it is in, the page it opened.
type Ctx = { app?: string; page?: string };
const isClaude = (app?: string) => /^claude(?: \p{L}+)?$/iu.test(app ?? "");
// Could the name go on? "Claude" (Admin), "Google" (Maps): not opened before the next word is known.
export function namesMore(s: Step): boolean {
  const longer = (n: string, all: string[]) => all.some((x) => x.toLowerCase().startsWith(`${n.toLowerCase()} `));
  if (s.cmd === "open_app") return longer(String(s.args?.name), [...copies(), ...installedApps(), ...Object.keys(SITES)]);
  return s.cmd === "open_url" && Object.keys(SITES).some((k) => SITES[k] === s.args?.url && longer(k, Object.keys(SITES)));
}
// Several copies of Claude run side by side, each its own account: the names installed here, and the usual three.
const copies = () => [...new Set(["Claude Admin", "Claude Privé", "Claude Perso", ...installedApps().filter((n) => /^claude \p{L}+$/iu.test(n))])];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const claudeRe = () => `(?:(?:le |mon |the |my |l'app(?:li|lication)? )?(claude(?: (?:${copies().map((n) => n.slice(7).replace(/é/g, "[ée]")).join("|")}))?)(?! code)(?: app)?)`;
const copy = (heard?: string) => heard && (copies().find((n) => plain(n) === plain(heard)) ?? "Claude");
const HERE = "(?:l[ae] |cette |the )(?:même |same )?(?:conversation|session|discussion|champ(?: de messages?| de texte)?|message field)(?: ouverte| en cours| actuelle| où on est)?";
const BROWSER_APP = /chrome|safari|opera|brave|edge|arc|firefox/i;
const GLOBAL_KEYS = /^(?:cmd\+space|ctrl\+up|cmd\+shift\+3)$/;

function sequence(said: string, ctx: Ctx, depth = 0): Plan | null {
  if (depth > 8) return null;
  if (WRITE.test(said)) return dictation(said, ctx) ?? (ctx.app || NEXT_ORDER.test(said) || /claude/i.test(said) || !/^(?:type|write)\s/i.test(said) ? null : single(said));
  // "dans Claude Admin, …": everything after happens there.
  const inside = place(said);
  if (inside && !ctx.app) {
    const url = single(said); // "in chrome open a new tab and go to …"
    if (url?.steps[0].cmd === "open_url") return url;
    const rest = sequence(inside.rest, { app: inside.app ?? "Claude" }, depth + 1);
    if (!rest) return null;
    return inside.app ? { label: rest.label, steps: [open(inside.app), ...rest.steps.filter((s, i) => i || s.cmd !== "open_app" || s.args?.name !== inside.app)] } : { ...rest, only: "claude" };
  }
  const whole = order(said, ctx);
  if (whole) return whole;
  const again = corrected(said, ctx, depth);
  if (again) return again;
  const cut = said.match(NEXT_ORDER);
  if (!cut?.index) return null;
  const head = order(said.slice(0, cut.index), ctx);
  if (!head || !linkable(head)) return null;
  const last = head.steps.at(-1)!;
  const url = last.cmd === "open_url" ? String(last.args?.url) : undefined;
  const app = last.cmd === "tile" ? undefined : String(last.args?.name ?? last.args?.app ?? ctx.app ?? "") || undefined;
  const rest = said.slice(cut.index + cut[0].length);
  const tail = sequence(rest, { app: last.cmd === "quit_app" ? undefined : app, page: url ?? ctx.page }, depth + 1);
  if (!tail || !linkable(tail)) return null;
  const first = tail.steps[0], opens = first.cmd === "open_url";
  const steps = [...head.steps];
  // A page opens in its own new tab, and a search on a site is its own page: the step before would leave a spare one.
  if (opens && (last.args?.combo === "cmd+t" || (url && host(url) === host(String(first.args?.url)) && /search/.test(String(first.args?.url))))) steps.pop();
  // A new session clears the screen before its message field is ready.
  // ponytail: the fixed delay the model is told to use; wait for the empty field once it's measured on screen.
  if (last.args?.combo === "cmd+n" && isClaude(app) && first.cmd === "type") steps.push({ cmd: "wait", args: { ms: 1500 } });
  return { label: `${head.label} · ${tail.label}`, steps: [...steps, ...tail.steps], only: head.only ?? tail.only };
}
const host = (u: string) => { try { return new URL(u.includes("://") ? u : `https://${u}`).host.replace(/^www\./, ""); } catch { return u; } };
const open = (name: string): Step => ({ cmd: "open_app", args: { name } });

// "dans Claude, …", "in Notes …": the app named first, and what follows.
function place(said: string): { app?: string; rest: string } | null {
  let m = said.match(new RegExp(`^(?:dans|sur|in|on) (?:${HERE}(?: (?:de|d'|in|of) ?${claudeRe()})?)[, :]+(.+)$`, "iu"));
  if (m) return { app: copy(m[1]), rest: m[2] };
  m = said.match(new RegExp(`^(?:dans|sur|in|on) ${claudeRe()}(?!\\p{L})[, :]+(.+)$`, "iu"));
  if (m) return { app: copy(m[1]), rest: m[2] };
  const words = said.match(/^(?:dans|sur|in|on) (.+)$/i)?.[1].split(" ") ?? [];
  for (let n = Math.min(3, words.length - 1); n > 0; n--) {
    const name = words.slice(0, n).join(" ").replace(/,$/, "").toLowerCase();
    if (!/,/.test(name) && knownApp(name)) return { app: name, rest: words.slice(n).join(" ") };
  }
  return null;
}

// Steps that may be part of a longer order. Deleting, closing every tab, pressing something by its text (the page may
// still be loading) and pasting stay orders of their own.
const linkable = (p: Plan) => p.steps.every((s) => s.cmd === "open_app" || s.cmd === "quit_app" ? isClaude(String(s.args?.name)) || knownApp(String(s.args?.name))
  : s.cmd === "key" ? !/delete|cmd\+shift\+w|cmd\+v$/.test(String(s.args?.combo)) : ["open_url", "volume", "appearance", "tile", "type", "text", "wait", "applescript"].includes(s.cmd) || (s.cmd === "mac" && !ALONE.has(String(s.args?.action))));
// Orders that end the session or can't be undone are said on their own.
const ALONE = new Set(["empty_trash", "restart", "shut_down", "log_out", "sleep", "lock", "sleep_screen"]);

function order(raw: string, ctx: Ctx): Plan | null {
  const said = polite(raw).replace(/\s*[.!?]+$/, ""), t = said.toLowerCase();
  const p = claude(said, ctx) ?? windows(t, ctx) ?? (/^\S+(?: sur| dans| à| to)? (?:mon )?claude [^,]/.test(t) ? null // "ouvre Claude Code": no copy we know
    : music(t) ?? appearance(t, ctx) ?? (ctx.page ? null : macOrder(said)) ?? page(said, ctx));
  if (!p) return null;
  // On a page that is still loading, scrolling or keys would be lost.
  if (ctx.page && p.steps.some((s) => s.cmd === "key" || s.cmd === "type")) return null;
  const app = ctx.app;
  if (app) for (const s of p.steps) {
    if (s.cmd === "key" && !s.args?.app && !GLOBAL_KEYS.test(String(s.args?.combo))) s.args = { ...s.args, app };
    if (s.cmd === "open_url" && !s.args?.app && BROWSER_APP.test(app)) s.args = { ...s.args, app };
  }
  return p;
}

function page(said: string, ctx: Ctx): Plan | null {
  const looking = /^(?:cherche|recherche|search|google|look up|fais une recherche)(?!\p{L})/iu.test(said);
  if (looking) {
    // "va sur Amazon et cherche…", "ouvre Notes et cherche…": the search is that site's or that app's, not Google's.
    const site = ctx.page && host(ctx.page);
    if (site === "youtube.com" && !/ (?:sur|on) google$/i.test(said)) return single(/ (?:sur|on) youtube$/i.test(said) ? said : `${said} ${/^(?:search|google|look)/i.test(said) ? "on" : "sur"} YouTube`);
    if ((site && site !== "google.com") || (!site && ctx.app && !BROWSER_APP.test(ctx.app))) return null;
  }
  return single(said);
}

// "ouvre Safari… non, Notes": only the last one counts, when both halves are something to open.
const OPENING = /^(?:ouvres?|ouvrir|lance|va (?:sur|dans)|open|launch|go to|switch to)\s/i;
function corrected(said: string, ctx: Ctx, depth: number): Plan | null {
  const m = OPENING.test(said) && said.match(/^(.+?)[\s,.…]+(?:(?:euh|enfin|ah|mais)[, ]+)*(?:non|pardon|plutôt|en fait|no wait|wait no|(?:no|nom)(?=,)|sorry|actually|i mean|je v(?:eux|oulais) dire)(?=[\s,.])[\s,.]+(?:(?:non|pardon|plutôt|en fait|attends|wait|i mean|rather|je v(?:eux|oulais) dire)[, ]+)*(.+)$/iu);
  if (!m || !order(m[1], ctx) || NEXT_ORDER.test(m[2])) return null;
  const p = OPENING.test(m[2]) ? sequence(m[2], ctx, depth + 1) : order(`ouvre ${m[2]}`, ctx);
  return p && linkable(p) && p.steps.every((s) => s.cmd === "open_app" || s.cmd === "open_url") ? p : null;
}

function windows(t: string, ctx: Ctx): Plan | null {
  if (/^(?:passe|mets|met)(?: la fenêtre| l'app(?:li|lication)?)? en (?:mode )?plein écran$|^(?:go |enter )?full ?screen$/.test(t)) return { label: "Full screen", steps: [{ cmd: "key", args: { combo: "ctrl+cmd+f" } }] };
  const side = "(à gauche|à droite|on the left|on the right)";
  let m = t.match(new RegExp(`^(?:mets|met|place|put) (.+?) ${side},? (?:et|and) (?:(?:mets|met|place|put) )?(.+?) ${side}$`));
  if (m) {
    const a = spokenApp(m[1]), b = spokenApp(m[3]), left = /gauche|left/.test(m[2]);
    if (!a || !b || left === /gauche|left/.test(m[4])) return null;
    const apps = left ? [a, b] : [b, a];
    return { label: `${apps.join(" and ")} side by side`, steps: [...apps.map(open), { cmd: "tile", args: { apps } }] };
  }
  m = t.match(/^(?:ouvres?|ouvrir|open|launch) (.+?),? (?:et|and) (.+)$/);
  if (m) { const a = spokenApp(m[1]), b = spokenApp(m[2]); return a && b ? { label: `Open ${a} and ${b}`, steps: [open(a), open(b)] } : null; }
  // A new note or document, only in an app that makes one with cmd+n.
  if (ctx.app && /^(?:notes|textedit|pages|numbers|keynote|word|microsoft word)$/i.test(ctx.app) && /^(?:(?:crée|créer|ouvre|fais|create|make|open|start) )?(?:une |un |a )?(?:nouvelle|nouveau|new) (?:note|document|doc|fichier|file)$/.test(t))
    return { label: "New document", steps: [{ cmd: "key", args: { combo: "cmd+n" } }] };
  return null;
}
function spokenApp(name: string): string | null {
  const c = name.match(new RegExp(`^${claudeRe()}$`, "iu"));
  if (c) return copy(c[1])!;
  const p = single(`ouvre ${name}`)?.steps[0];
  return p?.cmd === "open_app" && knownApp(String(p.args?.name)) ? String(p.args?.name) : null;
}

// The player that is really playing (or paused) is told so by name. Nothing playing is an error, so a model looks:
// the sound may come from a web page.
export function playerScript(action: "pause" | "play" | "next track"): string {
  const players = ["Music", ...(installedApps().includes("Spotify") ? ["Spotify"] : [])];
  return players.map((p) => `if application "${p}" is running then\ntell application "${p}"\nif player state is ${action === "play" ? "paused" : "playing"} then\n${action}\nreturn "ok"\nend if\nend tell\nend if`).join("\n") + `\nerror "no music player to ${action}"`;
}
function music(t: string): Plan | null {
  const a = /^(?:(?:mets|met) (?:la |ma )?(?:musique|chanson) en pause|(?:mets|met) (?:en )?pause|(?:mets en )?pause (?:la |the |my )?(?:musique|music)|(?:arrête|stoppe) la musique|stop the music)$/.test(t) ? "pause"
    : /^(?:(?:remets|reprends|relance) la musique|resume (?:the |my )?music)$/.test(t) ? "play"
    : /^(?:(?:passe à la |mets la )?(?:chanson|musique|piste) suivante|(?:play the )?next (?:song|track)|skip this song)$/.test(t) ? "next track" : null;
  return a && { label: `Music: ${a}`, steps: [{ cmd: "applescript", args: { source: playerScript(a) } }] };
}

// Dark mode for the whole Mac. After another app's name it may be that app's own setting: a model looks.
// skyd does it with a fixed command: scripts may not touch System Events (policy.ts).
const SETTINGS_APP = /^(?:system )?settings$/i;
function appearance(t: string, ctx: Ctx): Plan | null {
  if (ctx.page || (ctx.app && !SETTINGS_APP.test(ctx.app))) return null;
  if (/^(?:change|inverse|bascule)(?: de)? (?:le )?(?:thème|mode)(?: d'affichage)?(?: (?:du|de mon|sur le|sur mon) mac| de l'ordinateur)?$/.test(t)) return { label: "Autre thème", steps: [{ cmd: "appearance", args: { toggle: true } }] };
  const m = t.match(/^(?:(mets|met|passe|active|bascule|switch|turn on|enable|set|use)|(désactive|enlève|coupe|quitte|turn off|disable))?(?: (?:le mac|mon mac|l'ordinateur|the mac|my mac))?(?: (?:le|en|au|sur le|to|the))? ?(?:((?:mode|mot|thème) (?:sombre|noir|nuit)|dark mode)|(?:mode|mot|thème) (?:clair|jour|blanc)|light mode)$/);
  if (!m || (m[2] && !m[3])) return null;
  const dark = !!m[3] && !m[2];
  return { label: dark ? "Dark mode" : "Light mode", steps: [{ cmd: "appearance", args: { dark } }] };
}

// The Claude app: a new session, sending what is written, reading the answer.
const SEND_IT = /^(?:(?:vas-y|vas y|allez|ok|go)[, ]+)?(?:envoies?(?:-(?:le|la))?|envoyer|envoie (?:ça|le message)|send(?: it| the message)?)$|^(?:vas-y|vas y)[, ]+lance$/i;
const HIS_ANSWER = "(?:lis|lire|lis-moi|lis moi|read|read me) (?:sa |la |his |its |the )(?:dernière |last )?(?:réponse|answer|reply)";
function claude(said: string, ctx: Ctx): Plan | null {
  const c = claudeRe(), mine = !ctx.app || isClaude(ctx.app);
  const at = (named: string | undefined, label: string, steps: (app: string) => Step[], bring = true): Plan | null => {
    if (!named && !mine) return null;
    const app = named ?? ctx.app ?? "Claude";
    return { label, steps: [...(bring && named && named !== ctx.app ? [open(app)] : []), ...steps(app)], ...(named || ctx.app ? {} : { only: "claude" as const }) };
  };
  let m = said.match(new RegExp(`^(?:ouvres?|ouvrir|lance|lancer|démarre|open|launch|switch to|go to|vas? (?:sur|dans|à)|aller (?:sur|dans)|(?:retourne|reviens|repasse|bascule|passe) (?:sur|dans|à)) ${c}$`, "iu"));
  if (m) return { label: `Open ${copy(m[1])}`, steps: [open(copy(m[1])!)] };
  m = said.match(new RegExp(`^(?:quittes?|quitter|fermes?|fermer|quit|close) ${c}$`, "iu"));
  if (m && copy(m[1]) !== "Claude") return { label: `Quit ${copy(m[1])}`, steps: [{ cmd: "quit_app", args: { name: copy(m[1])! } }] };
  const verb = "(?:ouvres?|ouvrir|crées?|créer|lances?|démarre|commence|fais|open|start|create)(?:[- ]moi)?";
  m = said.match(new RegExp(`^(?:${verb} (?:une|a|la) (?:autre |nouvelle |new )?|(?:${verb} )?(?:une |a )?(?:nouvelle |new ))(?:session|conversation|discussion|chat)(?: (?:dans|sur|de|d'|avec|pour|in|on|with) ?${c})?$`, "iu"));
  if (m && !/ la (?:session|conversation|discussion|chat)/i.test(said)) return at(copy(m[1]), "New Claude session", (app) => [{ cmd: "key", args: { combo: "cmd+n", app } }]);
  m = said.match(new RegExp(`^${HIS_ANSWER}(?: (?:de|d'|from|in|dans) ?${c})?$`, "iu"));
  if (m) return at(copy(m[1]), "Read Claude's answer", (app) => [{ cmd: "text", args: { app, answer: true } }], false);
  if (SEND_IT.test(said)) return at(undefined, "Send", (app) => [{ cmd: "key", args: { combo: "return", app } }]);
  return null;
}

// Claude Cowork: long work is left to it. "demande à Cowork de …" opens a new task, writes the words, sends them, and
// SkySurfing is free again; "watch" (fastrun.ts, main.ts) says when it's over.
const COWORK = "(?:claude )?co[- ]?work";
const WHEN_DONE = "(?:dis[- ]moi|préviens[- ]moi|avertis[- ]moi|tell me|let me know) (?:quand|dès que|when)";
function cowork(raw: string): Plan | null {
  const c = claudeRe(), said = raw.replace(/\s*[.!?]+$/, "");
  const task = (app: string): Step[] => [open(app), { cmd: "cowork", args: { app } }];
  const where = `(?:,? (?:dans|sur|avec|in|on) ${c})?`;
  let m = said.match(new RegExp(`^(?:(?:ouvres?|ouvrir|lance|démarre|va (?:sur|dans)|open|launch|go to)|(?:(?:ouvre|crée|lance|démarre|commence|open|start|create) )?(?:une |a )?(?:nouvelle |new )(?:tâche|task)(?: (?:dans|sur|avec|in|on))?) ${COWORK}${where}$`, "iu"));
  if (m) return { label: "Ouvrir Cowork", steps: task(copy(m[1]) ?? "Claude") };
  m = said.match(new RegExp(`^(?:arrête|arrêter|stoppe|interromps|stop|interrupt) (${COWORK}|${c})$`, "iu"));
  if (m) return { label: `Arrêter ${/work/i.test(m[1]) ? "Cowork" : copy(m[2])}`, steps: [{ cmd: "stop_answer", args: { app: copy(m[2]) ?? "Claude" } }] };
  m = said.match(new RegExp(`^${WHEN_DONE} (?:c'est|(${COWORK})(?: a| has| is)?|${c}(?: a| has| is)?|it's|it is) (?:fini|terminé|prêt|done|finished|ready)$`, "iu"));
  if (m) return { label: m[1] ? "Je surveille Cowork" : "Je surveille Claude", steps: [{ cmd: "watch", args: { app: copy(m[2]) ?? "Claude", who: m[1] ? "Cowork" : "Claude" } }], ...(m[1] || m[2] ? {} : { only: "claude" as const }) };
  // "demande à Cowork ce que…" and "dis à Cowork que…" are sentences to rephrase: a model's work.
  m = said.match(new RegExp(`^(?:(?:demandes?|demander|dis|dire|ask|tell)(?: (?:à|a))? ${COWORK}${where}(?:\\s*[:,]\\s*| de | d'| to )|(?:confies?|confier|délègues?|déléguer|donnes?|envoies?|give|hand)(?: (?:à|a))? ${COWORK}${where}(?:\\s*[:,]\\s*| de | d'| to | ))(.+)$`, "iu"));
  if (!m) return null;
  const text = m[3].replace(new RegExp(`[\\s,.]+(?:et |puis |and |then )*${WHEN_DONE} .{2,20}$`, "iu"), "").trim();
  if (text.split(/\s+/).length < 2) return null; // "demande à Cowork de le faire": of what?
  if (/^(?:le|la|les|l'|en|y) ?(?:faire|continuer|finir)$/i.test(text)) return null;
  // It is sent as soon as it's written: a change of mind, or "mais ne l'envoie pas" (the task? the mail it's about?), is a model's call.
  if (RETRACT.test(text) || KEEP.test(text) || /(?<!\p{L})(?:envo\p{L}+ (?:surtout )?pas|sans (?:l'|les |rien )?envoyer|n'envo\p{L}+|(?:don't|do not|without) send(?:ing)?)(?!\p{L})/iu.test(text)) return null;
  const app = copy(m[1] ?? m[2]) ?? "Claude";
  return { label: "Tâche pour Cowork", steps: [...task(app), { cmd: "type", args: { text: text[0].toUpperCase() + text.slice(1), app } }, { cmd: "key", args: { combo: "return", app } }, { cmd: "watch", args: { app, who: "Cowork" } }] };
}

// "montre-moi le bouton Envoyer", "où est le lien Aide": the ghost cursor and a box go there, nothing is pressed.
// Only when the words name something on a screen: "où est la gare" is a question.
const ON_SCREEN = "(?:bouton|lien|champ|onglet|icône|menu|case|réglage|button|link|field|tab|icon|setting)";
function showMe(raw: string): Plan | null {
  const said = raw.replace(/\s*[.!?]+$/, "");
  const m = said.match(new RegExp(`^(?:montres?[- ]moi|où (?:est|se trouve)|pointe|show me|where(?:'s| is)) (?:où (?:est|se trouve) |where )?(?:le |la |l'|the )?${ON_SCREEN} (?:de la |du |des |de |d'|pour |«\\s*)?(.+?)(?:\\s*»)?$`, "iu"))
    ?? said.match(new RegExp(`^(?:show me|where(?:'s| is)) (?:where )?(?:the )?(.+?) ${ON_SCREEN}(?: is)?$`, "iu"));
  return m && m[1].split(" ").length <= 5 ? { label: `${/^(?:show|where)/i.test(said) ? "Show" : "Montrer"} “${m[1]}”`, steps: [{ cmd: "point", args: { query: m[1] } }] } : null;
}

// "écris …": words typed as they were dictated. Asking for words to be found ("écris un mail à Paul", "écris-lui
// que…") is a model's work, and so is anything after the text that isn't plainly "et envoie" or "mais ne l'envoie pas".
export { WRITE };
const SEND = /[\s,.]*(?:(?:[\s,.])(?:et|puis|et puis|ensuite|and|then|and then)\s+(?:tu |you )?(?:envoies?|envoyer|envoyez|envoi|send)(?:[- ](?:le|la|it|ça|le message|the message))?|[\s,.](?:et|puis|and|then) (?:tu (?:lances|valides|envoies)|(?:appuie|press|hit)(?: sur)? (?:entrée|enter|return)))$/iu;
const KEEP = /(?:,|\s(?:mais|et|but|and))\s+(?:surtout )?(?:tu )?(?:(?:ne |n')?(?:l'|le |la )?(?:envoies?|envoyer|valides?) (?:surtout )?pas(?: encore| tout de suite)?|(?:don't|do not) send(?: it)?(?: yet)?)$/iu;
function dictation(raw: string, ctx: Ctx): Plan | null {
  const said = raw.replace(/\s*\.+$/, "");
  const m = said.match(/^(écri[st]|écrire|écrivez|tapes?|taper|type|write)(-lui)?((?: (?:exactement|mot pour mot|tel quel)|\s*:| deux points)+)?(?: (?:le texte|le mot)(?=\s*:|\s+[«“"]|\s+[^\s\p{Ll}]))?\s*:?\s+(.+)$/iu);
  if (!m) return null;
  const exact = !!m[3], french = !/^(?:type|write)$/i.test(m[1]);
  let text = m[4], read = false, send = false, keep = false;
  const answer = text.match(new RegExp(`[\\s,.]+(?:et |puis |and |then )+(?:${HIS_ANSWER})$`, "iu"));
  if (answer) { text = text.slice(0, answer.index); read = true; }
  if (KEEP.test(text)) { text = text.replace(KEEP, "").replace(/[\s,.;]+$/, ""); keep = true; }
  else if (SEND.test(text)) { text = text.replace(SEND, ""); send = true; }
  if (read && !send) return null;
  // Where: "… dans Claude Admin", "… dans la conversation", or said first: "écris dans Claude Admin …".
  const c = claudeRe();
  let app: string | undefined, here = !!m[2];
  const end = text.match(new RegExp(`[\\s,]+(?:dans|in|into) (?:${HERE}(?: (?:de|d'|of|in) ?${c})?|${c})$`, "iu"));
  const start = text.match(new RegExp(`^(?:dans|sur|à|in|into|to) (?:${HERE}(?: (?:de|d'|of|in) ?${c})?\\s*[:,]|${HERE}(?: ouverte| en cours| actuelle| où on est)|${c}(?!\\p{L})\\s*[:,]?) ?(.+)$`, "iu"));
  if (end) { text = text.slice(0, end.index); app = copy(end[1] ?? end[2]); here = true; }
  else if (start) {
    app = copy(start[1] ?? start[2]); text = start[3]; here = true;
    if (app === "Claude" && !/claude\s*[:,]/i.test(m[4])) return null; // "Claude" and then an account's name we don't know
  }
  if (app && ctx.app && app !== ctx.app) return null; // "dans Claude Admin, écris … dans Claude Perso"
  if (end && !app && text.split(" ").length > 3) return null; // "… ce qu'on a fait dans la session": their words, or the place?
  text = text.trim().replace(/^["«“]\s*|\s*["»”]$/g, "").trim();
  if (!text || /^[,.:;!?]+$/.test(text)) return null;
  const into = text.match(/^(.+?) dans (?:l'app(?:lication)? |le |la )?(textedit|text edit|notes|pages|mail|messages|slack|safari|chrome|word)[.!]?$/i);
  if (/^(?:slash |\/)/i.test(text)) {
    // ponytail: one-word commands and /remote-control; a longer one may carry an argument, a model's call.
    const w = text.replace(/^(?:slash |\/)\s*/i, "").toLowerCase().replace(/[.!]$/, "");
    if (!/^(?:[a-z]+(?:-[a-z]+)*|remote control)$/.test(w)) return null;
    text = `/${w.replace(" ", "-")}`;
  } else if (doubtful(into?.[1] ?? text, !!(app ?? ctx.app)) || (!exact && !verbatim(text, french))) return null;
  const inClaude = here || send || keep || isClaude(ctx.app);
  if (inClaude) {
    if (into) return null; // "… dans Notes et envoie"
    if (!app && ctx.app && !isClaude(ctx.app)) return null; // Return doesn't "send" in Notes
    if (ctx.page) return null;
    const to = app ?? ctx.app ?? "Claude";
    const steps: Step[] = [...(app && app !== ctx.app ? [open(app)] : []), { cmd: "type", args: { text, app: to } }];
    if (send) steps.push({ cmd: "key", args: { combo: "return", app: to } });
    if (read) steps.push({ cmd: "text", args: { app: to, answer: true } });
    return { label: `Write “${text}”${send ? " and send" : ""}`, steps, ...(app || ctx.app ? {} : { only: "claude" as const }) };
  }
  if (!french || /^écrit$/i.test(m[1]) || ctx.app || ctx.page) return null; // a just-opened app may have no place to type yet
  if (into && /\s(?:dans|pas)(?:\s|$)/i.test(into[1])) return null;
  return into ? { label: `Type “${into[1]}” in ${into[2]}`, steps: [{ cmd: "type", args: { text: into[1], app: TYPE_TARGETS[into[2].toLowerCase()] } }] } : { label: `Type “${text}”`, steps: [{ cmd: "type", args: { text } }] };
}
// Anything in the words that may be about them: where, when, whether to send, a change of mind, an end cut short.
// A message sent by mistake can't be taken back and a model costs three seconds, so every doubt is the model's.
const DOUBTS = new RegExp([
  "(?<!\\p{L})(?:claude|(?:envo[iy]|valide)\\p{L}*|send|sending|brouillon|draft|relire|annule|stop|entrée|enter|enfin|euh|remplace|rien d'autre|c'est tout|laisse(?:-moi)?|je voulais dire|not yet|tu lances|ne lances? \\S+)(?!\\p{L})", // sending, going back on it
  "(?<!\\p{L})(?:virgule|point d'(?:interrogation|exclamation)|à la ligne|nouvelle ligne|guillemets|saut de ligne|oublie ça|deux points|new line|comma)(?!\\p{L})", // punctuation said aloud
  "(?<!\\p{L})(?:dans|de|in) (?:\\S+ ){0,3}(?:session|conversation|discussion|champ|groupe|chat)s?(?!\\p{L})", // a place we don't know
  "(?<!\\p{L})(?:dans|in) (?:\\S+ )(?:secondes?|minutes?|heures?|seconds?|minutes?|hours?)(?!\\p{L})|\\s(?:plus tard|later|tout à l'heure|à \\S+ heures?|à \\d+ ?h)$|(?<!\\p{L})(?:quand|après|dès que|une fois|when|after) .*(?:fini|terminé|réponse|done|finished|answer)", // a delay
  "(?:^|\\s)(?:et|ou|mais|pas|que|quand|si|comment|pourquoi|tu|je|on|and|or|but|not|if|when|i|you)$|^(?:et|ou|puis|mais|and|or|ce que)\\s|\\spoint$", // cut short
].join("|"), "iu");
const ELSEWHERE = /\s(?:dans|sur|à|chez|pour|in|on|to|at|for)(?: \S+){1,4}$/i; // with nobody named: "… dans Slack", "… à maman"
const doubtful = (text: string, named: boolean) => DOUBTS.test(text) || RETRACT.test(text) || NEXT_ORDER.test(text) || (!named && ELSEWHERE.test(text)) || /\s(?:à|to|pour|for) \p{Lu}\p{L}+$/u.test(text);
// Are these the words themselves, not a description of them ("un poème", "bonjour en plus court")?
function verbatim(text: string, french: boolean): boolean {
  if (/(?<!\p{L})(?:sans|without)\s/iu.test(text)) return false;
  if (/^(?:deux|trois|quatre|cinq|six|dix|quelques|plusieurs|two|three|some|one|five|ten|\d+|unit)\s/i.test(text)) return false;
  if (/^(?:ça(?! va)|cela|pareil|rien|pas|jamais|mieux|plus|moins|encore|it|this|that|again|less|more|better|another|everyone|everything|what|code|tests|ceci|celui-ci|autrement|chaque|comme (?!ça|convenu|prévu)\S+|ce que)(?:\s|$)/i.test(text)) return false;
  if (french ? /^(?:un|une|des|le|la|les|du|de|en|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|moi|toi|nous|lui|leur|à|au|aux|dans|sur|ce|cet|cette|ces|que|si|tout|tous|quelque chose|pour|comment|pourquoi)\s|^(?:l'|qu'|d')/i.test(text) : /^(?:an?|the|my|me|him|her|them|something|about|that|back|down|to|\p{Lu}\p{L}+ an?)\s/iu.test(text)) return false;
  return !/\s(?:en|in) (?:anglais|français|espagnol|allemand|italien|portugais|arabe|chinois|japonais|néerlandais|russe|english|french|spanish|german|dutch|arabic|majuscules?|minuscules?|gras|italique|capitals|all caps|bold)$|\s(?:en )?(?:plus|moins) \S+$|\s(?:à la place|deux fois|trois fois|instead|twice)$/i.test(text);
}
