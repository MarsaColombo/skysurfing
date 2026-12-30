#!/bin/bash
# Construit SkySurfing.app (sans whisper.cpp : la voix passe par Apple) et l'installe dans /Applications.
# Se lance depuis le dépôt, ou seul (« curl … | bash ») : il prend alors le code sur GitHub. Le relancer met à jour.
# --build-only : construit dans dist/local sans installer. Il ne faut que les outils d'Apple : Node est pris à une version fixe.
set -euo pipefail

REPO="https://github.com/MarsaColombo/skysurfing"
TARGET="/Applications/SkySurfing.app"
LOG="$HOME/Library/Logs/SkySurfing/install.log"
FR=""; [[ "$(defaults read -g AppleLocale 2>/dev/null)" != fr* ]] || FR=1
say() { if [[ -n "$FR" ]]; then echo "$1"; else echo "$2"; fi; }
die() { say "✗ $1" "✗ $2" >&2; trap - EXIT; exit 1; }

# Une étape et tout ce qu'elle a lancé : le compilateur Swift met ses aides dans un autre groupe, « kill » sur l'étape les laisserait.
stop() { local c; for c in $(pgrep -P "$1"); do stop "$c"; done; kill "$1" 2>/dev/null || true; }
failed() {
  local code=$?; [[ -z "${CLONE:-}" ]] || rm -rf "$CLONE"
  [[ $code -ne 0 ]] || return 0
  local j; for j in $(jobs -p); do stop "$j"; done; wait 2>/dev/null || true
  rm -f "$LOG".*
  { say "✗ L'installation s'est arrêtée. Ton app actuelle n'a pas été touchée. Fin du journal :" "✗ The install stopped. Your current app was not touched. End of the log:"
    grep -v '^$' "$LOG" | tail -12; say "Journal complet : $LOG" "Full log: $LOG"; } >&2
}
not_running() {
  ! pgrep -f "$TARGET/Contents/MacOS/SkySurfing" >/dev/null || die "Quitte SkySurfing, puis relance cette commande." "Quit SkySurfing, then run this command again."
}
# Signée autrement, c'est une autre app pour macOS : ses anciens interrupteurs resteraient activés sans effet. On les efface, l'accueil les redemande.
rule() { codesign -d -r- "$1" 2>/dev/null || true; }
# Chaque étape écrit à part, puis dans le journal quand vient son tour : la fin du journal est donc celle de l'étape qui échoue.
start() { "$1" >"$LOG.$1" 2>&1 & }
finish() { local code=0; wait "$1" 2>/dev/null || code=$?; cat "$LOG.$2" >>"$LOG"; rm -f "$LOG.$2"; [[ $code -eq 0 ]] || exit 1; say "✓ $3" "✓ $4"; }
fetch() { # url, fichier, empreinte SHA-256
  curl -fsSL --retry 3 --proto '=https' "$1" -o "$2"; echo "$3  $2" | shasum -a 256 -c -
}

engine() {
  local pids=() p flags=(-swift-version 5 -target arm64-apple-macos14.0) kits=(-framework Cocoa -framework ApplicationServices -framework Speech -framework AVFoundation)
  xcrun swiftc -O -wmo "${flags[@]}" -D APP_SHELL native/main.swift native/engine/*.swift native/app/*.swift -o "$C/MacOS/SkySurfing" \
    "${kits[@]}" -framework WebKit -framework Security -framework CryptoKit & pids+=($!)
  xcrun swiftc -O "${flags[@]}" native/tools/VoiceLab.swift -o "$C/MacOS/voicelab" -framework AVFoundation -framework Speech & pids+=($!)
  # Claude et ChatGPT lancent src/mcp.ts sans l'app : il leur faut un moteur à part et sa bulle, là où ce fichier les cherche.
  xcrun swiftc -O -wmo "${flags[@]}" native/main.swift native/engine/*.swift -o "$R/orchestrator/bin/skyd" \
    "${kits[@]}" -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/Info.plist & pids+=($!)
  for p in "${pids[@]}"; do wait "$p"; done
}
ear() {
  # Reconstruit quand son code a changé depuis la dernière fois.
  if [[ ! -x bin/skyear || -n "$(find native/ear/Package.swift native/ear/Sources scripts/build-ear.sh -newer bin/skyear)" ]]; then bash scripts/build-ear.sh; fi
  cp bin/skyear "$C/MacOS/skyear"; cp native/ear/FluidAudio/LICENSE "$R/LICENSE-FluidAudio" 2>/dev/null || true
}
modules() {
  fetch "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-arm64.tar.gz" "$W/node.tgz" "$NODE_SHA256"
  mkdir "$W/node"; tar -xzf "$W/node.tgz" -C "$W/node" --strip-components 1
  cp "$W/node/bin/node" "$R/node/bin/node"
  (cd "$R/orchestrator" && PATH="$W/node/bin:$PATH" npm ci --omit=dev --no-audit --no-fund)
  fetch "https://registry.npmjs.org/mermaid/-/mermaid-$MERMAID_VERSION.tgz" "$W/m.tgz" "$MERMAID_SHA256"
  tar -xzf "$W/m.tgz" -C "$W" package/dist/mermaid.min.js; cp "$W/package/dist/mermaid.min.js" "$R/native/"
  fetch "https://github.com/anthropics/anthropic-cli/releases/download/v$ANT_VERSION/ant_${ANT_VERSION}_macos_arm64.zip" "$W/ant.zip" "$ANT_SHA256" # la connexion à Claude
  mkdir "$R/ant"; unzip -qoj "$W/ant.zip" ant LICENSE -d "$R/ant"
}
layout() {
  rm -rf dist/local; mkdir -p "$C/MacOS" "$R"/{assets,native,node/bin,orchestrator/bin,en.lproj} "$W"
  cp native/Info.plist "$C/Info.plist"
  local line
  for line in 'Set :CFBundleExecutable SkySurfing' 'Set :CFBundleIdentifier dev.skysurfing.app' 'Set :CFBundleName SkySurfing' \
    'Set :LSUIElement false' 'Add :CFBundleIconFile string SkySurfing'; do /usr/libexec/PlistBuddy -c "$line" "$C/Info.plist"; done
  cp native/overlay.html native/desktop.html native/brand/menu-{idle,awake}.svg "$R/assets/"; cp native/brand/SkySurfing.icns "$R/"; cp -R native/fr.lproj "$R/"
  cp LICENSE "$R/LICENSE.txt"; cp NOTICE.md native/ThirdPartyNotices.txt "$R/"; cp native/canvas.html "$R/native/"
  cp package.json package-lock.json "$R/orchestrator/"; cp -R src "$R/orchestrator/src"
  if [[ -d extensions ]]; then cp -R extensions "$R/orchestrator/extensions"; fi
}
# Un certificat propre à ce Mac, créé une fois : pour macOS, une mise à jour reste alors la même app et garde ses autorisations.
# Il vit dans un trousseau à part, vu seulement par « signing » : ceux de la personne ne changent pas et rien ne demande de mot de passe.
signing() { HOME="$HOME/Library/Application Support/SkySurfing/signing" "$@"; }
own_identity() {
  local d="$HOME/Library/Application Support/SkySurfing/signing" k p; k="$d/sign.keychain-db"; p="$d/password"
  if [[ ! -s "$d/ready" ]]; then
    rm -rf "$d"; mkdir -p "$d/Library/Preferences"; chmod 700 "$d"
    (umask 077; cd "$d"; /usr/bin/openssl rand -hex 24 > password
      printf '%s\n' '[req]' 'distinguished_name=d' 'x509_extensions=x' 'prompt=no' '[d]' 'CN=SkySurfing (this Mac)' '[x]' 'basicConstraints=critical,CA:false' 'keyUsage=critical,digitalSignature' 'extendedKeyUsage=critical,codeSigning' > c.cnf
      /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config c.cnf -keyout k.pem -out c.pem
      /usr/bin/openssl pkcs12 -export -inkey k.pem -in c.pem -out i.p12 -passout file:password
      signing security create-keychain -p "$(cat password)" "$k"; signing security set-keychain-settings "$k"
      signing security import i.p12 -k "$k" -P "$(cat password)" -T /usr/bin/codesign
      signing security set-key-partition-list -S apple-tool:,apple: -s -k "$(cat password)" "$k"
      signing security list-keychains -d user -s "$k"
      rm -f k.pem c.pem i.p12 c.cnf
      signing security find-identity -p codesigning "$k" | awk '/SkySurfing/ {print $2; exit}' > ready) >&2 || return 1
  fi
  signing security unlock-keychain -p "$(cat "$p")" "$k" >&2 || return 1
  [[ -s "$d/ready" ]] && cat "$d/ready"
}
sign() {
  cp -R "$R/native" "$R/orchestrator/native"; cp native/overlay.html "$R/orchestrator/native/"
  # Un certificat Apple Development s'il est nommé (git config --global skysurfing.sign), sinon celui de ce Mac, sinon « - » : macOS redemandera tout à chaque version.
  local id codesign=(codesign); id="${SKY_SIGN:-$(git config --get skysurfing.sign || true)}"
  if [[ -z "$id" ]]; then if id="$(own_identity)"; then codesign=(signing codesign); else id="-"; fi; fi
  # « runtime » : aucun autre programme ne peut glisser son code dans SkySurfing, qui a le micro et l'accès à l'écran.
  local with=(--force --timestamp=none --options runtime --entitlements native/SkySurfing.entitlements --sign "$id")
  "${codesign[@]}" "${with[@]}" "$C/MacOS/voicelab" "$C/MacOS/skyear"
  "${codesign[@]}" "${with[@]}" --identifier dev.skysurfing.skyd "$R/orchestrator/bin/skyd"
  "${codesign[@]}" "${with[@]}" --identifier dev.skysurfing.app "$APP"
  codesign --verify --deep --strict "$APP"
}

main() {
  [[ "$(uname -sm)" == "Darwin arm64" ]] || die "SkySurfing demande un Mac Apple Silicon (M1 ou plus récent)." "SkySurfing needs an Apple Silicon Mac (M1 or later)."
  [[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ]] || die "SkySurfing demande macOS 14 ou plus." "SkySurfing needs macOS 14 or later."
  if ! xcode-select -p >/dev/null 2>&1; then
    xcode-select --install >/dev/null 2>&1 || true
    die "Il manque les outils d'Apple. Accepte la fenêtre qui s'ouvre, puis relance cette commande." "Apple's command line tools are missing. Accept the window that opens, then run this command again."
  fi
  [[ "$(df -k "$HOME" | awk 'NR==2 {print int($4 / 1048576)}')" -ge 4 ]] || die "Il faut 4 Go libres pour construire l'app. Fais de la place, puis relance cette commande." "Building the app needs 4 GB free. Make some room, then run this command again."
  [[ "${1:-}" == "--build-only" ]] || not_running
  mkdir -p "$(dirname "$LOG")"; : > "$LOG"; trap failed EXIT

  local here="${BASH_SOURCE[0]:-}"
  if [[ -n "$here" && -f "$(dirname "$here")/../native/Info.plist" ]]; then cd "$(dirname "$here")/.."
  else
    say "Je prends le code sur GitHub…" "Getting the code from GitHub…"
    CLONE="$(mktemp -d)"; git clone -q --depth 1 "$REPO" "$CLONE/skysurfing" >>"$LOG" 2>&1; cd "$CLONE/skysurfing"
  fi

  APP="$PWD/dist/local/SkySurfing.app"; C="$APP/Contents"; R="$C/Resources"; W="$PWD/dist/local/work"
  eval "$(grep -E '^(NODE|MERMAID|ANT)_(VERSION|SHA256)="[0-9a-f.]+"$' scripts/build-app.sh)" # les mêmes versions que l'autre script
  say "Je construis SkySurfing (quelques minutes)…" "Building SkySurfing (a few minutes)…"
  layout >>"$LOG" 2>&1
  local a b c; start engine; a=$!; start modules; b=$!; start ear; c=$!
  finish $b modules "Modules" "Modules"
  finish $a engine "App et moteur" "App and engine"
  finish $c ear "Écoute" "Hearing"
  sign >>"$LOG" 2>&1; say "✓ Signature" "✓ Signature"
  if [[ "${1:-}" == "--build-only" ]]; then say "Construit : $APP" "Built: $APP"; return; fi

  not_running # elle a pu être rouverte entre-temps
  # L'ancienne app n'est retirée qu'une fois la nouvelle entièrement copiée.
  local before=""; [[ ! -d "$TARGET" ]] || before="$(rule "$TARGET")"
  rm -rf "$TARGET.new"; ditto "$APP" "$TARGET.new" >>"$LOG" 2>&1
  rm -rf "$TARGET"; mv "$TARGET.new" "$TARGET"; rm -rf dist/local
  if [[ -n "$before" && "$before" != "$(rule "$TARGET")" ]]; then
    tccutil reset All dev.skysurfing.app >>"$LOG" 2>&1 || true
    say "Cette version n'a pas la même signature : macOS va te redemander les autorisations." "This version is signed differently: macOS will ask for the permissions again."
  fi
  say "✓ SkySurfing est installé. Je l'ouvre." "✓ SkySurfing is installed. Opening it."
  open "$TARGET" >>"$LOG" 2>&1 || say "Ouvre-le depuis Applications." "Open it from Applications."
}
main "$@"
