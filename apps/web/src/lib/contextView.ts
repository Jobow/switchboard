import type { ChatMessage, ContextExplain } from "@/components/chat/types";

export type ThreadAttachmentView = {
  id: string;
  filename: string;
  excerpt?: string;
  chunk_count?: number;
  byte_size?: number;
  mime?: string;
};

/** Latest assistant message that carries packing explain. */
export function latestContextExplain(
  messages: ChatMessage[],
): ContextExplain | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const ctx = messages[i]?.meta?.explain?.context;
    if (ctx) return ctx;
  }
  return undefined;
}

/** Attachments referenced on the most recent user turn. */
export function latestUserAttachmentIds(messages: ChatMessage[]): string[] {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    return (message.meta?.attachments || [])
      .map((file) => file.id)
      .filter((id): id is string => Boolean(id));
  }
  return [];
}

export function budgetFillPercent(ctx: ContextExplain | undefined): number | null {
  if (!ctx || typeof ctx.tokens_used !== "number" || typeof ctx.budget !== "number") {
    return null;
  }
  if (ctx.budget <= 0) return null;
  return Math.min(100, Math.round((ctx.tokens_used / ctx.budget) * 100));
}

export function contextTargetLabel(target: string | undefined): string {
  if (!target) return "—";
  if (target === "cloud") return "Cloud";
  if (target === "ollama") return "Local · Ollama";
  if (target === "unsloth") return "Local · Unsloth";
  return target;
}
