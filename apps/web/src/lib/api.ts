const API_BASE =
  process.env.NEXT_PUBLIC_SWITCHBOARD_API?.replace(/\/$/, "") || "/api/switchboard";

export type ProfileChoice = "chat" | "code" | "concise";
export type RouteChoice = "auto" | "ollama" | "unsloth" | "cloud";

export type UserRole = "admin" | "operator" | "user";

export type AccountUser = {
  id: string;
  username: string;
  role?: UserRole | string;
  is_active?: boolean;
  created_at?: string;
  last_login_at?: string | null;
  session_count?: number;
};

export type { UserUsageRow } from "@/components/chat/types";

export type AuditRow = {
  logged_at?: string;
  event?: string;
  username?: string;
  user_id?: string;
  route?: string;
  requested_route?: string;
  model?: string;
  success?: boolean;
  latency_ms?: number;
  error?: string;
  prompt?: string;
  score?: number;
  threshold?: number;
  reasons?: string[];
  fallback?: boolean;
  fallback_reason?: string;
  force_cloud?: boolean;
  escalation_skipped?: string;
};

export function isOpsRole(role: string | undefined): boolean {
  return role === "admin" || role === "operator";
}

export function isAdminRole(role: string | undefined): boolean {
  return role === "admin";
}

export type RoutingSettings = {
  route: RouteChoice;
  profile: ProfileChoice;
  temperature: number;
  max_completion_tokens: number;
  sampling_override?: boolean;
};

export const DEFAULT_ROUTING: RoutingSettings = {
  route: "auto",
  profile: "chat",
  temperature: 0.4,
  max_completion_tokens: 512,
  sampling_override: false,
};

export function getApiBase(): string {
  return API_BASE;
}

export function routeLabel(route: RouteChoice): string {
  if (route === "auto") return "Auto";
  if (route === "ollama") return "Local · Ollama";
  if (route === "unsloth") return "Local · Unsloth";
  return "Cloud";
}

export function profileLabel(profile: ProfileChoice): string {
  if (profile === "code") return "Code";
  if (profile === "concise") return "Concise";
  return "Chat";
}

export async function apiFetch(
  path: string,
  token = "",
  init?: RequestInit,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
  if (!isForm && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token && token !== "session") {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
}
