// Signing in to Claude in the browser, with no key to create or copy: Anthropic's own `ant` command does it
// (https://platform.claude.com/docs/en/cli-sdks-libraries/cli/authentication). It opens the Claude Console, the user
// approves, and it keeps a short-lived access that it renews itself. SkySurfing uses its own folder, so a sign-in made
// for something else on this Mac is neither read nor changed.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { resourcePath, writablePath } from "../../core/paths.ts";
import { ProviderError } from "./types.ts";

const DIR = writablePath("claude"), SAVED = path.join(DIR, "credentials", "default.json");
const bundled = resourcePath("ant", "ant"); // in the app; a checkout uses the one that is installed
const run = (args: string[], timeout: number) => promisify(execFile)(process.env.SKY_ANT ?? (existsSync(bundled) ? bundled : "ant"), args, {
  // Nothing else from the environment: another key or profile would win over this sign-in.
  env: { HOME: process.env.HOME, PATH: process.env.PATH, LANG: process.env.LANG, ANTHROPIC_CONFIG_DIR: DIR }, timeout,
});
const saved = (): { access_token?: string; expires_at?: number } => { try { return JSON.parse(readFileSync(SAVED, "utf8")); } catch { return {}; } };

export const signedIn = () => !!saved().access_token;

// The access to send with a request. Read again each time: another SkySurfing process may have renewed it.
let renewing: Promise<string> | null = null;
export async function accessToken(): Promise<string> {
  const { access_token: token, expires_at: end = 0 } = saved();
  if (token && end * 1000 - Date.now() > 120_000) return token;
  return renewing ??= run(["auth", "print-credentials", "--access-token"], 15_000).then((r) => r.stdout.trim())
    .catch(() => { throw new ProviderError("auth", "Claude: the sign-in has ended or could not be renewed. Sign in again in Settings, Brain"); })
    .finally(() => { renewing = null; });
}

// Opens the browser and waits for the approval, five minutes at most.
export async function signIn(): Promise<"ok" | "missing" | "unfinished"> {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  try { await run(["auth", "login", "--timeout", "5m"], 305_000); } catch (err) { return (err as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unfinished"; }
  return signedIn() ? "ok" : "unfinished";
}

// Ends it on Anthropic's side too; without a network, at least nothing is left on this Mac.
export async function signOut(): Promise<void> {
  await run(["auth", "logout"], 15_000).catch(() => {});
  rmSync(DIR, { recursive: true, force: true });
}
