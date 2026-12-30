# Contributing to SkySurfing

Thank you for helping. Issues and pull requests are welcome in English or French.

## Report a bug or suggest an idea

Open an [issue](https://github.com/MarsaColombo/skysurfing/issues/new/choose). For a bug, what helps most is the sentence you said, what happened, and what you expected. The log contains your own words: read it before pasting any of it.

A security problem goes through [SECURITY.md](SECURITY.md), never a public issue.

## Run it from source

You need an Apple Silicon Mac, macOS 14 or later, Node.js 24.2 or later and Apple's command line tools.

```sh
npm ci
npm run build:native
npm run text -- --no-agent   # type orders instead of speaking; no model, no key
```

That last command really acts on your Mac. Put `SKY_DRY=1` in front of it to see what it would do.

| To | Run |
| --- | --- |
| Check types and run the tests | `npm run check` |
| See the window in a browser, with made-up data | `cd ui && npm ci && npx vite`, then open `/desktop.html?lang=en` |
| Rebuild the pages the app ships | `npm run build:ui` |
| Rebuild the action and settings pages | `node scripts/actions-doc.ts && node scripts/reglages-doc.ts` |
| Diagnose an installation | `npm run skysurfing -- doctor` |
| Look for a key left in the files | `node scripts/scan-secrets.js` |

The tests need no API key, send no paid request and don't depend on the apps you have. Run them with `npm test`, which names the ones they expect. The scripts in `bench/` call real models and cost money.

## Find your way

[docs/architecture.md](docs/architecture.md) explains how a sentence becomes an action. In short: `native/` is the app, microphone and hands (Swift); `src/` understands and decides (TypeScript, run directly by Node, no build step); `ui/` is the window and the island (React).

## Send a pull request

1. For anything bigger than a small fix, open an issue first so we agree on the direction.
2. Keep it to one subject, and add a test that fails without your change.
3. Run `npm run check`.
4. Say in the pull request how you tried it on a real Mac.

A few rules keep the project healthy:

- An order that can be understood without a model should be.
- Every action goes through the checks in `src/safety/` and `native/engine/ActionPolicy.swift`. Never add a path around them.
- Prefer what macOS, Node or an existing function already does to a new dependency.
- Anything the user sees or hears exists in French and in English.
- The look follows [DESIGN.md](DESIGN.md).
- Never use real people's sentences, names or logs in tests.

## Contributor agreement

SkySurfing is GPL-3.0, and its author may also offer it under other terms, such as a paid edition. For that to stay possible, each contributor accepts the short [contributor agreement](CLA.md) by ticking its box in the pull request. You keep the copyright on your work.

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
