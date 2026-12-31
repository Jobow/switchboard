import type { MessageMeta } from "@/components/chat/types";
import {
  nextReplyLength,
  replyLengthFromTokens,
  tokensForReplyLength,
} from "@/lib/routingPresets";

const CONTINUE_TAIL_CHARS = 1600;

export type LongerReplyPlan = {
  action: "raise" | "continue";
  tokens: number;
};

/** True when the model stopped because it hit the reply length cap. */
export function isReplyTruncated(
  meta: MessageMeta | undefined,
  streaming?: boolean,
): boolean {
  if (streaming) return false;
  const completion = meta?.completion_tokens;
  const cap = meta?.max_completion_tokens;
  if (typeof completion !== "number" || typeof cap !== "number") return false;
  if (!Number.isFinite(completion) || !Number.isFinite(cap) || cap < 1) {
    return false;
  }
  return completion >= cap;
}

/** Raise any cap below Long; continue once the reply is already Long. */
export function longerReplyPlan(currentCap: number): LongerReplyPlan {
  const long = tokensForReplyLength("long");
  if (currentCap >= long) {
    return { action: "continue", tokens: long };
  }
  const current = replyLengthFromTokens(currentCap);
  const next = nextReplyLength(current);
  const tokens = tokensForReplyLength(next);
  if (tokens <= currentCap) {
    return { action: "raise", tokens: long };
  }
  return { action: "raise", tokens };
}

export function replyTail(
  content: string,
  maxChars: number = CONTINUE_TAIL_CHARS,
): string {
  const text = content.trimEnd();
  if (text.length <= maxChars) return text;
  return text.slice(-maxChars);
}

export function continueReplyPrompt(tail: string, document: boolean): string {
  const kind = document ? "document" : "reply";
  return [
    `Continue the unfinished ${kind} from the exact point it stopped.`,
    "Output only the continuation. Do not repeat earlier sections.",
    "",
    "Last lines of the unfinished text:",
    tail.trim(),
  ].join("\n");
}

function overlapLength(head: string, tail: string): number {
  const max = Math.min(head.length, tail.length);
  for (let size = max; size >= 12; size -= 1) {
    if (head.endsWith(tail.slice(0, size))) return size;
  }
  return 0;
}

export function joinContinuation(prefix: string, continuation: string): string {
  const head = prefix.replace(/\s+$/, "");
  const tail = continuation.replace(/^\s+/, "");
  if (!head) return continuation;
  if (!tail) return prefix;
  if (tail.startsWith(head)) return continuation;
  const overlap = overlapLength(head, tail);
  const rest = overlap > 0 ? tail.slice(overlap).replace(/^\s+/, "") : tail;
  if (!rest) return head;
  return `${head}\n${rest}`;
}
