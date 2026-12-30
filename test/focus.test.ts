import { test } from "node:test";
import assert from "node:assert/strict";
import { Focus } from "../src/mac/focus.ts";

// A fake desktop: tracks which app is in front and what was activated. No real keystrokes.
function desktop(front: string) {
  const calls: string[] = [];
  const native = {
    front,
    async call(cmd: string, args: Record<string, unknown> = {}) {
      calls.push(`${cmd}${args.name ? ` ${args.name}` : ""}`);
      if (cmd === "frontmost") return { id: 0, ok: true, ms: 0, name: native.front };
      if (cmd === "open_app") { native.front = String(args.name); return { id: 0, ok: true, ms: 0 }; }
      return { id: 0, ok: true, ms: 0 };
    },
  };
  return { native, calls };
}

test("keys go to the app you were using when SkySurfing's terminal is in front", async () => {
  const d = desktop("Google Chrome");
  const f = new Focus(d.native as never);
  await f.track(); // you were in Chrome
  d.native.front = "Terminal"; // then switched to the terminal running SkySurfing
  const r = await f.ensure();
  assert.deepEqual(r, { ok: true, switchedTo: "Google Chrome" });
  assert.equal(d.native.front, "Google Chrome");
});

test("nothing seen yet: the app just behind SkySurfing's window gets the keys", async () => {
  const d = desktop("SkySurfing"), call = d.native.call;
  d.native.call = async (cmd, args = {}) => ({ ...await call(cmd, args), ...(args.behind ? { behind: "Safari" } : {}) });
  assert.deepEqual(await new Focus(d.native as never).ensure(), { ok: true, switchedTo: "Safari" });
});

test("refuses rather than sending keys to the terminal when there is no other app", async () => {
  const d = desktop("Terminal");
  const f = new Focus(d.native as never);
  await f.track();
  const r = await f.ensure();
  assert.equal(r.ok, false);
  assert.ok(!d.calls.some((c) => c.startsWith("open_app")));
});

test("refuses to type into SkySurfing's own desktop window", async () => {
  const d = desktop("Google Chrome");
  const f = new Focus(d.native as never);
  await f.track();
  d.native.front = "SkySurfing";
  assert.equal(f.current("SkySurfing"), "Google Chrome");
  const r = await f.ensure();
  assert.deepEqual(r, { ok: true, switchedTo: "Google Chrome" });
});

test("leaves focus alone when a normal app is in front", async () => {
  const d = desktop("Opera GX");
  const f = new Focus(d.native as never);
  assert.deepEqual(await f.ensure(), { ok: true });
  assert.ok(!d.calls.some((c) => c.startsWith("open_app")));
});

test("an app slow to come forward is waited for, and one that never does is refused", async () => {
  for (const [late, ok] of [[60, true], [Infinity, false]] as const) {
    const d = desktop("Google Chrome");
    const f = new Focus(d.native as never);
    await f.track();
    d.native.front = "Terminal";
    const call = d.native.call.bind(d.native);
    d.native.call = async (cmd, args = {}) => {
      if (cmd !== "open_app") return call(cmd, args);
      if (late < Infinity) setTimeout(() => { d.native.front = String(args.name); }, late);
      return { id: 0, ok: true, ms: 0 };
    };
    const t = performance.now(), r = await f.ensure();
    assert.equal(r.ok, ok);
    assert.ok(performance.now() - t < (ok ? 200 : 700));
  }
});
