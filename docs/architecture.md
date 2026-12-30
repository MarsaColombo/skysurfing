# SkySurfing architecture (v0.3.0)

SkySurfing should use intelligence only when intelligence is necessary. This document describes how a spoken or typed command reaches the Mac, and where models fit in.

## Two programs

SkySurfing.app is a Swift program: windows, microphone, hands and eyes on the Mac, permissions, and the last word on every action. It starts one Node program, the engine (`src/main.ts`), which understands requests and decides what to do. They talk over a private Unix socket.

| Folder | Role |
| --- | --- |
| `native/app/` | The app: settings window, menu bar, first run, Keychain, the socket, starting and restarting the engine. |
| `native/engine/` | One file per job: `Listener` (microphone), `Reading` and `ScreenMap` (what is on screen), `Mouse`, `Keyboard`, `Windows`, `Overlay` (the island), `ActionPolicy` and `ActionGuard` (final checks), `StopKey`. |
| `native/tools/` | Small speech programs run beside it. `native/ear/`: French transcription and voice recognition on the Mac. |
| `src/main.ts` | Wires everything: a sentence comes in, a request runs, the result is shown, spoken and logged. |
| `src/voice/` | From sound to a sentence, SkySurfing's name, its owner's voice, its answers. |
| `src/commands/` | What it does without a model: instant answers, the fast path, recipes, work started while you speak, outcome checks. |
| `src/brain/` | The models: routing, Claude, other providers, tools, budget. |
| `src/mac/` | The link to the native side, what is on the screen (`scene.ts`), Claude and ChatGPT connections. |
| `src/safety/` | Checks shared by every route: private apps, terminals, scripts, confirmations, Local Only. |
| `src/core/` | Settings, paths, the request record, the log. |
| `ui/src/` | The two pages: the settings window and the island. Built into `native/*.html`. |

## Request flow

```
voice / typed / MCP / shortcut
        │
        ▼
src/main.ts ── Level 0: deterministic fast path (fastpath.ts, no model, no network)
        │ no match, or a fast step failed
        ▼
src/brain/providers/router.ts ── pure function: mode, tier, capabilities, memory, privacy, budget, health
        │ ordered candidates + reason
        ▼
engine for the chosen provider
   ├─ Agent      (src/brain/agent.ts)       Claude through the Agent SDK, unchanged behaviour
   └─ LoopAgent  (src/brain/loop-agent.ts)  any Provider: Ollama, OpenAI-compatible, Anthropic Messages
        │ validated tool calls only
        ▼
shared tools (src/brain/tools.ts + Agent.tools()) ── zod validation, JS gates (private apps, terminals, scripts, URLs)
        │
        ▼
src/mac/native.ts → checkedCall() → skyd ActionPolicy + ApprovalGate (final gate, same for every provider)
```

## Modules

| Module | Responsibility |
| --- | --- |
| `src/brain/tools.ts` | Provider-neutral tool type, zod validation, JSON Schema export, adapters for the Agent SDK and MCP. |
| `src/brain/providers/types.ts` | `Provider` interface: models, health, streaming chat with tools, usage, cancellation through `AbortSignal`, timeouts. |
| `src/brain/providers/registry.ts` | Provider definitions: endpoints, key accounts, quirks, suggested models. |
| `src/brain/providers/ollama.ts` | Native Ollama API: discovery, `/api/show` capabilities, streaming tool calls, `keep_alive` unloading. |
| `src/brain/providers/openai-compatible.ts` | Chat Completions over SSE for OpenAI, Gemini, DeepSeek, OpenRouter, Groq, LM Studio and custom endpoints, with per-provider quirks. |
| `src/brain/providers/anthropic.ts` | Key validation, model listing, and a Messages API client for the loop engine and benchmarks. |
| `src/brain/providers/capabilities.ts` | Capability inspection, eligibility for agent use, memory-aware local recommendations. |
| `src/brain/providers/health.ts` | Circuit breaker. Two consecutive transport failures mark a provider unavailable for 30 seconds. |
| `src/brain/providers/usage.ts` | Verified price table, cost sources, usage ledger in `~/.skysurfing/usage.jsonl`, budgets. |
| `src/brain/providers/router.ts` | Deterministic routing by mode and tier. No model call. |
| `src/brain/providers/keys.ts` | Keychain storage per provider. Keys never go to logs, config files or child processes that don't need them. |
| `src/brain/loop-agent.ts` | Generic tool loop: bounded model calls, time and cost; validation; sequential execution; history; cancellation. |
| `src/brain/intelligence.ts` | Builds the router configuration from settings and owns one engine per provider. |
| `src/cli.ts` | `skysurfing providers`, `models`, `doctor`, `config`, `usage`, `keys`, `connect`. |
| `src/commands/fastrun.ts` | Runs a plan with no model in it (a fast-path command or a grounded intent): checks every step against the policy first, records each action in the task, checks outcomes. Shared by `main.ts`, intent mode and the benchmark. |
| `src/safety/policy.ts` | The checks every route shares, before dispatch: private apps, terminals, scripts, URL schemes, shell. One function, `checkStep()`, for the fast path, intent mode, both engines, helpers and MCP. |
| `src/core/task.ts` | One record per request, shared by every attempt, provider, engine and helper: origin, approved paid models, a declined fallback, stop, spend, every action and its status. Refuses a repeat of a changing action in a later attempt, and anything after an action with an unknown outcome. |
| `src/brain/orchestrate.ts` | One model request from the first routing decision to at most one fallback, carrying the task through. |
| `src/commands/verify.ts` | Outcome checks after acting, read from the Mac, and one outcome per request. |
| `src/commands/intent.ts` | Intent mode for small local models: constrained JSON steps, each grounded in the user's words. |
| `src/safety/netguard.ts` | Local Only: refuses any `fetch` that isn't to this Mac. |
| `src/core/settings.ts`, `src/mac/connect.ts` | Validated settings (keys refused); MCP connections for ChatGPT/Codex (`~/.codex/config.toml`) and the Claude app. |
| `native/engine/StopKey.swift` | The emergency stop shortcut and the stop clock that makes skyd drop actions received before a stop. |

## Routing levels

| Level | Used for | Model |
| --- | --- | --- |
| 0 | Commands `fastPlan()` recognises, side by side, windows back, canvas | None |
| 1 | Unfamiliar commands, intent, short multi-step plans | Fast tier |
| 2 | Planning, writing, summaries, multi-part work (`needsSmart()`) | Reasoning tier |
| 3 | Games, canvases, captchas, pictures | Vision tier, only where privacy settings allow screenshots |

The tier comes from keyword rules. No model classifies commands.

## Modes

| Mode | Candidates in order | Cloud use |
| --- | --- | --- |
| `native` | none | none |
| `local` | local tier model | never |
| `economy` | local, then the cheap cloud model | only with fallback set to `ask` (asks each time) or `auto` |
| `balanced` | local fast model for level 1 when it has verified tool calling and memory allows, cloud otherwise; cloud reasoning model for level 2 | primary for level 2 |
| `performance` | cloud tier model, local if the cloud is unavailable | primary |
| `custom` | the provider and model the user assigned to each tier, then the listed fallbacks | as assigned |

A local candidate that is skipped or fails never turns into a paid request silently. The router marks such a move `needsApproval`, and SkySurfing asks unless the user chose `auto`.

## Protections around the app

- The socket belongs to the user (0600, in a 0700 folder), and the app hangs up on any process other than the engine it started.
- Its windows load only the pages shipped with it: no navigation, and a content policy that refuses the network.
- The app is signed with the hardened runtime: another program can't load code into the one that holds the microphone and Accessibility permissions.
- API keys live in the Keychain and reach the engine through its environment, never through a file, an argument or a log. The Claude sign-in is the exception: Anthropic's tool keeps it in a folder of the app's own.
- `test/contracts.test.ts` checks the names that Swift, the pages and the engine must share.

## Safety invariants

1. Every provider's tool calls go through the same zod validation, the same JS gates and the same native gate.
2. A tool call executes only after its arguments are complete and valid, and a batch only after every step in it has passed the policy. Neither engine executes anything from a partial stream; the Claude engine only previews streamed steps on the island.
3. Approval belongs to the native helper. A model's `confirm` answer or a provider switch can't authorize an action.
4. No automatic retry or escalation after an approved consequential action, a blocked action, a stop, or a side effect with an uncertain outcome (a timeout, or the helper exiting mid-call). When a retry or fallback does run, the task record skips typing, keys, presses, scripts and new pages that already ran.
5. Model requests are retried at most once, and only for transport errors. Tool calls are never re-executed by a retry.
6. Text from pages and apps is data. Prompts say so, and the gates don't depend on the model obeying.
7. Stop cancels every running task: its engines, helpers, retries, fallbacks and the fast-path loop. No later dispatch from a stopped task.
8. A paid model is used for a task that started locally only with the user's yes, or `fallback=auto` for models they set up; a "no", silence or a stop ends escalation for that task.

## Small local models

Measured on qwen3:0.6b: with the full tool set (the nested `do` batch, snapshots, refs) it mostly returned nothing. Models under 4 GB now get one flat tool per action (`open_app`, `open_url`, `press_keys`, `type_text`, `click_named`) plus `switch_tab`, `find_text`, `read_page` and `apps`, a shorter system prompt, and no `confirm` tool (it answered "Confirm: yes" instead of acting; native checks still ask the user). Each flat tool calls the same `step()` as `do`, so the gates are identical.

When such a model writes a complete call as text (`<tool_call>{"name": …}</tool_call>`, or a bare name for a tool without arguments), the loop recovers it and validates it like any other call. Anything else that names a tool, and any action command answered without an action, ends as a failure rather than a false success.

## Stop

`stopAll()` in `main.ts` (voice, typed, or the `emergency_stop` event from skyd):

1. bumps the stop epoch, so a fast-path plan halts before its next step;
2. sends `halt` to skyd, which then drops any acting command it received earlier;
3. cancels every running task (`cancelAll()`), which aborts its model requests and makes every later action refuse;
4. answers a pending question "no";
5. interrupts every engine: Claude (`q.interrupt()`) and LoopAgent (aborts the HTTP request, including a retry pause), and each of their helpers;
6. writes a `stop` audit row.

Every tool dispatch goes through `traced()`, which refuses once the agent or its task is cancelled.
