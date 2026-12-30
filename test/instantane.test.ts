// Answering in one exchange, acting while Claude writes, asking before the sentence is over. Each check counts what
// reached the native side: nothing twice, nothing that matters early, nothing at all before a prepared request is confirmed.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
process.env.SKY_USAGE_LEDGER = "off";
process.env.SKY_KEYCHAIN = "off";
process.env.SKY_RETRY_DELAY_MS = "0";
delete process.env.SKY_EARLY; // on by default
const { LoopAgent } = await import("../src/brain/loop-agent.ts");
const { closes } = await import("../src/brain/loop-agent.ts");
const { textAreas } = await import("../src/brain/agent.ts");
const { Task } = await import("../src/core/task.ts");
const { AnthropicProvider, thinkingFor } = await import("../src/brain/providers/anthropic.ts");
const { ProviderError } = await import("../src/brain/providers/types.ts");
const { resetHealth } = await import("../src/brain/providers/health.ts");
const { readLedger, reserved } = await import("../src/brain/providers/usage.ts");
import type { ChatRequest, ChatResult, Provider } from "../src/brain/providers/types.ts";
import type { Native, Reply } from "../src/mac/native.ts";
import type { Focus } from "../src/mac/focus.ts";

const pause = (ms = 15) => new Promise((r) => setTimeout(r, ms));
type Script = (req: ChatRequest) => Promise<Partial<ChatResult>>;
function claude(steps: Script[]) {
  const seen: ChatRequest[] = [];
  const p: Provider = {
    id: "anthropic", label: "Claude", local: false, configured: () => true, health: async () => ({ ok: true, ms: 0 }), listModels: async () => [],
    async chat(req) {
      seen.push({ ...req, messages: structuredClone(req.messages) });
      const s = steps.shift();
      if (!s) throw new Error("unexpected model call");
      const cancelled = new Promise<never>((_, no) => req.signal?.addEventListener("abort", () => no(new ProviderError("cancelled", "Cancelled")), { once: true }));
      return { text: "", toolCalls: [], invalidToolCalls: [], usage: { inputTokens: 100, outputTokens: 10 }, ms: 1, ...await Promise.race([s(req), cancelled]) };
    },
  };
  return { p, seen };
}
type S = Record<string, unknown>;
// Writes a do call step by step, as Claude does, letting `during` look between the steps.
const writes = (steps: S[], rest: S = { done: true }, during?: (n: number) => void | Promise<void>, id = "t1"): Script => async (req) => {
  req.onToolStart?.(id, "do");
  req.onToolDelta?.('{"steps":[');
  for (const [i, s] of steps.entries()) { req.onToolDelta?.((i ? "," : "") + JSON.stringify(s)); await pause(); await during?.(i + 1); }
  req.onToolDelta?.("]}");
  req.onToolStop?.();
  return { toolCalls: [{ id, name: "do", arguments: { steps, ...rest } }] };
};
function mac(reply: (cmd: string, a: S) => Partial<Reply> = () => ({})) {
  const calls: string[] = [];
  const native = { hud() {}, async call(cmd: string, a: S = {}) { if (cmd !== "present") calls.push(`${cmd} ${a.name ?? a.url ?? a.combo ?? a.ref ?? a.text ?? ""}`.trim()); return { id: 1, ok: true, ms: 1, ...reply(cmd, a) } as Reply; } };
  return { native: native as unknown as Native, calls };
}
const focus = { ensure: async () => ({ ok: true }), current: () => "Safari" } as unknown as Focus;
const agent = (p: Provider, native: Native) => new LoopAgent(native, focus, { provider: p, models: { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" } });
const URL1 = { action: "open_url", url: "https://example.com/a" }, URL2 = { action: "open_url", url: "https://example.com/b" };
const TYPE = { action: "type", text: "bonjour" };
beforeEach(() => resetHealth());

test("one exchange: the reply written with the call is used when everything worked", async () => {
  const m = mac(), { p, seen } = claude([writes([URL1], { done: true, say: "C'est ouvert." })]);
  const s = await agent(p, m.native).send("ouvre la page a");
  assert.equal(s.ok, true); assert.equal(s.result, "C'est ouvert."); assert.equal(s.modelCalls, 1);
  assert.deepEqual(m.calls, ["open_url https://example.com/a"]);
  assert.ok(JSON.stringify(seen[0].tools!.find((t) => t.name === "do")).includes('"say"'));
});

test("one exchange: a failed step never shows the ready-made reply; Claude gets the result", async () => {
  const m = mac((cmd) => cmd === "type" ? { ok: false, error: "no field" } : {});
  const { p, seen } = claude([writes([URL1, TYPE], { done: true, say: "Tout est fait." }), async () => ({ text: "Je n'ai pas trouvé le champ." })]);
  const s = await agent(p, m.native).send("ouvre la page a et écris bonjour");
  assert.equal(s.result, "Je n'ai pas trouvé le champ."); assert.equal(s.modelCalls, 2);
  assert.match(String(seen[1].messages.at(-1)!.content), /no field/);
});

test("closes: only a finished call with nothing left to read ends the turn", () => {
  const out = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });
  assert.equal(closes("do", { say: "ok", done: true }, out([{ ok: true }])), true);
  assert.equal(closes("do", { say: "ok", done: false }, out([{ ok: true }])), false);
  assert.equal(closes("do", { say: "ok", done: true }, out([{ ok: true, result: "42" }])), false);
  assert.equal(closes("do", { say: "ok", done: true }, out([{ ok: true, skipped: "already" }])), false);
  assert.equal(closes("do", { say: " ", done: true }, out([{ ok: true }])), false);
  assert.equal(closes("tile", { say: "ok" }, out({ ok: false })), false);
  assert.equal(closes("read_page", { say: "ok" }, out({ ok: true })), false);
});

test("while Claude writes: pages open at once, typing waits for the whole call, nothing runs twice", async () => {
  const m = mac(), at: string[][] = [];
  const { p } = claude([writes([URL1, TYPE, URL2], { done: true, say: "Voilà." }, () => { at.push([...m.calls]); })]);
  await agent(p, m.native).send("ouvre a, écris bonjour, ouvre b");
  assert.deepEqual(at[0], ["open_url https://example.com/a"]);
  assert.deepEqual(at[2], ["open_url https://example.com/a"], "nothing after the typing step starts early");
  assert.deepEqual(m.calls, ["open_url https://example.com/a", "type bonjour", "open_url https://example.com/b"]);
});

test("while Claude writes: keys, presses, scripts and field text never start early", async () => {
  for (const s of [{ action: "key", combo: "cmd+w" }, { action: "press", ref: "b1" }, { action: "applescript", source: "beep" }, { action: "set_value", ref: "a1", text: "x" }]) {
    const m = mac(); let early = 0;
    const { p } = claude([writes([s, URL1], { done: true, say: "ok" }, () => { early = Math.max(early, m.calls.length); })]);
    await agent(p, m.native).send("fais ça");
    assert.equal(early, 0, s.action);
  }
});

test("while Claude writes: a bad later step stops the rest, and Claude is told what already ran", async () => {
  const m = mac(), { p, seen } = claude([writes([URL1, { action: "type" }], { done: true, say: "Fait." }), async () => ({ text: "Il manque le texte." })]);
  const s = await agent(p, m.native).send("ouvre a et écris");
  assert.deepEqual(m.calls, ["open_url https://example.com/a"]);
  assert.match(String(seen[1].messages.at(-1)!.content), /Already run: step 1 open_url ok/);
  assert.equal(s.result, "Il manque le texte.");
});

test("while Claude writes: connection lost after an early page, the retry does not open it again", async () => {
  const m = mac();
  const lost: Script = async (req) => { await writes([URL1])(req); throw new ProviderError("network", "reset"); };
  const { p, seen } = claude([lost, writes([URL1, TYPE], { done: true }, undefined, "t2"), async () => ({ text: "Fait." })]);
  const s = await agent(p, m.native).send("ouvre a et écris bonjour");
  assert.deepEqual(m.calls, ["open_url https://example.com/a", "type bonjour"]);
  assert.match(JSON.stringify(seen[1].messages.at(-1)), /Already done, don't repeat: open_url/);
  assert.equal(s.ok, true);
});

test("while Claude writes: an unreadable call says what ran; a second call in the reply never starts early", async () => {
  const m = mac();
  const cut: Script = async (req) => { await writes([URL1])(req); return { invalidToolCalls: [{ id: "t1", name: "do", raw: "{", error: "arguments cut off" }] }; };
  const { p, seen } = claude([cut, async () => ({ text: "ok" })]);
  await agent(p, m.native).send("ouvre a");
  assert.match(String(seen[1].messages.at(-1)!.content), /Already done, don't repeat: open_url https:\/\/example.com\/a \(ok\)/);

  const n = mac(); let before = -1;
  const two: Script = async (req) => {
    const a = await writes([{ action: "key", combo: "cmd+t" }])(req);
    const b = await writes([URL1], { done: true }, undefined, "t2")(req);
    before = n.calls.length;
    return { toolCalls: [...a.toolCalls!, ...b.toolCalls!] };
  };
  const c = claude([two, async () => ({ text: "ok" })]);
  await agent(c.p, n.native).send("nouvel onglet puis a");
  assert.equal(before, 0);
  assert.deepEqual(n.calls, ["key cmd+t", "open_url https://example.com/a"]);
});

test("while Claude writes: nothing starts before the user has finished talking, nor after a stop", async () => {
  const m = mac(); let free = () => {};
  const t = new Task("ouvre a et b"); t.settled = () => new Promise<void>((r) => { free = r; });
  const { p } = claude([writes([URL1, URL2], { done: true, say: "ok" }, () => { assert.deepEqual(m.calls, []); })]);
  const turn = agent(p, m.native).send("ouvre a et b", {}, false, false, undefined, t);
  await pause(60); t.cancel(); free();
  const s = await turn;
  assert.deepEqual(m.calls, []); assert.equal(s.cancelled, true);
});

// The four orders missed on the paid bench (c06 twice, c07, k09), with the calls Claude really made: on or off, it is
// sent the same words after the same actions. What it then chose to do was its own doing, not the early steps'.
test("early steps change nothing Claude sees: the missed orders of the bench, replayed", async () => {
  const A = { action: "open_url", url: "https://www.amazon.fr/s?k=iPhone+18", app: "Safari" }, F = { action: "open_url", url: "https://www.fnac.com/SearchResult/ResultList.aspx?Search=iPhone+18", app: "Safari" };
  const read = (id: string): Script => async () => ({ toolCalls: [{ id, name: "read_page", arguments: { app: "Safari" } }] }), end: Script = async () => ({ text: "Amazon est moins cher." });
  const orders: Record<string, () => Script[]> = {
    c06: () => [writes([A, F], { done: false }), read("t2"), writes([A], { done: false }, undefined, "t3"), read("t4"), end],
    c07: () => [writes([{ action: "open_url", url: "https://fr.wikipedia.org/wiki/B%C3%A9nin", app: "Safari" }, { action: "wait", ms: 1 }, { action: "applescript", source: 'tell application "System Events" to key code 121' }], { done: true, say: "Voilà." })],
    k09: () => [async () => ({ toolCalls: [{ id: "t1", name: "apps", arguments: {} }] }), async () => ({ text: "Que veux-tu que je dise à Claude ?" })],
  };
  for (const [id, script] of Object.entries(orders)) {
    const got = [];
    for (const on of ["1", "0"]) {
      process.env.SKY_EARLY = on;
      const m = mac((cmd) => cmd === "text" ? { app: "Safari", window: "x", text: "959 €" } : {}), { p, seen } = claude(script());
      const s = await agent(p, m.native).send("compare les prix");
      got.push({ asked: seen.map((r) => r.messages), calls: m.calls, ok: s.ok, result: s.result });
    }
    delete process.env.SKY_EARLY;
    if (id === "c07") { assert.equal(got[0].ok, false); assert.equal(got[0].calls.length, 1); assert.equal(got[1].calls.length, 0); got[0].calls = []; for (const g of got) g.asked = g.asked.slice(0, 1); } // refused either way; early, the page is already open
    assert.deepEqual(got[0], got[1], id);
  }
});

test("SKY_EARLY=0 and SKY_ONESHOT=0 give the old behaviour back", async () => {
  process.env.SKY_EARLY = "0"; process.env.SKY_ONESHOT = "0";
  try {
    const m = mac(); let early = 0;
    const { p, seen } = claude([writes([URL1], { done: true, say: "x" }, () => { early = m.calls.length; }), async () => ({ text: "Ouvert." })]);
    const s = await agent(p, m.native).send("ouvre a");
    assert.equal(early, 0); assert.equal(s.modelCalls, 2); assert.equal(s.result, "Ouvert.");
    assert.ok(!JSON.stringify(seen[0].tools).includes('"say"'));
  } finally { delete process.env.SKY_EARLY; delete process.env.SKY_ONESHOT; }
});

test("prepared: nothing acts before the words are confirmed, then it is used once, without a second request", async () => {
  const m = mac(), { p, seen } = claude([writes([URL1], { done: true, say: "Ouvert." })]);
  const a = agent(p, m.native);
  assert.equal(await a.prepare("Ouvre la page a", { currentApp: "Safari" }), true);
  assert.equal(await a.prepare("ouvre la page a.", { currentApp: "Safari" }), true, "same words: the same request");
  await pause(80);
  assert.deepEqual(m.calls, []);
  const s = await a.send("ouvre la page a.", { currentApp: "Safari" });
  assert.deepEqual(m.calls, ["open_url https://example.com/a"]);
  assert.equal(seen.length, 1); assert.equal(s.prepared, true); assert.equal(s.modelCalls, 1); assert.equal(s.result, "Ouvert.");
});

test("prepared: other words, another app, a stop or a discard throw it away, and its cost is counted", async () => {
  const cases: [string, S, boolean][] = [["ouvre la page a et ferme tout", { currentApp: "Safari" }, false], ["ouvre la page a", { currentApp: "Notes" }, false], ["ouvre la page a", { currentApp: "Safari" }, true]];
  for (const [words, ctx, stop] of cases) {
    const m = mac(), before = readLedger().length;
    const { p, seen } = claude([writes([URL2], { done: true, say: "faux" }), async () => ({ text: "Réponse." })]);
    const a = agent(p, m.native);
    await a.prepare("ouvre la page a", { currentApp: "Safari" });
    await pause(50);
    if (stop) await a.interrupt();
    const s = await a.send(words, ctx);
    assert.deepEqual(m.calls, []); assert.equal(seen.length, 2); assert.equal(s.prepared, undefined);
    const thrown = readLedger().slice(before).filter((e) => e.tier === "prepared");
    assert.equal(thrown.length, 1); assert.ok(thrown[0].usd! > 0);
  }
});

test("prepared: a stop after confirmation cancels it like any other request", async () => {
  const m = mac(), { p } = claude([async () => { await pause(5000); return {}; }]);
  const a = agent(p, m.native);
  await a.prepare("ouvre a");
  const turn = a.send("ouvre a"); await pause(); await a.interrupt();
  assert.equal((await turn).cancelled, true); assert.deepEqual(m.calls, []);
});

test("message field: found by SkySurfing in one step; two fields are never guessed", async () => {
  const tree = (n: number) => Array.from({ length: n }, (_, i) => `  [cl${i + 1}] TextArea "Message"`).join("\n") + "\nmenus: File";
  assert.deepEqual(textAreas(tree(2)), ["cl1", "cl2"]);
  for (const n of [1, 2]) {
    const m = mac((cmd) => cmd === "snapshot" ? { tree: tree(n) } : {});
    const steps = [{ action: "set_value", ref: "message", app: "Claude", text: "salut" }, { action: "key", combo: "return", app: "Claude" }];
    const { p } = claude([writes(steps, { done: true, say: "Envoyé." }), async () => ({ text: "Deux champs." })]);
    await agent(p, m.native).send("dis salut à Claude et envoie");
    assert.deepEqual(m.calls.filter((c) => !/^(snapshot|field)/.test(c)), n === 1 ? ["set_value cl1", "key return"] : []);
  }
});

test("a new Claude session: written in the new field as soon as it is there, or not at all", async () => {
  const steps = [{ action: "key", combo: "cmd+n", app: "Claude Admin" }, { action: "set_value", ref: "message", app: "Claude Admin", text: "salut" }, { action: "key", combo: "return", app: "Claude Admin" }];
  for (const there of [true, false]) {
    const asked: S[] = [], m = mac((cmd, a) => { if (cmd !== "field") return {}; asked.push(a); return there ? { ref: "n1" } : { ok: false, error: "the new session's field didn't appear" }; });
    const { p } = claude([writes(steps, { done: true, say: "Envoyé." }), async () => ({ text: "Raté." })]);
    const s = await agent(p, m.native).send("nouvelle session dans Claude Admin, dis salut");
    assert.equal(asked[0].new, true); assert.equal(asked[0].wait, 4000);
    assert.deepEqual(m.calls.filter((c) => !c.startsWith("field")), there ? ["key cmd+n", "set_value n1", "key return"] : ["key cmd+n"]);
    assert.equal(s.result, there ? "Envoyé." : "Raté.");
  }
});

test("press by name: waited for, exact and only one, otherwise nothing is pressed; private apps stay closed", async () => {
  const press = (app?: string) => [{ action: "press", name: "Nouveau  document", app }];
  for (const [tree, want] of [['[b1] Button "Nouveau document"\n[b2] Button "Nouveau document vide"\n[b3] StaticText "Nouveau document"', "press b1"], ['[b1] Button "Nouveau document"\n[b2] Link "nouveau document"', ""]]) {
    let looks = 0; const m = mac((cmd) => cmd === "snapshot" ? { tree: ++looks < 3 && want ? "" : tree } : {});
    const { p, seen } = claude([writes(press("Notes"), { done: true, say: "ok" }), async () => ({ text: "Deux boutons." })]);
    await agent(p, m.native).send("clique sur Nouveau document");
    assert.equal(m.calls.filter((c) => c.startsWith("press")).join(), want); assert.equal(seen.length, want ? 1 : 2);
  }
  for (const app of ["Messages", "Terminal", undefined]) {
    const m = mac(), { p } = claude([writes(press(app), { done: true, say: "ok" }), async () => ({ text: "Non." })]);
    await agent(p, m.native).send("clique sur Nouveau document"); assert.deepEqual(m.calls, [], String(app));
  }
});

test("the connection opened while the user speaks is the one the request uses; asked again and again, it is opened once", async () => {
  let sockets = 0; const seen: string[] = [];
  const srv = createServer((q, res) => { seen.push(q.url!); if (q.method === "GET") { res.end('{"data":[]}'); return; }
    res.writeHead(200, { "content-type": "text/event-stream" }); for (const e of [{ type: "message_start", message: { usage: {} } }, { type: "message_delta", delta: { stop_reason: "end_turn" } }]) res.write(`data: ${JSON.stringify(e)}\n\n`); res.end(); });
  srv.on("connection", () => sockets++);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const p = new AnthropicProvider({ baseUrl: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, key: "sk-ant-test-12345678" });
    for (let i = 0; i < 5; i++) p.connect();
    await pause(80); await p.chat({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "x" }] });
    assert.equal(sockets, 1); assert.deepEqual(seen, ["/v1/models?limit=1", "/v1/messages"]);
  } finally { srv.closeAllConnections(); srv.close(); }
});

// The cases below were each found by a review that made them fail.
test("review: the message field obeys the private app and terminal rules, and nothing is written after a stop", async () => {
  for (const app of ["Messages", "Terminal"]) {
    const m = mac((cmd) => cmd === "snapshot" ? { tree: `[a1] TextArea "x"` } : {});
    const { p } = claude([writes([{ action: "set_value", ref: "message", app, text: "x" }], { done: true, say: "ok" }), async () => ({ text: "Non." })]);
    await agent(p, m.native).send("résume cette page");
    assert.deepEqual(m.calls, [], app);
  }
  const t = new Task("écris x"), m = mac((cmd) => { if (cmd === "snapshot") { t.cancel(); return { tree: `[a1] TextArea "x"` }; } return {}; });
  const { p } = claude([writes([{ action: "set_value", ref: "message", app: "Claude", text: "x" }])]);
  await agent(p, m.native).send("écris x", {}, false, false, undefined, t);
  assert.ok(!m.calls.some((c) => c.startsWith("set_value")));
});

test("review: Claude sends the whole batch again after a bad or unreadable call: the page still opens once", async () => {
  const unreadable: Script = async (req) => { await writes([URL1])(req); return { invalidToolCalls: [{ id: "t1", name: "do", raw: "{", error: "cut" }] }; };
  for (const first of [writes([URL1, { action: "type" }]), unreadable]) {
    const m = mac(), { p, seen } = claude([first, writes([URL1, TYPE], { done: true, say: "Fait trop tôt." }, undefined, "t2"), async () => ({ text: "Fait." })]);
    const s = await agent(p, m.native).send("ouvre a et écris bonjour");
    assert.deepEqual(m.calls, ["open_url https://example.com/a", "type bonjour"]); assert.equal(s.result, "Fait.");
    assert.match(String(seen[2].messages.at(-1)!.content), /not opened again/, "Claude is told, no ready-made reply is shown");
  }
});

test("review: a page wanted again after a failed call, or in another browser, is still opened", async () => {
  const lost: Script = async (req) => { await writes([URL1, URL2])(req); return { invalidToolCalls: [{ id: "t1", name: "do", raw: "{", error: "cut" }] }; };
  const m = mac(), { p } = claude([lost, writes([{ ...URL1, app: "Google Chrome" }], { done: true, say: "Fait." }, undefined, "t2")]);
  await agent(p, m.native).send("ouvre a, b, puis a dans Chrome");
  assert.equal(m.calls.length, 3);
  const n = mac(), q = claude([lost, writes([URL1], { done: true, say: "non" }, undefined, "t2"), writes([URL1], { done: true, say: "Revenu sur a." }, undefined, "t3")]);
  const s = await agent(q.p, n.native).send("ouvre a, b, puis a");
  assert.equal(n.calls.length, 3); assert.equal(s.result, "Revenu sur a.");
});

test("review: marks drawn by an unreadable call are not credited to the next one", async () => {
  const items = (...t: string[]) => t.map((x) => ({ type: "write", x: 1, y: 1, text: x }));
  let drawn = 0; const m = mac((cmd, a) => { if (cmd === "draw") drawn += (a.items as unknown[]).length; return {}; });
  const { p } = claude([async (req) => { req.onToolStart?.("d1", "draw"); req.onToolDelta?.(JSON.stringify({ items: items("a", "b") })); req.onToolStop?.();
    return { invalidToolCalls: [{ id: "d1", name: "draw", raw: "{", error: "cut" }], toolCalls: [{ id: "d2", name: "draw", arguments: { items: items("c", "d"), say: "Dessiné." } }] }; }, async () => ({ text: "ok" })]);
  const a = new LoopAgent(m.native, focus, { provider: p, models: { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" } });
  await a.send("dessine", {}, true);
  assert.equal(drawn, 4);
});

test("review: a replaced turn whose step hangs neither types into the new one nor disturbs its early page", async () => {
  let hang = true;
  const m = mac(); const call = m.native.call.bind(m.native);
  m.native.call = (async (cmd: string, a: S) => { const r = await call(cmd, a as never); if (cmd === "open_app" && hang) { hang = false; await pause(3200); } return r; }) as never;
  const { p } = claude([writes([{ action: "key", combo: "cmd+t" }, { action: "open_app", name: "Safari" }, { action: "type", text: "vieux" }]),
    writes([URL1, { action: "type", text: "neuf" }], { done: true, say: "Fait." }, async () => { await pause(200); }, "t2")]);
  const a = agent(p, m.native), old = a.send("ancien ordre"); await pause(100);
  const s = await a.send("nouvel ordre"); await old;
  assert.equal(s.result, "Fait."); assert.equal(a.busy, false);
  assert.deepEqual(m.calls.filter((c) => !/open_app|cmd/.test(c)), ["open_url https://example.com/a", "type neuf"]);
});

test("review: a refused reply after an early page is part done, never Done; a lost reply runs nothing still waiting", async () => {
  const m = mac(), { p } = claude([async (req) => { await writes([URL1])(req); return { finishReason: "refusal" }; }]);
  const s = await agent(p, m.native).send("ouvre a et écris");
  assert.equal(s.ok, false); assert.equal(s.providerError?.kind, "partial");
  const n = mac(); const call = n.native.call.bind(n.native);
  n.native.call = (async (c: string, a: S) => { await pause(100); return call(c, a as never); }) as never;
  const q = claude([async (req) => { await writes([URL1, URL2])(req); throw new ProviderError("bad_request", "x"); }]);
  await agent(q.p, n.native).send("ouvre a et b"); await pause(250);
  assert.deepEqual(n.calls, ["open_url https://example.com/a"]);
});

test("review: prepared on another page is not used; stopped requests are paid for; nothing stays reserved", async () => {
  const page = (text: string) => ({ currentApp: "Safari", page: { id: 0, ok: true, ms: 0, text } as Reply });
  const m = mac(), { p, seen } = claude([async () => ({ text: "Prix : 10" }), async () => ({ text: "Prix : 99" })]);
  const a = agent(p, m.native);
  await a.prepare("quel prix", page("10"));
  assert.equal((await a.send("quel prix", page("99"))).result, "Prix : 99"); assert.equal(seen.length, 2);

  const before = readLedger().length, c = claude([async () => { await pause(3000); return {}; }]), b = agent(c.p, m.native);
  const turn = b.send("quel prix"); await pause(); await b.interrupt(); await turn;
  assert.ok(readLedger()[before].usd! > 0);

  process.env.SKY_MAX_MODEL_CALLS = "0"; // a limit ends the turn before the prepared request is used
  const d = agent(claude([async () => { await pause(3000); return {}; }]).p, m.native);
  await d.prepare("ouvre a"); assert.ok(reserved() > 0);
  const s = await d.send("ouvre a"); delete process.env.SKY_MAX_MODEL_CALLS;
  assert.ok(s.limit); assert.ok(Math.abs(reserved()) < 1e-12);
});

test("review: a box drawn around nothing doesn't end the turn, and only the latest sentence is prepared", async () => {
  assert.equal(closes("highlight", { say: "Je l'ai entouré" }, { content: [{ type: "text", text: '{"ok":true,"boxes":0}' }] }), false);
  const { p, seen } = claude([async () => ({ text: "ok" })]), a = agent(p, mac().native);
  assert.deepEqual(await Promise.all([a.prepare("ouvre"), a.prepare("ouvre safari")]), [false, true]);
  assert.equal(seen.length, 1); assert.match(String(seen[0].messages.at(-1)!.content), /^ouvre safari/); a.discard();
});

test("a pause after the last step is skipped, one between two steps is kept", async () => {
  const m = mac(), { p } = claude([writes([URL1, { action: "wait", ms: 120 }, URL2, { action: "wait", ms: 3000 }], { done: true, say: "ok" })]);
  const t = performance.now(), s = await agent(p, m.native).send("ouvre a puis b"), ms = performance.now() - t;
  assert.ok(ms > 120 && ms < 1000, String(ms)); assert.equal(m.calls.length, 2); assert.equal(s.modelCalls, 1);
});

test("prepared: capitals, punctuation, politeness and what a second recogniser heard alike don't count, other words do", async () => {
  const cases: [string, string | undefined, number][] = [["Compare les  prix, s'il te plaît.", undefined, 1], ["compare les prix", "Euh, compare les prix", 1],
    ["compare les prix demain", undefined, 2], ["compare les prix", "compare les pris", 2], ["compare les 1.5", undefined, 2]];
  for (const [said, live, sent] of cases) {
    const { p, seen } = claude([async () => ({ text: "un" }), async () => ({ text: "deux" })]), a = agent(p, mac().native);
    await a.prepare("compare les prix", { spoken: {} });
    const s = await a.send(said, { spoken: { live } });
    assert.equal(seen.length, sent, `${said} / ${live}`); assert.equal(s.result, sent === 1 ? "un" : "deux");
    if (live && sent === 2) assert.match(String(seen[1].messages.at(-1)!.content), /recognisers heard: "compare les pris"/);
    assert.match(String(seen[0].messages.at(-1)!.content), /Spoken, French and English mixed/, "asked in advance with the same instructions");
  }
});

test("thinking and effort are sent in the form each model accepts", () => {
  assert.deepEqual(thinkingFor("claude-haiku-5-5"), { output_config: { effort: "low" }, thinking: { type: "disabled" } });
  assert.deepEqual(thinkingFor("claude-sonnet-5-5", "medium"), { output_config: { effort: "medium" }, thinking: { type: "between_tools" } });
  assert.deepEqual(thinkingFor("claude-sonnet-5-6"), { output_config: { effort: "low" } });
  assert.deepEqual(thinkingFor("claude-haiku-4-5"), {});
});

test("a reply cut on the way is an error, never half a call", async () => {
  const srv = createServer((_q, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const o of [{ type: "message_start", message: { usage: { input_tokens: 9 } } }, { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t", name: "do", input: {} } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{}" } }]) res.write(`data: ${JSON.stringify(o)}\n\n`);
    res.end();
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const p = new AnthropicProvider({ baseUrl: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, key: "sk-ant-test-12345678" });
    await assert.rejects(p.chat({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "x" }] }), /cut off/);
  } finally { srv.closeAllConnections(); srv.close(); }
});

test("a prepared request is dropped when any part of the context changed, even a field it doesn't know", async () => {
  const heard = (live: string) => ({ currentApp: "Safari", spoken: { live } }) as { currentApp: string };
  for (const [live, sent] of [["ouvre a", 1], ["ouvre ah", 2]] as const) {
    const { p, seen } = claude([async () => ({ text: "un" }), async () => ({ text: "deux" })]), a = agent(p, mac().native);
    await a.prepare("ouvre a", heard("ouvre a"));
    await a.send("ouvre a", heard(live));
    assert.equal(seen.length, sent);
  }
});
