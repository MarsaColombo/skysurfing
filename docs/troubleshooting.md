# Troubleshooting

## The installation stopped

It shows the end of its log; the whole of it is in `~/Library/Logs/SkySurfing/install.log`. Your current app is left as it was. Run the command again once the cause is gone: it needs the network, a few gigabytes free, and SkySurfing closed.

## The Accessibility switch is on, and nothing moves

Signed another way than before, the app is a new one to macOS: the old switch stays on and does nothing. The installer clears it for you. It happens once, when you update from a version that had no certificate. If it happens anyway, press **Already on?** next to Accessibility, in the welcome or in Settings, macOS permissions: SkySurfing clears the old answer and macOS asks again. How the app is signed: [the README](../README.md#install).

## Claude is connected but doesn't answer

Settings, Brain, **Check** asks the model for one word and says what is wrong.

- *No credit*: a Claude Max, Ultra or Team plan includes API credits every month. Claim them on claude.ai, Settings, Billing, and link them to the Console organization you sign in to. Otherwise, add credit in the Console.
- *Refused*: sign out, then sign in again, or replace the key.
- *No answer*: check your Internet connection.

## It doesn't hear my language

- Settings, Voice, Your language: pick the one you speak.
- With no on-device model for that language, Apple writes your voice down on its servers. Without Claude or another online model, SkySurfing keeps everything on the Mac and can't listen. Add the language in System Settings, Keyboard, Dictation.
- "macOS Dictation is off": turn it on in System Settings, Keyboard. Some languages need it.
- Say "Sky" with a short pause after it, or hold the key instead.

Start with `skysurfing doctor` (or `npm run skysurfing -- doctor`). It checks macOS, Node, the native helper, the mode and which model each kind of task would use, each provider's key and connection, installed Ollama models, limits, memory and disk, and whether the ChatGPT and Claude apps are connected.

## SkySurfing starts but says "No model set up"

Native commands work without a model. For everything else:

- Free and local: install Ollama ([ollama.com/download](https://ollama.com/download)), then `skysurfing models ollama --pull qwen3:1.7b` and `npm run setup`.
- Your own key: `npm run setup` and choose a provider, or `skysurfing keys set openai` then `skysurfing mode performance` and `skysurfing config set SKY_CLOUD_PROVIDER openai`.
- Your ChatGPT or Claude plan: `skysurfing connect chatgpt` or `skysurfing connect claude`, then ask in that app.

## Ollama

| Message | Fix |
| --- | --- |
| `Can't reach 127.0.0.1:11434: connection refused` | Ollama isn't running. Open the Ollama app or run `ollama serve`. |
| `Ollama has no model "…"` | `ollama pull <model>`, or pick an installed one with `npm run setup`. |
| `… is an embedding model` | Embedding models (such as bge-m3) can't run commands. Choose a chat model with tools. |
| `… doesn't support tool calling` | Ollama reports no tool support for that model. `skysurfing models ollama` shows which do. |
| `… answered without doing anything` | The model described an action instead of taking it. Small models do this often; try a larger one, or say the command more plainly. |
| Slow first command | The model is loading (about 3 s for qwen3:0.6b on an M-series Mac). SkySurfing preloads it at start-up unless `SKY_OLLAMA_PRELOAD=0`. |
| The Mac slows down | The model shares memory with your apps. Use a smaller model, or lower `SKY_OLLAMA_KEEP_ALIVE` (for example `2m`). SkySurfing unloads the model after each command when memory runs short. |

## Cloud providers

| Message | Fix |
| --- | --- |
| `Claude isn't connected` | Settings, Brain, Sign in with Claude. The sign-in opens in your browser and needs a Claude Console account with credits. Max, Ultra and Team plans include some every month. |
| `no API key (skysurfing keys set …)` | Add the key. SkySurfing checks it against the provider's model list first, which costs nothing. |
| `… returned 401` | The key is wrong, expired or for another project. `skysurfing keys set <provider>` replaces it. |
| `… returned 404` | The model name doesn't exist for your account. `skysurfing models <provider>` lists the ones it does. |
| `unavailable after 2 failed attempts` | Two connection failures in a row pause that provider for 30 seconds, so SkySurfing doesn't retry forever. Check your network. |
| `the price of … is unknown, and spending limits are set` | SkySurfing won't spend an unknown amount against a limit. Add the price (`SKY_PRICES`) or allow it (`skysurfing config set SKY_ALLOW_UNKNOWN_PRICE 1`). |
| `this task would pass its $… limit` / `today's $… limit is reached` | A limit stopped it before the request. Raise the limit or wait. `skysurfing usage` shows what was spent. |
| `Stayed local: no cloud request was made` | You answered something other than "yes" to the paid fallback question. |

## The emergency stop shortcut

Ctrl+Option+Escape stops everything SkySurfing is doing from any app: the current model request, parallel helpers, steps that were already queued, and the rest of a native command. Saying or typing "stop" does the same.

- "The emergency stop shortcut needs the new native helper": run `npm run build:native`, then restart SkySurfing.
- "SKY_STOP_KEY … isn't usable": a shortcut needs one key plus Control, Option or Command, for example `ctrl+opt+escape` or `cmd+shift+period`.
- The shortcut does nothing: it relies on the Accessibility permission SkySurfing already uses. Check System Settings → Privacy & Security → Accessibility for your terminal app.

## ChatGPT and Codex

- SkySurfing doesn't appear in `/mcp`: open ChatGPT → Settings → MCP servers and select Restart. Check that `~/.codex/config.toml` has `[mcp_servers.skysurfing]` (`skysurfing doctor` shows it).
- "Accessibility permission is missing": allow ChatGPT (or your terminal, for the Codex CLI) in System Settings → Privacy & Security → Accessibility.
- An action is refused with "Confirmation unavailable": over MCP, SkySurfing can't ask you, so sends, deletions and quits are left to you.

## Claude

- "The Claude session failed … times in a minute": SkySurfing stopped restarting the Claude process after three failures in a minute. Check the key and network, then restart SkySurfing.

## SkySurfing says "Done, but SkySurfing couldn't check the result"

SkySurfing reads the Mac back after acting (front app, window title, address, tab count, volume, window frames). Without
Accessibility for the app SkySurfing runs in, window titles and addresses can't be read, so tab and page actions are
reported as unchecked rather than done. Allow Accessibility in System Settings → Privacy & Security → Accessibility.

## "Already done earlier in this request: not repeated"

A retry or a second provider tried to repeat typing, a key, a press, a script or a new page that already ran in the
same request. SkySurfing skips it so nothing happens twice. Ask again if you do want it done twice.

## "SkySurfing's helper stopped"

The native helper (`bin/skyd`) exited while an action was in progress. SkySurfing can't tell whether that action
happened, so it doesn't repeat it: check the screen, then restart SkySurfing. `npm run build:native` rebuilds the helper.

## Node version

The app brings its own Node. From a copy of the project, SkySurfing needs Node 24.2 or newer (`skysurfing doctor` checks). With an older Node the MCP server for ChatGPT and Claude
exits without starting.

## Reports

`npm run report` reads `logs/audit.jsonl`. Each request shows the provider, model, tokens and where the cost came from; "?" means the cost is unknown. `skysurfing usage` totals spending across sessions.
