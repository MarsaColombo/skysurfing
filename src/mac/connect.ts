// Connects SkySurfing's MCP server to apps that bring their own model and plan: the Claude app, and the ChatGPT
// desktop app with Codex (they share ~/.codex/config.toml; https://learn.chatgpt.com/docs/extend/mcp).
// Each change keeps a backup of the file it edits.
import { existsSync, readdirSync, readFileSync, writeFileSync, copyFileSync, mkdirSync, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_MODE, SKY_HOME } from "../core/paths.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MCP_ENTRY = path.join(ROOT, "src", "mcp.ts");

const home = () => process.env.HOME ?? homedir();
// Each copy of the Claude app (one per account) has its own data folder: Claude, Claude-2, Claude-Admin…
export const CLAUDE_CONFIG = (profile = "Claude") => path.join(home(), "Library/Application Support", profile, "claude_desktop_config.json");
export const claudeProfiles = (): string[] => { try { return readdirSync(path.join(home(), "Library/Application Support")).filter((d) => /^Claude(-[\w-]+)?$/.test(d) && existsSync(CLAUDE_CONFIG(d))).sort(); } catch { return []; } };
export const CODEX_CONFIG = () => path.join(process.env.CODEX_HOME ?? path.join(home(), ".codex"), "config.toml");
const firstApp = (...names: string[]) => names.flatMap((n) => [`/Applications/${n}.app`, path.join(home(), `Applications/${n}.app`)]).find((p) => existsSync(p));
const which = (bin: string) => { try { return execFileSync("/usr/bin/which", [bin], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined; } catch { return undefined; } };

// Apps start MCP servers without your shell's PATH, so they need a full path to node, and one that survives
// upgrades: Homebrew's /opt/homebrew/bin/node rather than the versioned Cellar path it points to.
export function stableNode(): string {
  const real = (p: string) => { try { return realpathSync(p); } catch { return ""; } };
  const me = real(process.execPath);
  for (const p of ["/opt/homebrew/bin/node", "/usr/local/bin/node", which("node") ?? ""]) if (p && real(p) === me) return p;
  return process.execPath;
}

export type Client = "claude" | "chatgpt";
export function detect() {
  return {
    claude: { app: firstApp("Claude"), connected: claudeConnected() },
    chatgpt: { app: firstApp("ChatGPT"), codex: which("codex"), config: existsSync(CODEX_CONFIG()), connected: codexConnected() },
  };
}

// ---------- Claude app: claude_desktop_config.json ----------
function readJson(file: string): Record<string, any> { try { return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}; } catch { return {}; } }
// From the app, the server must use the app's own settings (private apps, cursor speed), not ~/.skysurfing's.
const appEnv = (): Record<string, string> => APP_MODE ? { SKY_HOME } : {};
const claudeEntry = () => ({ command: stableNode(), args: [MCP_ENTRY], ...(APP_MODE ? { env: appEnv() } : {}) });
// Whose copy is connected: this one, or another (SkySurfing, a checkout) under the same name.
export const claudeConnectedHere = (profile?: string): boolean => readJson(CLAUDE_CONFIG(profile)).mcpServers?.skysurfing?.args?.[0] === MCP_ENTRY;
export const claudeConnected = (profile?: string): boolean => !!readJson(CLAUDE_CONFIG(profile)).mcpServers?.skysurfing;
export function connectClaude(remove = false, profile = "Claude"): string {
  if (profile !== "Claude" && !claudeProfiles().includes(profile)) return `No Claude account folder named ${profile}. Found: ${claudeProfiles().join(", ") || "none"}.`;
  const file = CLAUDE_CONFIG(profile);
  // A file SkySurfing can't read is left exactly as it is: rewriting it would drop the user's other settings.
  if (existsSync(file)) { try { JSON.parse(readFileSync(file, "utf8")); } catch { return `${file} isn't valid JSON, so SkySurfing didn't change it. Fix or remove it, then run this again.`; } }
  const cfg = readJson(file);
  if (existsSync(file) && !existsSync(file + ".before-skysurfing")) copyFileSync(file, file + ".before-skysurfing"); // the original, kept once
  if (remove) {
    if (!cfg.mcpServers?.skysurfing) return `SkySurfing wasn't connected to ${profile}.`;
    delete cfg.mcpServers.skysurfing;
  } else cfg.mcpServers = { ...cfg.mcpServers, skysurfing: claudeEntry() };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n");
  return remove ? `Removed SkySurfing from ${profile}. Quit and reopen Claude.` : "Connected. Quit and reopen Claude; it asks for Accessibility the first time SkySurfing acts.";
}

// ---------- ChatGPT desktop app and Codex: config.toml ----------
const HEADER = "[mcp_servers.skysurfing]";
// Strings in TOML basic strings accept JSON's escapes for the characters a path can contain.
const toml = (s: string) => JSON.stringify(s);
export function codexBlock(node = stableNode(), entry = MCP_ENTRY): string {
  return [
    HEADER,
    `command = ${toml(node)}`,
    `args = [${toml(entry)}]`,
    `env = { ${Object.entries({ SKY_MCP_CLIENT: "chatgpt", ...appEnv() }).map(([k, v]) => `${k} = ${toml(v)}`).join(", ")} }`,
    "startup_timeout_sec = 20",
    "tool_timeout_sec = 120",
    "",
  ].join("\n");
}
// Replaces SkySurfing's table (and any [mcp_servers.skysurfing.*] subtables) or appends it, leaving everything else as it was.
export function upsertCodex(text: string, block: string | null): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const t = line.trim();
    if (t === HEADER || t.startsWith("[mcp_servers.skysurfing.")) { skipping = true; continue; }
    if (skipping && t.startsWith("[")) skipping = false;
    if (!skipping) out.push(line);
  }
  let body = out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "");
  if (block) body = (body ? body + "\n\n" : "") + block;
  return body ? body.replace(/\s*$/, "\n") : "";
}
export function codexConnected(): boolean {
  try { return readFileSync(CODEX_CONFIG(), "utf8").split("\n").some((l) => l.trim() === HEADER); } catch { return false; }
}
export function connectChatGPT(remove = false): string {
  const file = CODEX_CONFIG();
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (remove && !codexConnected()) return "SkySurfing wasn't connected to ChatGPT or Codex.";
  if (before && !existsSync(file + ".before-skysurfing")) copyFileSync(file, file + ".before-skysurfing"); // the original, kept once
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, upsertCodex(before, remove ? null : codexBlock()));
  return remove ? `Removed SkySurfing from ${file}. In ChatGPT, open Settings → MCP servers and select Restart.`
    : `Added SkySurfing to ${file}. In the ChatGPT desktop app, open Settings → MCP servers and select Restart (or restart Codex). The first time SkySurfing acts, macOS asks to give ChatGPT (or your terminal, for the Codex CLI) Accessibility.`;
}
