// Claude's Messages API: checking keys, listing models, health, and the client the direct Claude engine
// (src/brain/loop-agent.ts) runs on. Set for short waits: prompt caching, tool input streamed as it is written, low effort.
// Measured in docs/fr/latence-claude.md.
import { readArgs } from "../stream.ts";
import { PROVIDERS } from "./registry.ts";
import { readKey } from "./keys.ts";
import { accessToken, signedIn } from "./claude-login.ts";
import { exchange, getJson, ProviderError, type ChatMessage, type ChatRequest, type ChatResult, type Health, type ModelInfo, type Provider, type ToolCall, type InvalidToolCall, type Usage } from "./types.ts";

const VERSION = "2023-06-01";

export class AnthropicProvider implements Provider {
  id = "anthropic" as const;
  label = "Claude";
  local = false;
  private overrides: { baseUrl?: string; key?: string };
  constructor(overrides: { baseUrl?: string; key?: string } = {}) { this.overrides = overrides; }
  get base() { return this.overrides.baseUrl ?? PROVIDERS.anthropic.baseUrl(); }
  private key() { return this.overrides.key ?? readKey("anthropic"); }
  // Signed in from SkySurfing (claude-login.ts): that is the account the user picked for it, so it wins over a key.
  private login() { return !this.overrides.key && signedIn(); }
  configured() { return this.login() || !!this.key(); }
  private async headers(): Promise<Record<string, string>> {
    const who: Record<string, string> = this.login() ? { authorization: `Bearer ${await accessToken()}` } : { "x-api-key": this.key() ?? "" };
    return { "content-type": "application/json", "anthropic-version": VERSION, ...who };
  }

  async health(signal?: AbortSignal): Promise<Health> {
    const t = performance.now();
    if (!this.configured()) return { ok: false, ms: 0, reason: "not signed in, and no API key" };
    try { await getJson(`${this.base}/v1/models?limit=1`, { headers: await this.headers(), timeoutMs: 6000, signal }); return { ok: true, ms: Math.round(performance.now() - t) }; }
    catch (err) { return { ok: false, ms: Math.round(performance.now() - t), reason: (err as Error).message }; }
  }

  // Node closes a silent connection after 4 s, and opening one costs about 85 ms (docs/fr/latence-claude.md). Called while
  // the user speaks, it is ready when the sentence ends. Listing models is free.
  private opened = -Infinity;
  connect() {
    if (!this.configured() || performance.now() - this.opened < 3000) return;
    this.opened = performance.now();
    void this.health();
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const r = await getJson<{ data?: { id: string; display_name?: string }[] }>(`${this.base}/v1/models?limit=100`, { headers: await this.headers(), timeoutMs: 8000, signal });
    // Every Claude model in the Messages API supports tool use and image input (https://docs.claude.com/en/docs/build-with-claude/tool-use/overview).
    return (r.data ?? []).map((m) => ({ provider: "anthropic", id: m.id, label: m.display_name, local: false, capabilities: { tools: true, vision: true } }));
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const t0 = performance.now();
    if (!this.configured()) throw new ProviderError("auth", "Claude: not connected. Sign in from Settings, Brain, or add a key with: skysurfing keys set anthropic");
    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const cache = process.env.SKY_CLAUDE_CACHE !== "off" ? { cache_control: { type: "ephemeral" } } : {};
    const messages = toAnthropic(req.messages);
    // Tools come before the system prompt in the cached prefix, so one mark covers both. In a longer exchange a second
    // mark saves paying again for the page or screen it already sent.
    if (req.messages.some((m) => m.role === "tool")) Object.assign((messages.at(-1)!.content as Record<string, unknown>[]).at(-1)!, cache);
    const body: Record<string, unknown> = { model: req.model, max_tokens: req.maxTokens ?? 2048, stream: true, messages, ...thinkingFor(req.model, req.reasoning) };
    if (system) body.system = [{ type: "text", text: system, ...cache }];
    const eager = process.env.SKY_EAGER !== "0" ? { eager_input_streaming: true } : {};
    if (req.tools?.length) body.tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters, ...eager }));
    if (req.temperature !== undefined) body.temperature = req.temperature;
    let text = "", ttftMs: number | undefined, finishReason: string | undefined;
    const usage: Usage = {};
    const blocks = new Map<number, Block>();
    const ex = await exchange(`${this.base}/v1/messages`, { method: "POST", headers: await this.headers(), body: JSON.stringify(body), signal: req.signal, timeoutMs: req.timeoutMs ?? 120000, idleMs: 60000 });
    for await (const line of ex.lines()) {
      if (!line.startsWith("data:")) continue;
      let ev: Record<string, any>;
      try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (ev.type === "error") throw new ProviderError(/^(overloaded|api)_error$/.test(ev.error?.type) ? "server" : "bad_request", `Claude: ${ev.error?.message ?? "stream error"}`);
      if (ev.type === "message_start") {
        const u = ev.message?.usage ?? {};
        usage.inputTokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        usage.cachedInputTokens = u.cache_read_input_tokens ?? 0;
        usage.cacheWriteTokens = u.cache_creation_input_tokens ?? 0;
        req.onUsage?.({ ...usage });
      } else if (ev.type === "content_block_start") {
        if (ttftMs === undefined) { ttftMs = Math.round(performance.now() - t0); req.onFirstToken?.(ttftMs); }
        blocks.set(ev.index, { raw: { ...ev.content_block }, json: "" });
        if (ev.content_block.type === "tool_use") req.onToolStart?.(ev.content_block.id, ev.content_block.name);
      } else if (ev.type === "content_block_delta") {
        const b = blocks.get(ev.index), d = ev.delta;
        if (d.type === "text_delta") { text += d.text; if (b) b.raw.text = String(b.raw.text ?? "") + d.text; req.onText?.(d.text); }
        else if (d.type === "input_json_delta" && b) { b.json += d.partial_json; req.onToolDelta?.(d.partial_json); }
        else if (d.type === "thinking_delta" && b) b.raw.thinking = String(b.raw.thinking ?? "") + d.thinking;
        else if (d.type === "signature_delta" && b) b.raw.signature = d.signature;
      } else if (ev.type === "content_block_stop") {
        if (blocks.get(ev.index)?.raw.type === "tool_use") req.onToolStop?.();
      } else if (ev.type === "message_delta") {
        if (ev.usage?.output_tokens !== undefined) usage.outputTokens = ev.usage.output_tokens;
        if (ev.delta?.stop_reason) finishReason = ev.delta.stop_reason;
      }
    }
    // Without its stop reason the reply was cut on the way: nothing in it can be trusted to be whole.
    if (!finishReason) throw new ProviderError("network", "Claude: the reply was cut off");
    const toolCalls: ToolCall[] = [], invalid: InvalidToolCall[] = [], raw: Record<string, unknown>[] = [];
    for (const [, b] of [...blocks.entries()].sort((a, b) => a[0] - b[0])) {
      if (b.raw.type !== "tool_use") { if (b.raw.type !== "text" || b.raw.text) raw.push(b.raw); continue; }
      const id = String(b.raw.id ?? `toolu_${toolCalls.length}`), name = String(b.raw.name ?? "");
      if (finishReason === "refusal") continue; // a refused reply's calls are never run
      try {
        const args = b.json.trim() ? readArgs(b.json) : {};
        if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("not an object");
        toolCalls.push({ id, name, arguments: args });
        raw.push({ type: "tool_use", id, name, input: args });
      } catch { invalid.push({ id, name, raw: b.json.slice(0, 300), error: finishReason === "max_tokens" ? "arguments cut off (output limit reached)" : "arguments are not valid JSON" }); }
    }
    // Thinking must travel back unchanged with the message it belongs to.
    const extra = raw.some((b) => /thinking/.test(String(b.type))) ? { blocks: raw } : undefined;
    return { text: text.trim(), toolCalls, invalidToolCalls: invalid, extra, usage, finishReason, ttftMs, ms: Math.round(performance.now() - t0) };
  }
}

type Block = { raw: Record<string, unknown>; json: string };

// Thinking and effort, in the form each model accepts (checked 29 December 2026): Haiku 5.5 can switch thinking off,
// Sonnet 5.5 only down to "between_tools", the 5.6 models not at all. Older models get neither field.
export function thinkingFor(model: string, reasoning?: ChatRequest["reasoning"]): Record<string, unknown> {
  if (!/^claude-(haiku|sonnet|opus|fable)-5/.test(model)) return {};
  const effort = process.env.SKY_CLAUDE_EFFORT || (reasoning && reasoning !== "off" ? reasoning : "low");
  const off = process.env.SKY_CLAUDE_THINKING !== "on" && /^(low|medium|high)$/.test(effort);
  const type = !off ? undefined : /^claude-haiku-5/.test(model) ? "disabled" : model === "claude-sonnet-5-5" ? "between_tools" : undefined;
  return { output_config: { effort }, ...(type ? { thinking: { type } } : {}) };
}

// Anthropic wants tool results as user content blocks and consecutive same-role messages merged.
function toAnthropic(messages: ChatMessage[]): Record<string, unknown>[] {
  const out: { role: "user" | "assistant"; content: Record<string, unknown>[] }[] = [];
  const push = (role: "user" | "assistant", blocks: Record<string, unknown>[]) => {
    const last = out.at(-1);
    if (!blocks.length) return; // a reply with only an unreadable call: the API refuses an empty message
    if (last && last.role === role) last.content.push(...blocks); else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "user") push("user", typeof m.content === "string" ? [{ type: "text", text: m.content }]
      : m.content.map((p) => p.type === "text" ? { type: "text", text: p.text } : { type: "image", source: { type: "base64", media_type: p.mimeType, data: p.data } }));
    else if (m.role === "assistant" && m.extra?.blocks) push("assistant", [...m.extra.blocks as Record<string, unknown>[]]);
    else if (m.role === "assistant") push("assistant", [...(m.content ? [{ type: "text", text: m.content }] : []),
      ...(m.toolCalls ?? []).map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.arguments }))]);
    else push("user", [{ type: "tool_result", tool_use_id: m.toolCallId, content: m.content }]);
  }
  return out;
}
