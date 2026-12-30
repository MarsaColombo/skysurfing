// Terminal commands, inside a macOS sandbox. Looking runs at once: the sandbox lets a command read, never write, reach
// the network or drive an app, whatever the command says. Changing (change: true) may write in the user's own folders
// if the user spoke of a command, or says yes. The network always takes a yes: it is how files could leave. No password, no admin rights, ever.
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { HOME, SECRETS } from "./places.ts";
import { envWithout } from "../brain/providers/keys.ts";

export type TerminalResult = { ok: boolean; code: number | null; output: string; ms: number; error?: string };

// Programs that would act through another program, outside the sandbox. The "mac" tool does these jobs, checked.
const OUTSIDE = ["/usr/bin/open", "/usr/bin/osascript", "/usr/bin/shortcuts", "/usr/bin/automator", "/bin/launchctl", "/usr/bin/security", "/usr/bin/sudo", "/usr/bin/su", "/usr/bin/login",
  "/usr/bin/at", "/usr/bin/crontab", "/usr/sbin/networksetup", "/usr/bin/pbpaste", "/usr/bin/pbcopy", "/usr/sbin/screencapture", "/usr/bin/tccutil", "/usr/bin/ssh", "/usr/bin/caffeinate", "/usr/bin/killall", "/usr/bin/pkill", "/bin/kill"];
const q = JSON.stringify;
export function sandboxProfile(change: boolean, network = false): string {
  const tmp = [realpathSync("/tmp"), realpathSync(tmpdir())];
  const write = change ? [...["Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Developer", "Public", "Library/Caches", ".npm", ".cache"].map((d) => path.join(HOME, d)), ...tmp] : [];
  return ["(version 1)", "(allow default)", "(deny file-write*)", '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/fd/"))',
    ...write.map((d) => `(allow file-write* (subpath ${q(d)}))`),
    network ? "" : "(deny network*)",
    "(deny user-preference-write)", "(deny appleevent-send)", "(deny signal (target others))", "(deny job-creation)",
    '(deny mach-lookup (global-name "com.apple.pasteboard.1") (global-name "com.apple.coreservices.launchservicesd") (global-name "com.apple.coreservices.appleevents") (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))',
    ...SECRETS.map((s) => `(deny file-read* file-write* (subpath ${q(path.join(HOME, s))}))`),
    `(deny file-read* file-write* (regex #"/\\.env(\\.[a-z]+)?$") (regex #"/id_(rsa|ed25519|ecdsa|dsa)$") (regex #"\\.(pem|p12|pfx|kdbx)$"))`,
    `(deny process-exec ${OUTSIDE.map((p) => `(literal ${q(p)})`).join(" ")})`].filter(Boolean).join("\n");
}

const SPOKE_OF_IT = /(?<!\p{L})(?:terminal|(?:lance|exécute|tape|fais) (?:la |une |cette |les |ces )?commandes?|lignes? de commande|shell|bash|zsh|scripts?|git|npm|npx|node|python|pip|brew|ffmpeg|command line|run (?:the |a |this )?command)(?!\p{L})/iu;
// What leaves this Mac or can't be undone is always asked, however the request was said.
const OUTWARD = /\bgit\s+(?:-\S+\s+)*(?:push|reset\s+--hard|clean)\b|\b(?:npm|yarn|pnpm)\s+(?:publish|unpublish)\b|\bgh\s+\S+\s+(?:create|merge|delete|close|edit|comment|review)\b|\b(?:gcloud|aws|kubectl|vercel|firebase|terraform)\b|\bcurl\b.*(?:\s-(?:X|d|F|T)\b|--(?:data|form|request|upload))|\brm\b|\bunlink\b|\bshred\b|-delete\b|\bmkfs|\bdd\s/i;
export const terminalMode = () => process.env.SKY_TERMINAL ?? "read";
// null: go. "ask": the user has to see the command and say yes.
export function terminalVerdict(command: string, change: boolean, network: boolean, said: string): null | "ask" | { refuse: string } {
  if (terminalMode() === "off") return { refuse: "Terminal commands are off in SkySurfing's settings. Use the mac tool or the app itself." };
  if (/(?:^|[;&|(`]\s*|\s)(?:sudo|doas)\s|(?:^|[;&|(`]\s*)su(?:\s|$)/.test(command)) return { refuse: "No admin rights here: the user types that one themselves in Terminal." };
  if (!change && !network) return null;
  if (terminalMode() !== "full") return { refuse: "Only commands that look are allowed (SkySurfing's settings, Terminal). Use the mac tool to change something." };
  return network || OUTWARD.test(command) || !SPOKE_OF_IT.test(said) ? "ask" : null;
}

const KEEP = 6000;
export function runCommand(command: string, o: { change?: boolean; network?: boolean; folder?: string; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<TerminalResult> {
  const began = performance.now();
  return new Promise((done) => {
    const env = { ...envWithout(), PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", TERM: "dumb", NO_COLOR: "1", PAGER: "cat", GIT_PAGER: "cat", GIT_TERMINAL_PROMPT: "0", LANG: "fr_FR.UTF-8" };
    const p = spawn("/usr/bin/sandbox-exec", ["-p", sandboxProfile(!!o.change, !!o.network), "/bin/zsh", "-fc", command], { cwd: o.folder && existsSync(o.folder) ? o.folder : HOME, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", cut = false, why: string | undefined;
    // The whole group: a pipeline's other commands stop too.
    const kill = (reason: string) => { why ??= reason; try { process.kill(-p.pid!, "SIGKILL"); } catch { /* already gone */ } };
    const timer = setTimeout(() => kill("took too long and was stopped"), o.timeoutMs ?? 30_000);
    const stop = () => kill("Stopped by the user");
    o.signal?.addEventListener("abort", stop, { once: true });
    if (o.signal?.aborted) stop();
    const take = (d: Buffer) => { if (out.length < KEEP * 4) out += d.toString("utf8"); else cut = true; };
    p.stdout.on("data", take); p.stderr.on("data", take);
    const end = (code: number | null, error?: string) => {
      clearTimeout(timer); o.signal?.removeEventListener("abort", stop);
      const text = out.trim(), long = cut || text.length > KEEP;
      done({ ok: code === 0 && !error, code, ms: Math.round(performance.now() - began), output: long ? `${text.slice(0, KEEP / 2)}\n[…]\n${text.slice(-KEEP / 2)}` : text, ...(error ? { error } : {}) });
    };
    p.on("error", (e) => end(null, e.message));
    p.on("close", (code) => end(code, why));
  });
}
