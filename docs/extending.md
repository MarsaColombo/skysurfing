# Extending SkySurfing

SkySurfing's core is complete on its own. New actions can live outside it, in a folder named `extensions/` at the root, which Git ignores here.

```ts
// extensions/index.ts
import type { Action } from "../src/mac/base.ts";

export const actions: Record<string, Action> = {
  invoice_today: {
    about: "query: a client; opens today's invoice", // what the model reads to choose it
    needs: ["query"],                                // arguments it can't work without
    asks: /invoice|facture/i,                        // words that already say yes; anything else asks first
    run: async (a, c) => {
      const r = await c.native.call("open_url", { url: `https://example.com/invoices?client=${encodeURIComponent(a.query!)}` });
      return r.ok ? { ok: true, say: `Here is ${a.query}'s invoice.` } : { ok: false, error: "The page didn't open." };
    },
  },
};
```

- Actions reach the models, the ChatGPT and Claude connections, and the audit log like the built-in ones.
- A built-in action can't be replaced: on the same name, the built-in one wins.
- `scripts/install-app.sh` and `scripts/build-app.sh` copy the folder into the app before signing it.
- The folder is code, with the same powers as SkySurfing. It is read only beside `src/`, never from a user's own folder, and an error in it stops the engine from starting.
- `test/extension.test.ts` checks this contract.

## Keep it in its own repository

```sh
git clone <your repository> extensions
```

The open repository never contains it, and an update of the core is a plain `git pull`.

## What the license means for an extension

An extension you keep to yourself has no obligation. If you distribute SkySurfing together with your extension, the GPL covers the whole, so the extension's source must be offered under the GPL too. Only the copyright holder can offer SkySurfing under other terms: open an issue to ask.
