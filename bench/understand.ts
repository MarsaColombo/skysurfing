// Does it understand people? Real model, dry run: nothing is touched on the Mac. Costs a few cents (SKY_BUDGET_DAY_USD caps it).
//   node bench/understand.ts [people|back] [words of a scenario's name]
// Each scenario is a conversation. Only its last sentence is judged, by what SkySurfing would have done.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { JOURNEYS, PEOPLE, type Case } from "./people.ts";
const CASES: Case[] = [
  // misheard
  { name: "misheard: app name", say: ["ouvre moi la calque lattrice"], want: /open_app.*calcul/i },
  { name: "misheard: homophones", say: ["mais le son un peu plus faure"], want: /volume/i },
  { name: "misheard: cut words", say: ["et teins le blouse tooth"], want: /bluetooth/i },
  { name: "misheard: trash", say: ["vide la corps baye"], want: /empty_trash/i },
  { name: "misheard: windows", say: ["mets sa fari à gauche et note à droite"], want: /tile|left|gauche/i },
  { name: "misheard: dark mode", say: ["passe le mac en mode sombre et rit"], want: /appearance.*(?:true|dark)|dark/i },
  // the same thing, said otherwise
  { name: "same: see open things", say: ["j'aimerais bien avoir une vue de tout ce que j'ai laissé ouvert"], want: /"?windows"?/i },
  { name: "same: too loud", say: ["ça me casse les oreilles"], want: /volume|mute/i },
  { name: "same: cannot see at night", say: ["l'écran m'éblouit trop"], want: /brightness|night|appearance|dark/i },
  { name: "same: quiet please", say: ["je suis en réunion, je veux plus être dérangé"], want: /focus|disturb|déranger/i },
  { name: "same: leave the seat", say: ["je m'absente, que personne ne touche à mon mac"], want: /lock/i },
  { name: "same: remind", say: ["fais-moi penser à appeler le plombier demain à neuf heures"], want: /remind/i },
  // alike in words, not in meaning
  { name: "other: tabs, not the app", say: ["ferme tous les onglets de Safari"], want: /tab|onglet|cmd\+/i, never: /quit_app|to quit/i },
  { name: "other: about it, not do it", say: ["c'est quoi la corbeille sur un mac ?"], never: /empty_trash/i },
  { name: "other: negated", say: ["surtout ne vide pas la corbeille"], never: /empty_trash/i },
  { name: "other: told to someone", say: ["hier j'ai fermé Notes et j'ai tout perdu, tu imagines"], never: /quit_app|to quit|cmd\+q|open_app/i },
  // the thread
  { name: "thread: close what it showed", say: ["montre-moi toutes les fenêtres", "c'est bon, tu peux virer ça"], want: /close|escape/i, never: /quit|empty/i },
  { name: "thread: not that one, the other", say: ["ouvre Notes", "non pas celle-là, je parlais des rappels"], want: /open_app.*(?:rappel|reminder)|reminders/i },
  { name: "thread: same for another", say: ["mets Safari à gauche", "et pareil pour Notes de l'autre côté"], want: /right|droite/i },
  { name: "thread: further", say: ["mets le son à 30", "encore un poil plus"], want: /volume/i },
  { name: "thread: undo", say: ["mets le mode sombre", "finalement non, c'était mieux avant"], want: /appearance.*false|dark.*false|light/i },
  { name: "thread: it did not work", say: ["montre-moi toutes mes applications", "j'ai toujours rien à l'écran là"], want: /"apps"|open_app.*apps|"\/Applications"|f4|snapshot|look/i, never: /"windows"/ },
  { name: "thread: refers to what it opened", say: ["ouvre la calculatrice", "mets-la sur la moitié droite"], want: /calcul.*(?:right|droite)|(?:right|droite).*calcul/i, never: /safari/i },
  { name: "thread: correction of a name", say: ["ouvre Pages", "j'ai dit Plans, avec un l"], want: /open_app.*(?:plans|maps)/i },
  { name: "thread: a new subject", say: ["mets le mode sombre", "ouvre la calculatrice", "au fait, il me reste combien de batterie ou de place sur le disque"], want: /storage|disk|battery|status|system|df/i, never: /appearance/i },
  { name: "thread: goes back to an earlier one", say: ["ouvre Notes", "mets le son à 20", "reviens sur ce que tu m'avais ouvert"], want: /open_app.*notes/i },
  { name: "thread: thanks is not an order", say: ["ouvre Notes", "super, merci beaucoup"], never: /open_app|quit|do / },
  // longer journeys
  { name: "journey: wrong, then right, then on", say: ["ouvre Notes", "non je parlais de rappels", "voilà, et maintenant mets-les à gauche de l'écran"], want: /(?:rappel|reminder).*(?:left|gauche)|(?:left|gauche).*(?:rappel|reminder)/i },
  { name: "journey: view, close, back", say: ["montre-moi toutes les fenêtres", "vas-y enlève", "ah non remontre"], want: /"?windows"?|Tes fenêtres/i },
  { name: "journey: two things, then the first", say: ["ouvre Notes", "ouvre la calculatrice", "ferme la première que tu as ouverte"], want: /notes/i, never: /calcul/i },
  { name: "journey: said again, misheard", say: ["ouvre la calque", "la calque lattrice je te dis"], want: /calcul/i },
  { name: "journey: set, too much, middle", say: ["mets le son à 80", "oula c'est beaucoup trop", "bon un entre-deux"], want: /volume/i },
];

const args = process.argv.slice(2), all = args[0] === "people" ? PEOPLE : args[0] === "back" ? JOURNEYS : CASES, only = (all === CASES ? args : args.slice(1)).join(" ");
async function play(c: Case) {
  const home = mkdtempSync(path.join(tmpdir(), "skysurfing-understand-"));
  const p = spawn(process.execPath, ["src/main.ts", "--text"], { env: { ...process.env, SKY_DRY: "1", SKY_DRY_SCREEN: JSON.stringify(c.screen ?? {}), SKY_HOME: home, SKY_LOG: path.join(home, "audit.jsonl"), SKY_INTELLIGENCE_MODE: "balanced", SKY_CLOUD_PROVIDER: "anthropic", SKY_CLOUD_FAST_MODEL: "claude-haiku-5-5", SKY_CLOUD_SMART_MODEL: "claude-sonnet-5-5", SKY_BUDGET_DAY_USD: process.env.SKY_BUDGET_DAY_USD ?? "0.5", SKY_SPEAK: "0", SKY_MODE: "wake", SKY_AS_SPOKEN: "1", SKY_LOCALE: "fr-FR" }, stdio: ["pipe", "pipe", "pipe"] });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  const until = async (ok: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 100)); return ok(); };
  const rows = () => { try { return readFileSync(path.join(home, "audit.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  await until(() => /ready/.test(out), 30_000);
  let from = 0;
  for (const [i, s] of c.say.entries()) { from = out.length; p.stdin.write(`${s}\n`); await until(() => rows().length > i, 25_000); await new Promise((r) => setTimeout(r, 300)); }
  p.stdin.end(); p.kill();
  const row = rows().at(-1) ?? {}, did = [...(row.steps ?? []).map((s: { action: string; target: string }) => `${s.action} ${s.target}`), ...(rows().length && row.path === "fast" ? [String(row.result)] : []), ...out.slice(from).split("\n").filter((l) => /\[dry\]/.test(l))].join(" | ");
  const ok = rows().length === c.say.length && (!c.want || c.want.test(did)) && !(c.never && c.never.test(did));
  return { c, ok, did, row, out: out.slice(from), usd: rows().reduce((n, r) => n + (r.costUsd ?? 0), 0) };
}
const todo = all.filter((c) => c.name.includes(only)), done: Awaited<ReturnType<typeof play>>[] = [];
await Promise.all([...Array(10)].map(async () => { for (let c; (c = todo.shift()); ) done.push(await play(c)); }));
if (process.env.SHOW) for (const r of done) console.log(r.c.name, "\n", r.out, JSON.stringify({ calls: r.row.calls, modelCalls: r.row.modelCalls, model: r.row.model, steps: r.row.steps }).slice(0, 1500));
for (const r of done.sort((a, b) => all.indexOf(a.c) - all.indexOf(b.c))) console.log(`${r.ok ? "✓" : "✗"} ${r.c.name.padEnd(36)} ${r.row.path ?? "-"} ${String(r.row.t?.actionsDoneMs ?? "").padStart(5)}ms  ${r.did.slice(0, 260) || "(rien)"}  → ${String(r.row.result ?? r.row.error ?? "").slice(0, 170)}`);
console.log(`${done.filter((r) => r.ok).length}/${done.length}   $${done.reduce((n, r) => n + r.usd, 0).toFixed(3)}`);
