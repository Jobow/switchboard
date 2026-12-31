export function formatUsd(amount: number | undefined | null): string {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    return "—";
  }
  if (amount === 0) {
    return "$0.00";
  }
  if (amount < 0.01) {
    return `$${amount.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
  }
  return `$${amount.toFixed(2)}`;
}

export function formatLatency(ms: number | undefined): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  const seconds = ms / 1000;
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 10) {
    return `${seconds.toFixed(1)} s`;
  }
  return `${Math.round(seconds)} s`;
}

export function formatTokenUsage(meta: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  tokens_estimated?: boolean;
}): string | null {
  const prompt =
    typeof meta.prompt_tokens === "number" ? meta.prompt_tokens : null;
  const completion =
    typeof meta.completion_tokens === "number" ? meta.completion_tokens : null;
  if (prompt === null && completion === null) {
    return null;
  }
  // Hide an all-zero usage block (common when a provider omits stream usage).
  if ((prompt ?? 0) === 0 && (completion ?? 0) === 0) {
    return null;
  }
  if (prompt !== null && completion !== null) {
    const total =
      typeof meta.total_tokens === "number"
        ? meta.total_tokens
        : prompt + completion;
    return `${prompt} in · ${completion} out · ${total} total`;
  }
  if (completion !== null) {
    return `${completion} out`;
  }
  return `${prompt} in`;
}
