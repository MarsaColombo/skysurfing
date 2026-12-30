// Files that ship with SkySurfing live under resources; files SkySurfing writes live under its writable home.
// This module only computes paths: callers create directories when they actually need them.
import { homedir } from "node:os";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const APP_MODE = process.env.SKY_APP === "1";
export const RESOURCES_ROOT = process.env.SKY_RESOURCES ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const resourcePath = (...parts: string[]) => path.join(RESOURCES_ROOT, ...parts);

export const SKY_HOME = process.env.SKY_HOME ?? (APP_MODE
  ? path.join(homedir(), "Library", "Application Support", "SkySurfing")
  : path.join(homedir(), ".skysurfing"));
export const writablePath = (...parts: string[]) => path.join(SKY_HOME, ...parts);

export const CONFIG_FILE = writablePath("config.json");
export const AUDIT_LOG = APP_MODE
  ? path.join(homedir(), "Library", "Logs", "SkySurfing", "audit.jsonl")
  : path.join(RESOURCES_ROOT, "logs", "audit.jsonl"); // the SkySurfing folder, wherever SkySurfing is started from
export const NATIVE_SOCKET = process.env.SKY_NATIVE_SOCKET;

// When the native sources last changed, to know whether bin/skyd is older than they are. 0 without them.
export function nativeSourceTime(): number {
  try { return Math.max(...["main.swift", ...readdirSync(resourcePath("native", "engine")).map((f) => path.join("engine", f))].map((f) => statSync(resourcePath("native", f)).mtimeMs)); }
  catch { return 0; }
}
