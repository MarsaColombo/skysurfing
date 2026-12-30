# What leaves your Mac

## Never

- API keys, except to the provider they belong to. They live in the macOS Keychain, written and read with Apple's `security` tool so that macOS doesn't ask for your password after each update; another program running in your session could use that tool too. SkySurfing keeps them out of `~/.skysurfing/config.json` (it refuses to save them there), logs, audit rows, benchmark files and the environment of helper processes that don't need them.
- Anything, for native commands: switching tabs and apps, opening sites, searching, find on page, pressing links and buttons by name, scrolling, zooming, typing, shortcuts and window layout.

## The Claude sign-in

"Sign in with Claude" runs Anthropic's own command line tool (`ant`), shipped in the app. The sign-in is kept in `~/Library/Application Support/SkySurfing/claude`, a folder of its own that SkySurfing's commands can't open, and goes only to Anthropic. "Sign out" erases it. Once connected, the welcome asks the model for one word ("Say ok") to know whether the account can answer; nothing about you or your Mac goes with it. Anthropic means this sign-in for your own machine.

## Your voice

Speech is recognised on the Mac by whisper.cpp ("any language" in setup), or by Apple's recogniser using macOS's
on-device model for your language. If macOS has no on-device model for your language, Apple's recogniser can send
the audio to Apple, under Apple's privacy terms. The language setting tells you which case yours is. In Local Only, SkySurfing won't listen in that case: it says on-device
recognition isn't available and asks you to use whisper.cpp or type.

## By mode

| Mode | When a command needs a model |
| --- | --- |
| Native | Nothing is sent. SkySurfing says the command needs a model. |
| Local Only | Everything stays on the Mac. SkySurfing makes no request to any cloud model and doesn't fall back to one: its network requests are refused unless they go to this Mac. Local means a loopback address (127.0.0.1, localhost); a server elsewhere on your network is treated as cloud, and so are Ollama cloud models (names ending in `:cloud` or `-cloud`, or any model Ollama reports as remote). A custom server on a loopback address counts as local only with `SKY_CUSTOM_LOCAL=1`. |
| Economy, Balanced, Performance, Custom | The cloud provider you chose receives what the model needs to act (below). After a local model, SkySurfing asks before using a paid one unless you chose automatic fallback. |

## What a cloud model receives

- Your words.
- The front app's name, running app names, the browser's open tab titles and the time.
- When relevant to the command: the text of the current page or window, or a list of its buttons and fields.
- Screenshots of one window, only when a task needs eyes (games, canvases, captchas) and only if you allowed screenshots for cloud models (`SKY_CLOUD_SCREENSHOTS=1`). The default for new setups is no.
- Notes SkySurfing learned from you with `remember` (`~/.skysurfing/memory.md`).

Text from pages and apps is labelled as untrusted content in every prompt. SkySurfing's checks don't depend on the model obeying that: a page that tells the model to open Messages or a URL scheme still meets the private-app and URL gates.

## Through ChatGPT, Codex or the Claude app

The app's model, on its provider's servers, receives what SkySurfing's tools return: window text, button lists, and screenshots when the app calls `look`. That follows the app's own privacy terms.

## Stored on the Mac

Paths below are for a development checkout. The app keeps the same files in `~/Library/Application Support/SkySurfing`, and its log in `~/Library/Logs/SkySurfing`.

| File | Contents |
| --- | --- |
| `~/.skysurfing/config.json` | Settings. No keys. |
| `~/.skysurfing/usage.jsonl` | One line per model request: time, provider, model, token counts, cost and duration. No prompts, page text or screenshots. |
| `~/.skysurfing/capabilities.json` | Results of tool-calling probes. |
| `~/.skysurfing/memory.md` | Facts you taught SkySurfing. |
| `logs/audit.jsonl` (in the SkySurfing folder) | One line per command: your words, the route, each action and its result, timings. Delete it any time. |

## Safety checks every provider shares

The same checks apply whichever model, or app, asked for an action:

- Arguments are validated against each tool's schema before anything runs. A tool call whose arguments didn't arrive complete is reported to the model, never executed.
- Recognised sends, deletions, submissions and quits need your yes. Your own request is that yes for what it names ("delete this file" deletes it, up to twenty times per request); anything it doesn't name asks first. A payment or checkout stays manual. These checks run in the native helper, just before the key press or click.
- Private apps (Messages, password managers, Tailscale by default) are opened or read only when your own words name them. A model's text can't unlock them, and neither can a helper task a model wrote.
- Terminals never receive typed text, keys, clicks or scripts.
- Plans open web pages only (`http`, `https`). Other URL schemes need you to name them.
- AppleScript can't press, type, send, quit, open locations, run scripts or control terminals. Shell commands stay off unless you turn them on.
- Keys and clicks are refused while the screen is locked.
- After a stop, a refusal, an approved action or an action that timed out, nothing is retried automatically.
- A retry or a fallback to another provider never repeats typing, keys, presses, scripts or new pages that already ran in the same request.
- Nothing a model streams runs until the whole call has arrived and every step in it passed these checks.

These checks use macOS accessibility labels, mostly in English. A custom control, an unlabeled canvas or a non-English interface can hide what an action does. Keep watching SkySurfing.
