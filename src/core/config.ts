// Settings, loaded before anything else reads process.env.
// Order: real environment > .env in the SkySurfing folder (not in the app) > config.json (written by `npm run setup` or the app).
// The .env is the one next to package.json, never one in whatever folder `skysurfing` happens to run from: another
// project's .env could hold its own keys and settings.
// The API key lives in the macOS Keychain (service "skysurfing"), never in a file.
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { APP_MODE, CONFIG_FILE, RESOURCES_ROOT } from "./paths.ts";

export { SKY_HOME, CONFIG_FILE } from "./paths.ts";
// The SkySurfing folder (a checkout, or the app's resources): where bin/, native/ and .env live.
export const ROOT = RESOURCES_ROOT;
export const KEYCHAIN = { service: "skysurfing", account: "anthropic-api-key" };

export const PTT_KEYS: Record<string, string> = { "61": "Right Option", "54": "Right Command", "62": "Right Control", "63": "Fn" };
export const pttKeyName = () => PTT_KEYS[process.env.SKY_PTT_KEYCODE ?? "61"] ?? `key ${process.env.SKY_PTT_KEYCODE}`;

export function readConfig(): Record<string, string> {
  try { return existsSync(CONFIG_FILE) ? JSON.parse(readFileSync(CONFIG_FILE, "utf8")) : {}; } catch { return {}; }
}

export function keychainKey(): string | undefined {
  try {
    return execFileSync("security", ["find-generic-password", "-s", KEYCHAIN.service, "-a", KEYCHAIN.account, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch { return undefined; }
}

// Where the Claude key came from: one that is only in your shell (set for some other tool) doesn't turn Claude on.
export const keySource: { anthropic?: "shell" | "dotenv" | "keychain" } = { anthropic: process.env.ANTHROPIC_API_KEY ? "shell" : undefined };
// A checkout reads the .env next to package.json (never one in the folder SkySurfing runs from); the app reads none.
const DOTENV = path.join(ROOT, ".env");
if (!APP_MODE && existsSync(DOTENV)) process.loadEnvFile(DOTENV);
if (!keySource.anthropic && process.env.ANTHROPIC_API_KEY) keySource.anthropic = "dotenv";
for (const [k, v] of Object.entries(readConfig())) if (!process.env[k] && v !== "") process.env[k] = String(v);
if (!process.env.ANTHROPIC_API_KEY && process.env.SKY_KEYCHAIN !== "off") { const k = keychainKey(); if (k) { process.env.ANTHROPIC_API_KEY = k; keySource.anthropic = "keychain"; } }
