// What one request cost and did: calls, steps, tokens, money, and whether it may be tried again.
import type { CostSource } from "./providers/usage.ts";
import type { Step as AuditStep } from "../core/trace.ts";

export type StepTrace = AuditStep;
export type Trace = { calls: { at: number; ttft?: number; end?: number }[]; steps: StepTrace[]; looks: { tool: string; app: string; at: number; ms: number; chars?: number }[] };
export type TurnStats = {
  ttftMs?: number; firstActionAt?: number; actionsDoneAt?: number; modelCalls: number; steps: number;
  apiMs?: number; result?: string; costUsd?: number; ok: boolean; blocked?: string; trace: Trace; waitedForUserMs: number;
  helpers?: { app: string; model: string; ms: number; costUsd: number; looks: number; steps: number; ok: boolean }[]; // parallel helpers, their share included in costUsd
  provider?: string; model?: string; local?: boolean; costSource?: CostSource;
  tokens?: { input: number; output: number };
  invalidToolCalls?: number; // calls whose arguments failed validation; never executed
  retries?: number; // model requests repeated after a transport error (tool calls are never repeated)
  prepared?: boolean; // the first request was sent while the user was still talking
  cancelled?: boolean; // stopped by the user
  limit?: string; // a call, time or cost limit ended the task
  providerError?: { kind: string; message: string };
  approvedActions?: number; // consequential actions the user approved: no automatic retry or escalation after these
  uncertain?: boolean; // an action timed out, so it may or may not have happened: no automatic retry either
  recoveredToolCalls?: number; // complete calls a local model wrote as text, recovered and then validated like any other
  refusals?: number; // steps the shared policy refused before dispatch
  intent?: { used: boolean; reason?: string; steps?: { action: string; value: string }[]; outcome?: string }; // intent mode, for small local models
};
export const newStats = (): TurnStats => ({ modelCalls: 0, steps: 0, ok: true, waitedForUserMs: 0, trace: { calls: [], steps: [], looks: [] } });

// Repeating a request is safe only when nothing irreversible may already have happened.
export const safeToRetry = (s: TurnStats) => !s.blocked && !s.cancelled && !s.approvedActions && !s.uncertain;

// Two attempts at one request, as one audit row: every step and model call kept, costs added (unknown stays unknown).
export function merge(first: TurnStats, s: TurnStats, offset: number): TurnStats {
  return {
    ...s,
    trace: {
      steps: [...first.trace.steps, ...s.trace.steps.map((x) => ({ ...x, at: x.at + offset }))],
      looks: [...first.trace.looks, ...s.trace.looks.map((x) => ({ ...x, at: x.at + offset }))],
      calls: [...first.trace.calls, ...s.trace.calls.map((x) => ({ ...x, at: x.at + offset, end: x.end === undefined ? undefined : x.end + offset }))],
    },
    firstActionAt: first.firstActionAt ?? s.firstActionAt, ttftMs: first.ttftMs ?? s.ttftMs,
    costUsd: first.costUsd === undefined || s.costUsd === undefined ? undefined : first.costUsd + s.costUsd,
    costSource: first.costSource === s.costSource ? s.costSource : first.costUsd === undefined || s.costUsd === undefined ? "unknown" : s.costSource,
    tokens: { input: (first.tokens?.input ?? 0) + (s.tokens?.input ?? 0), output: (first.tokens?.output ?? 0) + (s.tokens?.output ?? 0) },
    modelCalls: s.modelCalls + first.modelCalls, steps: first.steps + s.steps, waitedForUserMs: s.waitedForUserMs + first.waitedForUserMs,
    invalidToolCalls: (first.invalidToolCalls ?? 0) + (s.invalidToolCalls ?? 0), retries: (first.retries ?? 0) + (s.retries ?? 0),
  };
}
