export const MAX_INFLIGHT = 16;

export function slotCountLabel(inUse: number | undefined, cap: number | undefined): string {
  if (!Number.isFinite(inUse) || !Number.isFinite(cap)) {
    return "Unknown";
  }
  return `${Number(inUse)} of ${Number(cap)} in use`;
}

export function ollamaParallelLabel(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 1) {
    return "Not reported";
  }
  return String(value);
}

export function slotMismatchMessage(
  localSlots: number | undefined,
  ollamaParallel: number | null | undefined,
): string | null {
  if (ollamaParallel == null || !Number.isFinite(ollamaParallel) || ollamaParallel < 1) {
    return "Ollama parallel is not reported to this API. Set OLLAMA_NUM_PARALLEL on the Windows host, then restart Compose.";
  }
  if (localSlots == null || localSlots === ollamaParallel) {
    return null;
  }
  return `Local slots (${localSlots}) must match Ollama parallel (${ollamaParallel}). Raise or lower Local slots here, then run scripts/host/set-ollama-parallel.ps1 so Ollama uses the same number.`;
}

export function overflowHelp(enabled: boolean): string {
  if (enabled) {
    return "If every local slot is busy, the next request goes to cloud immediately so teammates are not left waiting. Forced Local also overflows.";
  }
  return "Overflow is off. Extra local turns wait for a free local slot instead of going to cloud.";
}
