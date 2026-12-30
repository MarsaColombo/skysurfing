import { readFileSync, writeFileSync } from "node:fs"

// SkySurfing only runs in macOS's own web view: Tailwind's font names for other browsers are dropped.
for (const [from, to] of [["dist/index.html", "overlay"], ["dist/desktop/desktop.html", "desktop"]])
  writeFileSync(`../native/${to}.html`, readFileSync(from, "utf8").replaceAll(/\w+MacSystemFont,\s*/g, ""))
