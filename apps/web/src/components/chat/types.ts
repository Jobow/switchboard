export type RouteChoice = "auto" | "ollama" | "unsloth" | "cloud";
export type ProfileChoice = "chat" | "code" | "concise";

export type ChatRole = "user" | "assistant";

export type MessageAttachment = {
  id?: string;
  filename: string;
};

export type ContextExplain = {
  tokens_used?: number;
  budget?: number;
  reply_reserved?: number;
  dropped_turns?: number;
  summary_included?: boolean;
  docs_included?: number;
  docs_truncated?: number;
  draft_pinned?: boolean;
  target?: string;
  attachment_ids?: string[];
};

export type RouteExplain = {
  chosen?: string;
  score?: number;
  threshold?: number;
  reasons?: string[];
  escalation_skipped?: string | null;
  fallback?: boolean;
  fallback_reason?: string | null;
  failed_side?: string | null;
  context?: ContextExplain;
};

export type MessageMeta = {
  route?: string;
  model?: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  latency_ms?: number;
  profile?: string;
  fallback?: boolean;
  failed_side?: string | null;
  attachments?: MessageAttachment[];
  /** User asked for a downloadable document on this turn. */
  document?: boolean;
  /** Export type chosen for a document turn. */
  document_format?: "md" | "pdf" | "docx" | "html" | "txt";
  explain?: RouteExplain;
  tokens_estimated?: boolean;
  /** Cap used for this reply; used to detect cut-short replies. */
  max_completion_tokens?: number;
};

export type StreamPhase =
  | "routing"
  | "queued"
  | "thinking"
  | "generating"
  | "writing";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  thinking?: string;
  phase?: StreamPhase;
  /** Server heartbeat while waiting on local first token (ms). */
  waitMs?: number;
  meta?: MessageMeta;
  error?: string;
  streaming?: boolean;
  startedAt?: number;
};

export type ThreadSummary = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  route?: string;
  summary_text?: string;
  summary_up_to_seq?: number;
};

export type StatusPayload = {
  auth_enabled: boolean;
  local_backend: string;
  local_first: boolean;
  ollama: { up: boolean; model: string; models: string[]; detail: string };
  unsloth?: { up: boolean; model: string; detail: string };
  profiles?: Record<
    string,
    { temperature: number; max_completion_tokens: number }
  >;
  cloud: {
    up: boolean;
    model: string;
    configured: boolean;
    detail: string;
  };
  uploads?: { max_bytes?: number };
};

export type UserUsageRow = {
  user_id: string;
  username: string;
  requests: number;
  successes: number;
  errors: number;
  error_rate: number;
  local: number;
  cloud: number;
  prompt_tokens: number;
  completion_tokens: number;
  latency_p50_ms: number | null;
};

export type MetricsPayload = {
  requests: number;
  successes: number;
  errors: number;
  error_rate: number;
  local?: number;
  cloud?: number;
  other?: number;
  local_pct: number;
  cloud_pct: number;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  local_latency_p50_ms?: number | null;
  local_latency_p95_ms?: number | null;
  cloud_latency_p50_ms?: number | null;
  cloud_latency_p95_ms?: number | null;
  by_route: Record<string, number>;
  by_user?: UserUsageRow[];
  prompt_tokens?: number;
  completion_tokens?: number;
  local_prompt_tokens?: number;
  local_completion_tokens?: number;
  cloud_prompt_tokens?: number;
  cloud_completion_tokens?: number;
  auto_local?: number;
  auto_cloud?: number;
  forced_cloud?: number;
  force_cloud?: number;
  fallback_error?: number;
  fallback_ttft?: number;
  cloud_skipped?: number;
  auto_score_under?: number;
  auto_score_hit?: number;
  auto_no_signals?: number;
  by_reason?: Record<string, number>;
  pricing_currency?: string;
  cloud_input_per_million?: number;
  cloud_output_per_million?: number;
  local_input_per_million?: number;
  local_output_per_million?: number;
  local_billed_usd?: number;
  cloud_billed_usd?: number;
  kept_local_usd?: number;
  cost_estimated?: boolean;
  scope?: string;
};
