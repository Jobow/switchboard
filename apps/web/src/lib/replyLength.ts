import type { MessageMeta } from "@/components/chat/types";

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
