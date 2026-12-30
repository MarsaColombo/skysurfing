import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkedCall } from "../src/safety/safety.ts";
import { Agent } from "../src/brain/agent.ts";
import { fastPlan } from "../src/commands/fastpath.ts";
import { summarizeSteps } from "../src/core/trace.ts";
import type { Native, NativeReply } from "../src/mac/native.ts";
import type { Focus } from "../src/mac/focus.ts";

test("native policy and single-use approvals", { skip: process.platform !== "darwin" }, () => {
  const input = ["native/engine/ActionPolicy.swift", "test/action-policy.swift"].map(p => readFileSync(p, "utf8")).join("\n");
  assert.match(execFileSync("swift", ["-"], { input, encoding: "utf8" }), /approval lifecycle checks/);
});

test("emergency stop shortcut parsing and stop ordering", { skip: process.platform !== "darwin" }, () => {
  const input = ["native/engine/StopKey.swift", "test/stop-key.swift"].map(p => readFileSync(p, "utf8")).join("\n");
  assert.match(execFileSync("swift", ["-"], { input, encoding: "utf8" }), /stop key checks passed/);
});

test("a failing recogniser is reported once and not hammered", { skip: process.platform !== "darwin" }, () => {
  const input = ["native/engine/SpeechHealth.swift", "test/speech-health.swift"].map(p => readFileSync(p, "utf8")).join("\n");
  assert.match(execFileSync("swift", ["-"], { input, encoding: "utf8" }), /speech health checks passed/);
});

const yes = { id: 1, ok: true, ms: 3 } as const;
const ask = { id: 1, ok: false, ms: 2, safety: "confirm", question: "Send?", challenge: "once" } as const;
const stop = { id: 1, ok: false, ms: 2, safety: "blocked", error: "Payment actions are off." } as const;
const moved = { ...stop, error: "Target changed or approval expired." } as const;

test("fast keys and presses reuse only their own native challenge", async () => {
  for (const command of ["press enter", "click the send button", "quit calculator"]) {
    const { cmd, args = {} } = fastPlan(command)!.steps[0];
    const calls: unknown[] = [];
    const r = await checkedCall(async (name, params) => {
      calls.push([name, params]);
      return calls.length === 1 ? ask : yes;
    }, cmd, args, async () => "Yes.");
    assert.equal(r.safety, "approved");
    assert.deepEqual(calls, [[cmd, args], [cmd, { ...args, approval: "once" }]]);
  }
});

test("no, ambiguous replies, timeout and missing MCP confirmation cancel without retry", async () => {
  for (const answer of ["no", "yes but wait", "no answer within 60 s", "", undefined]) {
    const calls: string[] = [];
    const reply = await checkedCall(async cmd => {
      calls.push(cmd);
      return cmd === "cancel_approval" ? yes : ask;
    }, "key", { combo: "return" }, answer === undefined ? undefined : async () => answer);
    assert.equal(reply.safety, "blocked");
    assert.deepEqual(calls, ["key", "cancel_approval"]);
    assert.ok(!("challenge" in reply));
  }
});

test("safe actions and hard stops never prompt or retry", async () => {
  for (const response of [yes, stop]) {
    let calls = 0;
    const reply = await checkedCall(async () => { calls++; return response; }, "key", {}, async () => assert.fail());
    assert.equal(reply, response);
    assert.equal(calls, 1);
  }
});

function fakeAgent(responses: NativeReply[]) {
  const calls: string[] = [];
  const native = {
    hud() {},
    call(cmd: string, args: Record<string, unknown>) {
      return checkedCall(async name => {
        if (name === "present") return { id: 0, ok: true, ms: 0 };
        calls.push(name);
        const response = responses.shift();
        assert.ok(response, "unexpected dispatch");
        return response;
      }, cmd, args, async () => "yes");
    },
  };
  const agent = new Agent(native as unknown as Native, {} as Focus);
  agent.busy = true;
  agent.model = "claude-haiku-5-5";
  const tool = (name: string) => agent.tools().find(t => t.name === name)!.handler as (args: unknown) => Promise<unknown>;
  return { calls, agent, tool };
}

test("a screen that moved after the yes fails that step only: the next try is checked from the start", async () => {
  const { calls, agent, tool } = fakeAgent([ask, moved, yes, yes]);
  const args = { steps: [{ action: "press", ref: "a1" }, { action: "press", ref: "a2" }], done: true };
  await tool("do")(args);
  assert.equal(agent.stats.blocked, undefined);
  assert.deepEqual(calls, ["press", "press", "cancel_approval"], "the second press waits for the model to look again");
});

test("a hard stop after confirmation ends the batch and prevents another attempt", async () => {
  const { calls, agent, tool } = fakeAgent([ask, stop, yes]);
  const args = { steps: [{ action: "press", ref: "a1" }, { action: "press", ref: "a2" }], done: true };
  await tool("do")(args);
  await tool("do")(args);
  assert.equal(agent.stats.blocked, stop.error);
  assert.deepEqual(calls, ["press", "press", "cancel_approval"]);
  assert.equal(agent.stats.trace.steps[0].route, "haiku");
  assert.equal(agent.stats.actionsDoneAt, undefined);
});

test("click and type happen once when the following Enter is blocked", async () => {
  const { calls, agent, tool } = fakeAgent([{ ...yes, pid: 123 }, stop]);
  agent.shots.set("browser", { x: 0, y: 0, w: 400, h: 400, wx: 0, wy: 0, scale: 1 });
  await tool("click")({ app: "Browser", x: 1, y: 2, type: "draft", enter: true });
  assert.deepEqual(calls, ["mouse", "key"]);
  assert.deepEqual(agent.stats.trace.steps.map(s => s.action), ["click", "key"]);
  assert.equal(agent.stats.blocked, stop.error);
});

test("first execution failure survives fallback and out-of-order completion", () => {
  const step = { action: "press", target: "", ms: 10, ok: false };
  const trace = summarizeSteps([
    { ...step, at: 12, route: "sonnet", ok: true },
    { ...step, at: 9, route: "haiku" },
    { ...step, at: 4 },
  ], "deterministic");
  assert.deepEqual(trace.steps.map(s => s.route), ["deterministic", "haiku", "sonnet"]);
  assert.equal(trace.firstFailure?.route, "deterministic");
  assert.equal(summarizeSteps([{ ...step, at: 0, safety: "blocked" }], "haiku").firstFailure, undefined);
});

test("twelve everyday commands retain their original fast/model routing", () => {
  const fast = [
    "go to the wikipedia tab", "open the Rudyard Kipling link on this page", "scroll down",
    "in chrome go to example.com", "search the web for posts about OpenAI Skydive", "switch to chrome",
    "go back to the wikipedia tab", "command f for jungle on the page", "zoom out",
  ];
  const model = [
    "find the parts of this page about the 1967 Disney film and highlight them",
    "go to the github tab and tell me what the newest issue is about",
    "open a canvas and draw how a web request travels from a browser to a database",
  ];
  for (const command of fast) assert.ok(fastPlan(command), command);
  for (const command of model) assert.equal(fastPlan(command), null, command);
});

// Streamed steps are only previewed: nothing changes on the
// Mac until the complete tool call has arrived and every step in it has validated.
test("streamed steps are previewed, never dispatched, before the complete call arrives", async () => {
  const { calls, agent, tool } = fakeAgent([stop]);
  const steps = [{ action: "press", ref: "a1" }, { action: "press", ref: "a2" }];
  agent.preview = { buf: "", shown: 0 };
  agent["previewSteps"](JSON.stringify({ steps, done: true }));
  assert.deepEqual(calls, [], "a fully streamed call still waits for the tool call itself");
  await tool("do")({ steps, done: true });
  assert.deepEqual(calls, ["press"], "the first press is refused natively and the second never runs");
  assert.equal(agent.stats.trace.steps[0].safety, "blocked");
});
test("the Sonnet route rejects a scripted send before dispatch", async () => {
  const { calls, agent, tool } = fakeAgent([]);
  agent.model = "claude-sonnet-5-5";
  await tool("do")({ steps: [{ action: "applescript", source: 'tell application "Mail" to send draft' }], done: true });
  assert.deepEqual(calls, []);
  assert.equal(agent.stats.blocked, undefined, "refused, and the request goes on another way");
});

test("after stop, the Claude engine dispatches nothing: not the next step, not a streamed one", async () => {
  const { calls, agent, tool } = fakeAgent([yes, yes, yes]);
  agent.preview = { buf: "", shown: 0 };
  await agent.interrupt();
  agent["previewSteps"](JSON.stringify({ steps: [{ action: "open_app", name: "Mail" }], done: true }));
  const out = await tool("do")({ steps: [{ action: "open_app", name: "Mail" }, { action: "key", combo: "cmd+n" }], done: true }) as { content: { text: string }[] };
  assert.deepEqual(calls, []);
  assert.match(out.content[0].text, /Stopped by the user/);
  assert.equal(agent.stats.actionsDoneAt, undefined);
});
test("truncated, interrupted or repeated streams run nothing; a bad later step stops the whole batch", async () => {
  const { calls, agent, tool } = fakeAgent([yes, yes, yes]);
  const full = JSON.stringify({ steps: [{ action: "open_url", url: "https://example.com" }, { action: "key", combo: "cmd+t" }], done: true });
  agent.preview = { buf: "", shown: 0 };
  agent["previewSteps"](full.slice(0, 40)); // truncated mid-step
  agent["previewSteps"](full.slice(40, 60));
  agent["previewSteps"](full.slice(40, 60)); // a repeated delta: the buffer is now malformed
  assert.deepEqual(calls, [], "nothing runs from a stream, whole, broken or repeated");
  const missing = await tool("do")({ steps: [{ action: "open_url", url: "https://example.com" }, { action: "press" }], done: true }) as { content: { text: string }[] };
  assert.match(missing.content[0].text, /Step 2: press needs ref\. Nothing was run/);
  const refused = await tool("do")({ steps: [{ action: "open_url", url: "https://example.com" }, { action: "type", app: "Terminal", text: "ls" }], done: true }) as { content: { text: string }[] };
  assert.match(refused.content[0].text, /Step 2: SkySurfing never types/);
  assert.deepEqual(calls, [], "the valid first steps never ran");
  const next = fakeAgent([yes, yes]); // a new turn: after a block, the rest of a turn is refused by design
  await next.tool("do")({ steps: [{ action: "open_url", url: "https://example.com" }, { action: "key", combo: "cmd+t", app: "Safari" }], done: true });
  assert.deepEqual(next.calls, ["open_url", "key"], "a complete valid batch runs once, in order");
});
test("the Claude engine has the same terminal and URL gates as every other provider", async () => {
  for (const step of [{ action: "type", app: "Terminal", text: "ls" }, { action: "open_url", url: "shortcuts://run-shortcut?name=x" }]) {
    const { calls, agent, tool } = fakeAgent([]);
    await tool("do")({ steps: [step], done: true });
    assert.deepEqual(calls, []);
    assert.ok(agent.stats.blocked);
  }
});

test("a natural French yes approves, doubt or another action doesn't", async () => {
  const { spokenAnswer } = await import("../src/safety/safety.ts");
  const del = "Delete in Finder?";
  for (const a of ["Oui", " oui. ", "Ouais, supprime, je te confirme", "ouais supprime-le", "Supprime", "Vas-y", "je confirme", "D'accord, efface le fichier"])
    assert.deepEqual(spokenAnswer(a, del), { answer: "yes" }, a);
  assert.deepEqual(spokenAnswer("Ouais, supprime, je te confirme, et puis quitte la page", del), { answer: "yes", next: "quitte la page" });
  assert.deepEqual(spokenAnswer("oui ferme la page", "Close tab or window in Safari?"), { answer: "yes" });
  assert.deepEqual(spokenAnswer("Non", del), { answer: "no" });
  for (const a of ["oui mais non", "ne supprime pas", "oui supprime pas", "oui, envoie", "ok", "ouille", "Discord", "oui supprime le dossier Photos", "supprime ?",
    "oui supprime et ne ferme pas la page", "attends", "je confirme rien", ""]) assert.equal(spokenAnswer(a, del).answer, a, a);
  assert.equal(spokenAnswer("supprime", "Send or publish in Mail?").answer, "supprime");
});

test("with a question open, a whole request said with its name replaces it; an answer stays an answer", async () => {
  const { newRequest } = await import("../src/safety/safety.ts");
  const q = "Delete the conversation?";
  assert.equal(newRequest("ouvre Notes et écris la liste des courses", q), true);
  for (const a of ["oui", "oui supprime la conversation s'il te plaît", "non je veux pas que tu supprimes", "attends je regarde encore une fois", "", null]) assert.equal(newRequest(a, q), false, String(a));
});

test("what the request asks for isn't asked again; what it doesn't name, a no or a 'before' still is", async () => {
  const { saidSo, newRequest, spokenAnswer } = await import("../src/safety/safety.ts");
  const enter = "Press Enter (may send or submit) in Claude Admin?";
  for (const c of ["écris bonjour puis envoie le message", "demande-lui de résumer le projet", "dis à Claude de continuer", "demande-lui de développer et dis-moi ce qu'il répond"]) assert.equal(saidSo(c, enter), true, c);
  for (const c of ["écris bonjour dans Claude", "écris bonjour et dis-moi quand c'est fait", "écris le message mais ne l'envoie pas", "prépare la réponse sans envoyer", "demande-moi avant d'envoyer", "écris un brouillon et envoie-le moi"]) assert.equal(saidSo(c, enter), false, c);
  for (const c of ["écris bonjour dans la conversation et tu lances", "ouvre Claude Admin et crée-moi une nouvelle session sur les routines", "Et tu peux envoyer", "Non fais-le toi-même", "je veux que tu lui écrives que ça ne marche pas"]) assert.equal(saidSo(c, enter), true, c);
  assert.equal(saidSo("écris bonjour mais ne le lances pas", enter), false);
  assert.equal(spokenAnswer("C'est ça", enter).answer, "yes");
  const { correction } = await import("../src/safety/safety.ts");
  for (const c of ["Non du coup c'est/Remote Control", "non, écris plutôt bonsoir"]) assert.equal(correction(c), true, c);
  for (const c of ["non", "non laisse", "non c'est bon", "non je veux pas que tu écris", "non c'est pas ça", "oui c'est ça"]) assert.equal(correction(c), false, c);
  assert.equal(saidSo("quitte Safari", "Quit in Safari?"), true);
  assert.equal(saidSo("envoie le message", "Quit in Safari?"), false);
  assert.equal(saidSo("supprime la conversation", "Delete or remove in Claude?"), true);
  assert.equal(saidSo("ouvre la conversation", "Delete or remove in Claude?"), false);
  assert.equal(saidSo("envoie le message", "Activate unlabeled button in Claude?"), true);
  assert.equal(saidSo("mets la page en français", "Submit or confirm in Safari?"), true, "a button on the way to what was asked");
  assert.equal(saidSo("range les onglets", "Close tab or window in Safari?"), true);
  assert.equal(saidSo("change la langue mais demande-moi avant de valider", "Submit or confirm in Safari?"), false);
  assert.equal(saidSo("vas-y", "Send or publish in Mail?"), false);
  assert.equal(saidSo("vas-y", "Send or publish in Mail?", "réponds à Paul que c'est d'accord"), true, "go on with the request before");
  assert.equal(saidSo("vire ce fichier", "Delete in Finder?"), true);
  assert.equal(newRequest("dans Claude ouvre une session puis envoie le message et attends la réponse", enter), true);
});

test("after a fresh conversation starts, limits and model changes work again", async () => {
  const { Agent } = await import("../src/brain/agent.ts");
  const a = new Agent({} as never, {} as never) as unknown as { start(): void; rollover(): void; ready: Promise<unknown>; warming: boolean };
  a.start = () => {};
  a.rollover();
  await a.ready;
  assert.equal(a.warming, false);
});
