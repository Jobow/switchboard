import type { RouteExplain } from "@/components/chat/types";

export type StreamEvent =
  | {
      type: "status";
      phase: "routing" | "queued" | "thinking" | "generating" | "writing";
      route?: string;
      model?: string;
      profile?: string;
      wait_ms?: number;
      explain?: RouteExplain;
    }
  | {
      type: "meta";
      route: string;
      model: string;
      fallback?: boolean;
      failed_side?: string | null;
      fallback_reason?: string | null;
      profile?: string;
      explain?: RouteExplain;
    }
  | { type: "thinking"; text: string }
  | {
      type: "token";
      text: string;
      prompt_tokens?: number;
      completion_tokens?: number;
    }
  | {
      type: "done";
      response: string;
      thinking?: string;
      route: string;
      model: string;
      prompt_tokens: number;
      completion_tokens: number;
      total_tokens?: number;
      latency_ms: number;
      fallback?: boolean;
      failed_side?: string | null;
      fallback_reason?: string | null;
      explain?: RouteExplain;
    }
  | { type: "error"; message: string };

export async function* readSse(
  response: Response,
): AsyncGenerator<StreamEvent> {
  if (!response.body) {
    throw new Error("No response body");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const lines = chunk.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) {
          continue;
        }
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") {
          continue;
        }
        yield JSON.parse(payload) as StreamEvent;
      }
    }
  }
}
