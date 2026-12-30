// One line per request in the log: what was heard, what was done, how long it took. Your words: readable by you only.
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { Trace } from "../brain/turn.ts";
import type { Outcome } from "../commands/verify.ts";
import type { Hearing } from "../voice/listen.ts";
import { AUDIT_LOG } from "./paths.ts";
import type { Task } from "./task.ts";
import { summarizeSteps, type Step } from "./trace.ts";

export const LOG = process.env.SKY_LOG ?? AUDIT_LOG; // a checkout: its logs folder; the app: ~/Library/Logs/SkySurfing

// path: fast (no model), model (any provider), none, ignored, stop.
export type Audit = {
  session: string; ts: string; input: "voice" | "typed" | "shortcut"; text: string; hearing?: Hearing; path: "fast" | "model" | "none" | "ignored" | "stop"; ok: boolean; result?: string; error?: string;
  provider?: string; local?: boolean; route?: { mode: string; tier: string; level: number; skipped?: string[]; note?: string; attempts: { provider: string; model: string; tier: string; ok: boolean; why?: string }[] };
  tokens?: { input: number; output: number }; costSource?: string; invalidToolCalls?: number; retries?: number; cancelled?: boolean; limit?: string; providerError?: { kind: string; message: string };
  task?: ReturnType<typeof taskRecord>; outcome?: Outcome;
  fastTried?: { label: string; error?: string }; merged?: string; superseded?: boolean;
  frontApp?: string; namedApp?: string; model?: string; smart?: boolean; costUsd?: number; waitedForYouMs?: number; preRead?: { app: string; chars: number; ms: number; ok: boolean };
  speech?: { spokeMs: number; endpointMs: number };
  t: { routeMs: number; snapshotWaitMs?: number; snapshot?: string; ttftMs?: number; firstActionMs?: number; actionsDoneMs: number; replyMs?: number; afterStoppedMs: number };
  modelCalls?: number; steps: Step[]; ahead?: { done: number; prepared: number; dropped: number; used?: boolean }; // while the sentence was being said
  looks?: Trace["looks"]; calls?: Trace["calls"]; helpers?: { app: string; model: string; ms: number; costUsd: number; looks: number; steps: number; ok: boolean }[];
};

export function taskRecord(t: Task) {
  return { id: t.id, attempts: t.attempts.map((a) => ({ id: a.id, provider: a.provider, model: a.model, tier: a.tier })), startedLocal: t.startedLocal, declined: t.declined || undefined,
    cancelled: t.cancelled || undefined, actions: t.actions.map((a) => ({ id: a.id, action: a.action, target: a.target.slice(0, 60), status: a.status, approval: a.approval, verification: a.verification })) };
}

export function record(a: Audit) {
  const row = { ...a, ...summarizeSteps(a.steps, a.path === "fast" ? "deterministic" : a.model ?? a.path) };
  mkdirSync(path.dirname(LOG), { recursive: true });
  appendFileSync(LOG, JSON.stringify(row) + "\n", { mode: 0o600 });
  return row;
}
