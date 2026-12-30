// A small file of things the user named: read whole, written at once, readable by its owner only.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { writablePath } from "./paths.ts";

export const nameKey = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/[«»"“”.,!?]/g, "").replace(/\s+/g, " ").trim();
export function named<T>(file: string, valid: (v: unknown) => v is T) {
  const at = () => writablePath(file);
  const raw = (): Record<string, unknown> => (existsSync(at()) ? JSON.parse(readFileSync(at(), "utf8")) as Record<string, unknown> : {});
  const write = (all: Record<string, unknown>) => { mkdirSync(path.dirname(at()), { recursive: true }); writeFileSync(`${at()}.tmp`, JSON.stringify(all, null, 1), { mode: 0o600 }); renameSync(`${at()}.tmp`, at()); };
  return {
    read(): Record<string, T> { try { return Object.fromEntries(Object.entries(raw()).filter((e): e is [string, T] => valid(e[1]))); } catch { return {}; } },
    // null once saved, else why not. A damaged file is never replaced.
    save(name: string, value: T): string | null {
      const key = nameKey(name); if (!key || key.length > 60 || key === "__proto__") return "Il me faut un nom court.";
      let all; try { all = raw(); } catch { return "Le fichier est abîmé : je n'y touche pas."; }
      if (!Object.hasOwn(all, key) && Object.keys(all).length >= 100) return "Il y en a déjà cent. Oublies-en un d'abord.";
      write({ ...all, [key]: value }); return null;
    },
    remove(name: string): boolean { let all; try { all = raw(); } catch { return false; } const key = nameKey(name); if (!Object.hasOwn(all, key)) return false; delete all[key]; write(all); return true; },
  };
}
