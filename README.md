<p align="center"><img src="native/brand/logo.svg" width="128" alt="SkySurfing logo: a white ball on a surfboard, on a cloud"></p>
<h1 align="center">SkySurfing</h1>
<p align="center"><strong>You talk, your Mac does it.</strong><br>An open source voice agent for macOS, in the language you speak.</p>
<p align="center">
  <a href="https://github.com/MarsaColombo/skysurfing/actions/workflows/ci.yml"><img src="https://github.com/MarsaColombo/skysurfing/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-1460b9" alt="License: GPL-3.0"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B%20·%20Apple%20Silicon-1460b9" alt="macOS 14 or later, Apple Silicon">
</p>
<p align="center"><a href="README.fr.md">Français</a> · <a href="docs/actions.md">What it can do</a> · <a href="docs/privacy.md">Privacy</a> · <a href="CONTRIBUTING.md">Contribute</a></p>

![The SkySurfing window: hold Right Option and talk, or type what you want](docs/images/home.png)

Say "Sky, open Safari" and it's open. SkySurfing opens, searches, tidies and writes for you, in any app.

- **Everyday orders need no AI.** Apps, windows, tabs, sound, files, timers: understood on your Mac, free, with nothing sent to a model.
- **Longer requests use the model you pick.** Sign in to Claude from the app, with no key to copy, use a local model (Ollama, LM Studio), or bring a key (OpenAI, Gemini, DeepSeek, OpenRouter, Groq).
- **It listens in every language macOS can hear.** Instant, free orders are in French and English; in the others, your model understands them.
- **It uses the Mac like you do.** It reads windows as text through macOS Accessibility and presses things by name. Screenshots are a last resort.
- **You can take it back.** Say "undo" for the last action, or "stop" to end everything.
- **You set the limits.** A spending cap per order, day and month. It never pays, never types a password and never acts on a locked screen.

> [!NOTE]
> SkySurfing is young (0.3) and there is no ready-made download yet: one command builds it from source.

## Install

You need an Apple Silicon Mac on macOS 14 or later. In Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/MarsaColombo/skysurfing/main/scripts/install-app.sh | bash
```

It builds the app in a few minutes, puts it in `/Applications` and opens it. If Apple's command line tools are missing, it opens their installer and tells you to run it again. Nothing else to install: the script fetches its own Node.js, checks it, and removes it at the end. Run the same command to update. From a copy of the project, run `bash scripts/install-app.sh`.

A short welcome then sets up permissions, your voice, the microphone and the model. It tries each one for real, and offers the fix when something is wrong: a refused permission, a silent microphone, a Claude account with no credit.

<details>
<summary>Keep macOS permissions between updates</summary>

The installer makes a certificate for your Mac, once, so that macOS sees every update as the same app. It stays in `~/Library/Application Support/SkySurfing/signing`: anyone who can read that folder could sign an app that inherits SkySurfing's permissions, so don't share it. If you have an Apple certificate, use it instead:

```sh
git config --global skysurfing.sign "<identifier>"   # list them: security find-identity -v -p codesigning
```
</details>

<details>
<summary>Better French transcription</summary>

By default SkySurfing uses Apple's speech recognition. A more accurate French ear needs models you download separately: see [native/ear](native/ear/README.md).
</details>

## Try it

Hold Right Option and talk, or say "Sky" first.

| Say | What happens |
| --- | --- |
| "Open Safari" | Safari comes to the front |
| "Put Safari on the left and Notes on the right" | Two windows side by side |
| "Show me all my apps" | Every app, as in Launchpad |
| "Undo" | The last action is reversed, when it can be |
| "Summarize this page in three sentences" | The model you chose reads the page and answers |

All of it, with an example for each action: [docs/actions.md](docs/actions.md).

![The page that lists everything SkySurfing can do](docs/images/actions.png)

## Privacy

Everyday orders send nothing to a model. When you use an online model, SkySurfing sends your words and what the task needs: the open app, tab titles, the text of the page. Keys stay in the macOS Keychain. The log stays on your Mac. There is no SkySurfing account and no telemetry.

Speech is recognized on the Mac when macOS has an on-device model for your language; otherwise Apple's recognizer can send audio to Apple. Details: [docs/privacy.md](docs/privacy.md).

## Safety

What you ask for is done without asking again, including deleting and sending. SkySurfing asks first when it is about to delete, send or quit something your words didn't mention. Payments are always left to you.

It can mishear, and an unlabeled button can hide what it does, so keep an eye on the screen. To stop everything, say "stop" or press `Ctrl+Option+Esc`. Found a hole? See [SECURITY.md](SECURITY.md).

## Documentation

| Page | What's in it |
| --- | --- |
| [Actions](docs/actions.md) | Everything it can do, and what it won't |
| [Models](docs/providers.md) | Local models, API keys, routing, costs |
| [Settings](docs/settings.md) | Every setting and its default |
| [Troubleshooting](docs/troubleshooting.md) | When something doesn't work |
| [Architecture](docs/architecture.md) | How a sentence becomes an action |
| [Extending](docs/extending.md) | Add actions without touching the core |

## Contribute

Bug reports, ideas and code are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md): it shows how to run the project without an API key.

## License

[GPL-3.0](LICENSE), with the additional permission and notices in [NOTICE.md](NOTICE.md). You can use, change and share SkySurfing, even commercially; if you distribute a modified version, its source must stay open under the same license. The name and logo are not part of the license.

The built app contains Anthropic's Claude program, whose redistribution rights belong to Anthropic. Share the source, not the built app, unless you have checked those terms.
