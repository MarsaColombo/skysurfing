// Reading JSON that is still being written by the model.

// A model sometimes escapes an accent twice: "Claude Priv\\u00e9" names no app and types nonsense. Undone in the text
// it wrote, so that what is checked, shown and carried out is the same.
export const readArgs = (json: string): any => JSON.parse(json.replace(/(?<!\\)((?:\\\\)*)\\\\u(?=00[89a-f][0-9a-f]|0[1-9a-f][0-9a-f]{2}|[1-9a-f][0-9a-f]{3})/gi, "$1\\u"));

// Pulls every complete object out of the "steps" array of a tool input that is still streaming in.
export function completedSteps(buf: string, key = "steps"): unknown[] {
  const at = buf.indexOf(`"${key}"`);
  if (at < 0) return [];
  const open = buf.indexOf("[", at);
  if (open < 0) return [];
  const out: unknown[] = [];
  let depth = 0, inStr = false, esc = false, start = -1;
  for (let i = open + 1; i < buf.length; i++) {
    const c = buf[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") { if (depth === 0) start = i; depth++; }
    else if (c === "}") { depth--; if (depth === 0 && start >= 0) { try { out.push(readArgs(buf.slice(start, i + 1))); } catch { return out; } start = -1; } }
    else if (c === "]" && depth === 0) break;
  }
  return out;
}

// The value of a string field in JSON that is still streaming in, as far as it has arrived (escapes decoded).
export function partialString(buf: string, key: string): string | null {
  const k = buf.indexOf(`"${key}"`);
  if (k < 0) return null;
  let i = buf.indexOf('"', buf.indexOf(":", k + key.length + 2) + 1);
  if (i < 0) return null;
  let out = "";
  for (i = i + 1; i < buf.length; i++) {
    const c = buf[i];
    if (c === "\\") {
      const n = buf[i + 1];
      if (n === undefined) break;
      if (n === "u") { if (i + 5 >= buf.length) break; out += String.fromCharCode(parseInt(buf.slice(i + 2, i + 6), 16)); i += 5; continue; }
      out += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "" : n;
      i++;
      continue;
    }
    if (c === '"') return out;
    out += c;
  }
  return out;
}
