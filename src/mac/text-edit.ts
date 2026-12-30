// Editing by voice: which characters "les trois derniers mots" or "bonjour Paul" are, in the text of a field.
// Pure: skyd reads the field and the cursor, then selects or types over what is found here. Offsets are UTF-16, as in AX.
export type Field = { text: string; start: number; length: number };
export type Range = { start: number; length: number };
export const UNITS = ["char", "word", "sentence", "line", "paragraph", "all", "selection"] as const;
export type Unit = (typeof UNITS)[number];

const flat = (s: string) => [...s].map((c) => (c.normalize("NFD")[0] + "\0".repeat(c.length - 1))).join("").replace(/’/g, "'").toLowerCase();

function pieces(text: string, unit: Unit): [number, number][] {
  if (unit === "line" || unit === "paragraph") { // the lines a field wraps on screen aren't in its text
    const out: [number, number][] = [];
    for (const m of text.matchAll(/[^\n]+/g)) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  const kind = unit === "char" ? "grapheme" : unit === "word" ? "word" : "sentence";
  return [...new Intl.Segmenter("fr", { granularity: kind }).segment(text)].filter((s) => unit !== "word" || (s as { isWordLike?: boolean }).isWordLike)
    .map((s) => [s.index, s.index + (unit === "sentence" ? s.segment.trimEnd() : s.segment).length] as [number, number]).filter(([a, b]) => b > a);
}

// count > 0: after the cursor; < 0: before it; 0 or none: the one the cursor is in, else the one just before.
// first: counted from the start of the text.
export function find(f: Field, unit: Unit, count = 0, first = false): Range | null {
  const { text } = f, end = f.start + f.length;
  if (unit === "all") return text ? { start: 0, length: text.length } : null;
  if (unit === "selection") return f.length ? { start: f.start, length: f.length } : null;
  const all = pieces(text, unit), of = (l: [number, number][]) => (l.length ? { start: l[0][0], length: l.at(-1)![1] - l[0][0] } : null);
  if (first) return of(all.slice(0, Math.abs(count) || 1));
  if (!count) return of(all.filter(([a, b]) => a <= f.start && b >= end).slice(-1)) ?? of(all.filter(([a]) => a < end).slice(-1)) ?? of(all.slice(0, 1));
  if (count > 0) return of(all.filter(([, b]) => b > end).slice(0, count));
  const before = all.filter(([a]) => a < f.start);
  const hit = of((before.length ? before : all).slice(count)); // the cursor at the very start: the last ones of the text
  if (!hit) return null;
  const stop = before.length && !/\p{L}|\p{N}/u.test(text.slice(hit.start + hit.length, f.start)) ? Math.max(hit.start + hit.length, f.start) : hit.start + hit.length;
  return { start: hit.start, length: stop - hit.start };
}
// The words themselves, whatever their accents and capitals: the ones nearest before the cursor, else the first after.
export function phrase(f: Field, words: string): Range | null {
  const t = flat(f.text), q = flat(words.trim());
  if (!q) return null;
  const all = [...t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu"))].map((m) => m.index);
  if (!all.length) return null;
  return { start: all.findLast((i) => i + q.length <= Math.max(f.start, 1)) ?? all[0], length: q.length };
}
// Deleting a word takes the space before it, or two would be left.
export const withSpace = (f: Field, r: Range): Range => {
  const after = f.text[r.start + r.length];
  if (r.start > 0 && f.text[r.start - 1] === " " && (after === undefined || /[\s.,;:!?)]/.test(after))) return { start: r.start - 1, length: r.length + 1 };
  return r.start === 0 && after === " " ? { start: 0, length: r.length + 1 } : r;
};
export const WRITE_OVER: Record<string, (s: string) => string> = {
  upper: (s) => s.toLocaleUpperCase("fr"), lower: (s) => s.toLocaleLowerCase("fr"),
  capital: (s) => s.toLocaleLowerCase("fr").replace(/(?<![\p{L}\p{N}])\p{L}/gu, (c) => c.toLocaleUpperCase("fr")),
  quote: (s) => `« ${s} »`, parens: (s) => `(${s})`, brackets: (s) => `[${s}]`,
};
// Return would send a message in many apps: text of several lines is written over line by line, the last one first.
export function overwrite(f: Field, r: Range, change: (s: string) => string): (Range & { text: string })[] {
  const s = f.text.slice(r.start, r.start + r.length);
  return [...s.matchAll(/[^\n]+/g)].map((m) => ({ start: r.start + m.index, length: m[0].length, text: change(m[0]) })).filter((e) => e.text !== f.text.slice(e.start, e.start + e.length)).reverse();
}
