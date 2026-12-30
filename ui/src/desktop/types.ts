export type ViewName = "Home" | "Actions" | "Memory" | "Activity" | "Settings" | "Help"
export type Engine = "off" | "starting" | "ready" | "failed"
export type Granted = "granted" | "unasked" | "denied"
export type Permissions = { accessibility: Granted; microphone: Granted; speech: Granted; screen: Granted; apps?: Granted; files?: Granted; bluetooth?: Granted; appsLeft?: string }
export type PermissionKind = "accessibility" | "microphone" | "speech" | "apps" | "files" | "bluetooth" | "screen"
export type Mac = { whisperEngine: boolean; whisperModel: boolean; version: string; language: string; speech?: string[]; heardHere?: string[] }
export type Welcome = { done: boolean; step: string }
export type Values = Record<string, string>

export type Audit = {
  ts: string
  input: "voice" | "typed"
  text: string
  path: "fast" | "model" | "claude" | "none" | "ignored" | "stop"
  ok: boolean
  result?: string
  error?: string
  model?: string
  costUsd?: number
  t?: { actionsDoneMs?: number; afterStoppedMs?: number }
  steps?: { action: string; target: string; ms: number; ok: boolean; error?: string }[]
}

export type Provider = { id: string; label: string; local: boolean; keyRequired: boolean; keyUrl?: string; key: boolean; signedIn?: boolean; suggested?: { fast?: string; smart?: string; vision?: string } }
export type ClaudeAccount = { profile: string; name: string; connected: boolean; here: boolean }
// What src/desktop-api.ts answers to "state".
export type Backstage = {
  providers: Provider[]
  spending: { day: number; month: number; unknown: number }
  claude: { app: boolean; accounts: ClaudeAccount[] }
  chatgpt: { found: boolean; connected: boolean }
  ollama: { installed: boolean; running: boolean; models: { id: string; bytes?: number; vision: boolean; ok: boolean }[]; suggested?: string }
  voice: { ear: boolean; print: boolean }
}
// ... and to "kept": what the user named or taught, and what it learnt.
export type Kept = { phrases: Record<string, string>; memory: string; workspaces: { name: string; apps: string[] }[]; recipes: { name: string; steps: number }[] }
export type Listener = (name: string, data: Record<string, unknown>) => void
export type Answer = { ok: boolean; error?: string } & Record<string, unknown>
