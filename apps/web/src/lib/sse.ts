export type StreamEvent =
  | {
      type: "status";
      phase: "thinking" | "generating";
      route?: string;
      model?: string;
      profile?: string;
    }
  | {
      type: "meta";
      route: string;
      model: string;
      fallback?: boolean;
      failed_side?: string | null;
      profile?: string;
    }
  | { type: "thinking"; text: string }
  | { type: "token"; text: string }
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
