import type { StatusPayload } from "@/components/chat/types";
import type { AccountUser } from "@/lib/api";
import { replyLengthLabel } from "@/lib/routingPresets";

export type ProfileView = {
  username: string;
  initial: string;
  roleLabel: string;
  createdLabel: string;
  lastLoginLabel: string;
};

export type HostRuntimeHealth = "up" | "down" | "unconfigured";
export type HostRuntimeTone = "ok" | "warn" | "neutral";

export type HostRuntimeView = {
  id: "ollama" | "unsloth" | "cloud";
  label: string;
  model: string;
  health: HostRuntimeHealth;
  healthLabel: string;
  tone: HostRuntimeTone;
};

const MISSING_STAMP = "Not recorded";

function formatStamp(value: string | null | undefined): string {
  if (!value) return MISSING_STAMP;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING_STAMP;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function roleLabel(role: string | undefined): string {
  if (role === "admin") return "Admin";
  if (role === "operator") return "Operator";
  return "Member";
}

export function profileView(user: AccountUser | null | undefined): ProfileView {
  const username = user?.username?.trim() || "Account";
  return {
    username,
    initial: username.slice(0, 1).toUpperCase(),
    roleLabel: roleLabel(user?.role),
    createdLabel: formatStamp(user?.created_at),
    lastLoginLabel: formatStamp(user?.last_login_at),
  };
}

export function hostStatusPhrase(statusLabel: string): string {
  if (statusLabel === "local+cloud") return "Local and cloud ready";
  if (statusLabel === "local") return "Local ready";
  if (statusLabel === "cloud") return "Cloud ready";
  if (statusLabel === "down") return "Host down";
  if (statusLabel === "unreachable") return "Host unreachable";
  if (statusLabel === "signed out") return "Signed out";
  if (statusLabel === "offline") return "Checking host";
  return statusLabel;
}

export function passwordHelp(role: string | undefined): string {
  if (role === "admin") {
    return "Reset a password from Admin → Users.";
  }
  return "Ask an admin if you need a password reset.";
}

export function samplingSummary(
  temperature: number,
  maxCompletionTokens: number,
): string {
  return `Temperature ${temperature.toFixed(1)} · ${replyLengthLabel(maxCompletionTokens)} replies`;
}

function runtimeView(
  id: HostRuntimeView["id"],
  label: string,
  model: string,
  health: HostRuntimeHealth,
): HostRuntimeView {
  if (health === "up") {
    return { id, label, model, health, healthLabel: "Up", tone: "ok" };
  }
  if (health === "unconfigured") {
    return {
      id,
      label,
      model,
      health,
      healthLabel: "Not configured",
      tone: "neutral",
    };
  }
  return { id, label, model, health: "down", healthLabel: "Down", tone: "warn" };
}

export function hostRuntimeViews(
  status: StatusPayload | null | undefined,
): HostRuntimeView[] {
  if (!status) return [];
  const cloudHealth: HostRuntimeHealth = !status.cloud.configured
    ? "unconfigured"
    : status.cloud.up
      ? "up"
      : "down";
  return [
    runtimeView(
      "ollama",
      "Ollama",
      status.ollama.model || "Ollama",
      status.ollama.up ? "up" : "down",
    ),
    runtimeView(
      "unsloth",
      "Unsloth",
      status.unsloth?.model || "Unsloth",
      status.unsloth?.up ? "up" : "down",
    ),
    runtimeView(
      "cloud",
      "Cloud",
      status.cloud.model || "Cloud",
      cloudHealth,
    ),
  ];
}

export function usageSummary(
  metrics: { requests: number; error_rate: number } | null | undefined,
): string {
  if (!metrics) return "—";
  return `${metrics.requests.toLocaleString()} requests · ${(metrics.error_rate * 100).toFixed(1)}% errors`;
}
