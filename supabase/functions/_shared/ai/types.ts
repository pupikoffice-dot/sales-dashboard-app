// Shared AI types: one shape for every provider, so the chat code never depends on a provider.
// Pure TypeScript (no Deno APIs) so the web app's tests can import it.

export type ProviderKind = 'anthropic' | 'gemini' | 'openai_compatible'
export type ModelRole = 'retrieval' | 'analysis' | 'router' | 'voice' | 'speech'
/** Roles priced per minute of audio, not per token: voice input and spoken answers. */
export const isAudioRole = (r: string): boolean => r === 'voice' || r === 'speech'

export interface ProviderRow {
  id: string
  label: string
  kind: ProviderKind
  base_url: string
  key_secret_name: string
  data_in_china: boolean
  enabled: boolean
}

export interface ModelRow {
  id: number
  provider_id: string
  model: string
  label: string
  role: ModelRole
  enabled: boolean
  is_default: boolean
  price_in_per_m: number | null
  price_out_per_m: number | null
  price_per_minute?: number | null         // voice role: USD per minute of audio
  max_tokens: number
  options: Record<string, unknown>
  fallback_order: number
}

/** A tool the model may call. `parameters` is a JSON Schema object. */
export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ToolCall { id: string; name: string; input: Record<string, unknown> }
export interface ToolResult { id: string; name: string; content: string; isError?: boolean }

/** The provider's own assistant message, replayed unchanged to the same model (keeps thinking blocks / signatures). */
export interface RawTurn { kind: ProviderKind; model: string; data: unknown }

export type ChatTurn =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: RawTurn }
  | { role: 'tool'; results: ToolResult[] }

export interface ModelRequest {
  system: string
  turns: ChatTurn[]
  tools?: ToolDef[]
  maxTokens?: number
}

export type StopReason = 'end' | 'tool' | 'max_tokens' | 'refusal' | 'other'

export interface Usage { tokensIn: number; tokensOut: number }

export interface ModelResponse {
  text: string
  toolCalls: ToolCall[]
  stop: StopReason
  usage: Usage
  raw: RawTurn
}

/** What an adapter needs to send one request. */
export interface HttpRequest { url: string; init: { method: 'POST'; headers: Record<string, string>; body: string } }

export class AiError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly retryable = false) {
    super(message)
    this.name = 'AiError'
  }
}
