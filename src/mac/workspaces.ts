// Workspaces: what was open, where, under a name the user chose.
import { named } from "../core/named.ts";
export type Workspace = { windows: { app: string; title: string; index: number; frame: number[]; full?: boolean; document?: string }[]; pages: Record<string, string[]> };
const valid = (v: unknown): v is Workspace => {
  const w = v as Workspace;
  return Array.isArray(w?.windows) && w.windows.every((x) => typeof x?.app === "string" && Array.isArray(x.frame) && x.frame.length === 4 && x.frame.every((n) => typeof n === "number")) && !!w.pages && Object.values(w.pages).every((l) => Array.isArray(l) && l.every((u) => /^https?:\/\//.test(u)));
};
const file = named("espaces.json", valid);
export const readWorkspaces = file.read, saveWorkspace = file.save, deleteWorkspace = file.remove;
