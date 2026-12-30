// Which files an action may touch, and what people call their folders. Everything the "mac" and "terminal" tools do to
// files goes through these rules, whoever asked.
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

export const HOME = realpathSync(homedir());
const FOLDERS: [RegExp, string][] = [
  [/^(?:bureau|desktop)$/, "Desktop"], [/^(?:t[ée]l[ée]chargements?|downloads?)$/, "Downloads"], [/^(?:documents?|mes documents)$/, "Documents"],
  [/^(?:images?|photos?|pictures?)$/, "Pictures"], [/^(?:vid[ée]os?|films?|s[ée]quences|movies?)$/, "Movies"], [/^(?:musiques?|music)$/, "Music"],
  [/^(?:maison|d[ée]part|dossier personnel|home)$/, ""], [/^icloud(?: drive)?$/, "Library/Mobile Documents/com~apple~CloudDocs"],
];
// Where keys, passwords, private messages and browsing data live: never read, never changed.
export const SECRETS = [".ssh", ".aws", ".gnupg", ".kube", ".docker", ".netrc", ".npmrc", ".pypirc", ".git-credentials", ".config/gh", ".config/gcloud", ".config/anthropic", ".claude.json", ".skysurfing",
  "Library/Keychains", "Library/Messages", "Library/Cookies", "Library/Mail", "Library/Safari", "Library/Accounts", "Library/Containers", "Library/Group Containers", "Library/Application Support", "Library/Logs/SkySurfing"];
const SECRET_FILE = /(?:^|\/)(?:\.env(?!\.example)[^/]*|id_(?:rsa|ed25519|ecdsa|dsa)|[^/]*\.(?:pem|p12|pfx|keychain-db|kdbx))$/i;
const ICLOUD = path.join(HOME, "Library/Mobile Documents/com~apple~CloudDocs");
const inside = (p: string, dir: string) => p === dir || p.startsWith(dir.endsWith("/") ? dir : `${dir}/`);

// "Bureau/Factures", "~/Downloads/a.pdf", "/tmp/x" to a full path, links followed as far as the path exists.
export function resolvePlace(said: string): string {
  let p = said.trim().replace(/^file:\/\//, "");
  const [first, ...rest] = p.split("/");
  const known = FOLDERS.find(([re]) => re.test(first.toLowerCase().trim()));
  if (p.startsWith("~")) p = path.join(HOME, p.slice(1));
  else if (!p.startsWith("/")) p = known ? path.join(HOME, known[1], ...rest) : path.join(HOME, p);
  p = path.normalize(p).replace(/(.)\/$/, "$1");
  for (let up = p, tail = ""; ; tail = path.join(path.basename(up), tail), up = path.dirname(up))
    if (existsSync(up) || up === "/") return path.join(realpathSync(up), tail).replace(/(.)\/$/, "$1");
}

// null: allowed. "trash" is for what leaves its place: thrown away, moved or renamed. Reading goes a little further than changing; nobody gets to the secrets.
export function placeProblem(p: string, use: "read" | "change" | "trash"): string | null {
  if (SECRET_FILE.test(p) || SECRETS.some((s) => inside(p, path.join(HOME, s)))) return `${path.basename(p)} may hold keys or private data: SkySurfing doesn't touch it`;
  if (inside(p, ICLOUD)) return p === ICLOUD && use !== "read" ? "iCloud Drive itself can't be changed" : null;
  const own = [HOME, "/Volumes", realpathSync("/tmp"), realpathSync(tmpdir())];
  if (use === "read") return [...own, "/Applications", "/System/Applications", "/Library", "/usr", "/opt"].some((d) => inside(p, d)) ? null : `${p} is outside your files`;
  if (use === "trash" && path.dirname(p) === "/Applications" && p.endsWith(".app")) return null;
  const top = path.relative(HOME, p).split("/")[0];
  if (inside(p, HOME) && (!top || top === "Library" || top.startsWith("."))) return `${p === HOME ? "The home folder" : `~/${top}`} holds macOS's own files: SkySurfing doesn't change it`;
  if (use === "trash" && ["Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music", "Public", "Applications", "Developer"].includes(path.relative(HOME, p))) return `${path.basename(p)} is one of macOS's own folders`;
  return own.some((d) => p !== d && inside(p, d)) ? null : `${p} is outside your files`;
}
