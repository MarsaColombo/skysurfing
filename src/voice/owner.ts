// Only its owner's voice: learning it on request, then deciding for each sentence whether it is theirs (scores: ear.ts).
import { alike, forgetPrint, isOwner, loadPrint, printOf, SAME, savePrint, voiceProblem } from "./ear.ts";

// Read aloud to learn the voice: long enough to tell a voice, with the sounds and turns of real orders. None is carried out.
export const TO_READ = [
  "Ouvre mes messages et lis-moi le dernier.",
  "Baisse un peu le son, puis remets la musique.",
  "Cherche un restaurant ouvert ce soir, pas trop loin d'ici.",
  "Demain matin, je prends le train de huit heures vingt.",
  "Écris à Julie que j'arrive dans un quart d'heure.",
  "Range les fenêtres et affiche seulement mon calendrier.",
  "Quelle heure est-il à New York en ce moment ?",
  "Merci beaucoup, c'est exactement ce que je voulais.",
];
const HALF = 0.35, TRIES = 3, READY_MS = 90_000;
const words = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1);
// The part of the sentence that was heard: 1 is all of it.
export function understood(phrase: string, heard: string) { const want = words(phrase), got = new Set(words(heard)); return want.filter((w) => got.has(w)).length / want.length; }
export type Learning = { state: "wait" | "read" | "done" | "failed" | "off"; at?: number; total?: number; phrase?: string; heard?: string; again?: boolean; clear?: number };
type Deps = {
  installed: boolean; // the voice module is on this Mac and speaks the set language
  tell: (text: string, state?: "done" | "error") => void; // shown, spoken and logged
  show: (text: string, state: string) => void;
  log: (text: string) => void;
  stayAwake: () => void;
  reading: (l: Learning) => void; // for the window: which sentence to read, and what became of it
  cancels: (text: string) => boolean; // "stop" while it learns
};

export class Owner {
  print: number[] | null;
  ready = () => false;
  learning: { voices: number[][]; at: number; tries: number; clear: number } | null = null;
  near = false; // the last voice turned down was almost theirs
  private waiting?: NodeJS.Timeout;
  private seenAt = 0; // when their voice was last recognised
  private d: Deps;

  constructor(d: Deps) { this.d = d; this.print = d.installed ? loadPrint() : null; }

  recently(ms: number) { return Date.now() - this.seenAt < ms; }

  asked(what: "learn" | "forget") {
    const { tell } = this.d;
    if (what === "forget") { forgetPrint(); this.print = null; this.cancel(); return tell("J'ai oublié ta voix. Je réponds à tout le monde."); } // works without the voice module too
    if (!this.d.installed) return tell(voiceProblem(false, !!loadPrint())!, "error");
    clearTimeout(this.waiting);
    if (this.ready()) return this.begin();
    this.d.show("Je prépare le module de voix…", "listening"); this.d.reading({ state: "wait" });
    const until = Date.now() + READY_MS;
    const look = () => {
      if (this.ready()) return this.begin();
      if (Date.now() > until) { this.d.reading({ state: "failed" }); return tell("Le module de voix ne démarre pas. Vérifie le micro, puis redis « apprends ma voix ».", "error"); }
      this.waiting = setTimeout(look, 500).unref();
    };
    look();
  }

  cancel() {
    clearTimeout(this.waiting);
    this.learning = null; this.d.reading({ state: "off" });
  }

  private begin() {
    this.learning = { voices: [], at: 0, tries: 0, clear: 0 };
    this.d.tell("D'accord. Lis à voix haute les phrases qui s'affichent, une par une.");
    this.next();
  }

  private next(heard?: string, again = false) {
    const { at } = this.learning!, phrase = TO_READ[at];
    this.d.stayAwake();
    this.d.show(`${again ? "Encore une fois" : "Lis"} (${at + 1}/${TO_READ.length}) : « ${phrase} »`, "listening");
    this.d.reading({ state: "read", at, total: TO_READ.length, phrase, heard, again });
  }

  // The first words are enough to tell, before the sentence ends.
  early(voice: number[]): boolean {
    const ok = alike(voice, this.print!) >= 0.3; // the whole sentence decides, judge() below
    if (ok) this.seenAt = Date.now();
    return ok;
  }

  // "learning": the sentence only taught its voice. echo: it is SkySurfing's own voice coming back.
  judge(voice: number[] | null, ms: number, text: string, echo: () => boolean, awaited = false): "yes" | "no" | "learning" {
    if (this.learning) return this.learn(voice, ms, text, echo);
    if (!this.print) return "yes";
    const score = voice ? alike(voice, this.print) : 0, ok = isOwner(score, ms, Date.now() - this.seenAt, awaited);
    this.near = !ok && score >= 0.3;
    if (score >= SAME) this.seenAt = Date.now();
    if (process.env.SKY_DEBUG === "1" || !ok) this.d.log(`voice ${score.toFixed(2)} over ${ms}ms: ${ok ? "yours" : "someone else, ignored"}`);
    return ok ? "yes" : "no";
  }

  private learn(voice: number[] | null, ms: number, text: string, echo: () => boolean): "yes" | "learning" {
    const l = this.learning!;
    if (this.d.cancels(text)) { this.cancel(); this.d.show("Apprentissage annulé", "done"); return "yes"; }
    if (!voice || ms < 700 || echo()) return "learning";
    const share = understood(TO_READ[l.at], text);
    // The end of the sentence before, read with a pause: nothing to say about it.
    if (share < HALF && l.at && understood(TO_READ[l.at - 1], text) >= 0.2) return "learning";
    if (share >= HALF) { l.voices.push(voice); if (share >= 0.8) l.clear++; }
    else if (++l.tries < TRIES) { this.next(text, true); return "learning"; }
    l.tries = 0;
    if (++l.at < TO_READ.length) { this.next(text); return "learning"; }
    const print = printOf(l.voices); this.learning = null;
    if (print) { savePrint(print); this.print = loadPrint(); this.seenAt = Date.now(); }
    this.d.reading({ state: print ? "done" : "failed", total: TO_READ.length, clear: l.clear });
    this.d.tell(!print ? "Je n'ai pas bien reconnu ta voix. Réessaie au calme, sans autre voix autour : dis « apprends ma voix »."
      : this.print ? "C'est bon, je reconnais ta voix. Je n'écoute plus que toi." : "C'est bon, je connais ta voix. J'obéis encore à tout le monde ; tu peux changer ça dans les réglages.", print ? "done" : "error");
    return "learning";
  }
}
