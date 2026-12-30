# Security

SkySurfing can hear you, read your screen and act on your Mac, so security reports come first.

## Report a problem

Please don't open a public issue. Use **Report a vulnerability** in the [Security tab](https://github.com/MarsaColombo/skysurfing/security) of this repository: only the maintainer sees it. Say what an attacker could do, the steps, and your macOS and SkySurfing versions. Never include a real key, password or private log.

You will get an answer as soon as possible, and credit in the changelog if you want it. This is a small project with no bounty.

## Supported versions

Only the latest version on `main` gets fixes.

## What counts

For example:

- Making SkySurfing act without the user asking, including through the text of a page, a document or a message.
- Getting past a refusal: payments, passwords, terminals, a locked screen, private apps.
- Reading an API key, the log or the microphone from another program.
- Data leaving the Mac in Local Only mode.

Known limits, listed in [docs/privacy.md](docs/privacy.md), are not vulnerabilities by themselves: speech can be misheard, a button without a label can hide its effect, and by default anyone near the microphone can speak to it until you teach it your voice.
