"use client";

import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { ChatMessage } from "@/components/chat/types";
import type { RoutingSettings, RouteChoice } from "@/lib/api";
import { getApiBase } from "@/lib/api";
import { chatSamplingPayload } from "@/lib/sampling";
import { normalizePhase } from "@/lib/phaseLabel";
import { estimateCompletionTokens } from "@/lib/routeExplain";
import { readSse } from "@/lib/sse";

const SSE_IDLE_MS = 45_000;

function mapHttpError(status: number): string {
  if (status === 401) return "Sign in again to continue.";
  if (status === 429) return "Rate limit reached — wait a moment and try again.";
  if (status === 503) return "Router is busy — local GPU slot in use. Retry shortly.";
  return `HTTP ${status}`;
}

type UseChatStreamArgs = {
  routing: RoutingSettings;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  persistMessages: (threadId: string, messages: ChatMessage[]) => void;
  refreshMeta: () => Promise<void>;
};

export function useChatStream({
  routing,
  setMessages,
  persistMessages,
  refreshMeta,
}: UseChatStreamArgs) {
  const [waiting, setWaiting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    clearIdleTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    setWaiting(false);
    setMessages((prev) =>
      prev.map((message) =>
        message.streaming ? { ...message, streaming: false, phase: undefined } : message,
      ),
    );
  }, [clearIdleTimer, setMessages]);

  const streamAssistant = useCallback(
    async (
      history: ChatMessage[],
      assistantId: string,
      threadId: string,
      routeOverride?: RouteChoice,
      samplingOverride?: { max_completion_tokens: number },
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setWaiting(true);
      const route = routeOverride || routing.route;
      const sampling = samplingOverride
        ? {
            temperature: routing.temperature,
            max_completion_tokens: samplingOverride.max_completion_tokens,
          }
        : chatSamplingPayload(routing);
      const maxCompletionTokens =
        sampling.max_completion_tokens ?? routing.max_completion_tokens;

      const armIdle = () => {
        clearIdleTimer();
        idleTimerRef.current = setTimeout(() => {
          if (controller.signal.aborted) return;
          controller.abort();
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    streaming: false,
                    phase: undefined,
                    error: "Local took too long — try Force cloud or Retry.",
                  }
                : message,
            ),
          );
          setWaiting(false);
        }, SSE_IDLE_MS);
      };

      try {
        armIdle();
        const response = await fetch(`${getApiBase()}/route/stream`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            route,
            profile: routing.profile,
            ...sampling,
            thread_id: threadId,
            attachment_ids: (() => {
              const lastUser = [...history]
                .reverse()
                .find((item) => item.role === "user");
              const ids = (lastUser?.meta?.attachments || [])
                .map((file) => file.id)
                .filter((id): id is string => Boolean(id));
              return ids.length > 0 ? ids : undefined;
            })(),
            messages: history
              .filter((item) => item.content.trim().length > 0)
              .map(({ role, content }) => ({ role, content })),
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          let detail = "";
          try {
            const body = await response.json();
            detail =
              typeof body?.detail === "string"
                ? body.detail
                : typeof body?.error === "string"
                  ? body.error
                  : "";
          } catch {
            // ignore parse failures
          }
          if (detail.toLowerCase().includes("capacity")) {
            throw new Error(
              "Router is busy — local GPU slot in use. Retry shortly.",
            );
          }
          if (detail) throw new Error(detail);
          throw new Error(mapHttpError(response.status));
        }

        let metaRoute = "";
        let metaModel = "";

        for await (const event of readSse(response)) {
          if (controller.signal.aborted) break;
          armIdle();

          if (event.type === "status") {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      phase: normalizePhase(event.phase) || "thinking",
                      waitMs:
                        typeof event.wait_ms === "number"
                          ? event.wait_ms
                          : message.waitMs,
                      meta: {
                        ...message.meta,
                        route: event.route || message.meta?.route || metaRoute,
                        model: event.model || message.meta?.model || metaModel,
                        profile: routing.profile,
                        explain: event.explain || message.meta?.explain,
                      },
                    }
                  : message,
              ),
            );
          } else if (event.type === "meta") {
            metaRoute = event.route;
            metaModel = event.model;
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      phase: message.phase || "routing",
                      meta: {
                        ...message.meta,
                        route: event.route,
                        model: event.model,
                        profile: event.profile || routing.profile,
                        fallback: event.fallback,
                        failed_side: event.failed_side,
                        explain: event.explain || message.meta?.explain,
                      },
                    }
                  : message,
              ),
            );
          } else if (event.type === "thinking") {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      phase: "thinking",
                      thinking: `${message.thinking || ""}${event.text}`,
                    }
                  : message,
              ),
            );
          } else if (event.type === "token") {
            setMessages((prev) =>
              prev.map((message) => {
                if (message.id !== assistantId) return message;
                const content = `${message.content}${event.text}`;
                const serverCompletion =
                  typeof event.completion_tokens === "number"
                    ? event.completion_tokens
                    : undefined;
                const estimated =
                  serverCompletion === undefined
                    ? estimateCompletionTokens(content)
                    : serverCompletion;
                return {
                  ...message,
                  phase: "writing",
                  waitMs: undefined,
                  content,
                  meta: {
                    ...message.meta,
                    completion_tokens: estimated,
                    tokens_estimated: serverCompletion === undefined,
                    prompt_tokens:
                      typeof event.prompt_tokens === "number"
                        ? event.prompt_tokens
                        : message.meta?.prompt_tokens,
                  },
                };
              }),
            );
          } else if (event.type === "done") {
            setMessages((prev) => {
              const next = prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      content: event.response,
                      thinking:
                        event.thinking !== undefined
                          ? event.thinking
                          : message.thinking,
                      streaming: false,
                      phase: undefined,
                      waitMs: undefined,
                      meta: {
                        ...message.meta,
                        route: event.route || metaRoute,
                        model: event.model || metaModel,
                        prompt_tokens: event.prompt_tokens,
                        completion_tokens: event.completion_tokens,
                        total_tokens:
                          event.total_tokens ??
                          event.prompt_tokens + event.completion_tokens,
                        latency_ms: event.latency_ms,
                        profile: routing.profile,
                        fallback: event.fallback,
                        failed_side: event.failed_side,
                        explain: (() => {
                          const incoming = event.explain || message.meta?.explain;
                          if (!incoming) return message.meta?.explain;
                          const priorContext = message.meta?.explain?.context;
                          if (priorContext && !incoming.context) {
                            return { ...incoming, context: priorContext };
                          }
                          return incoming;
                        })(),
                        tokens_estimated: false,
                        max_completion_tokens: maxCompletionTokens,
                      },
                    }
                  : message,
              );
              persistMessages(threadId, next);
              return next;
            });
          } else if (event.type === "error") {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      streaming: false,
                      phase: undefined,
                      waitMs: undefined,
                      error: event.message,
                    }
                  : message,
              ),
            );
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        setMessages((prev) =>
          prev.map((item) =>
            item.id === assistantId
              ? { ...item, streaming: false, error: message }
              : item,
          ),
        );
      } finally {
        clearIdleTimer();
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setWaiting(false);
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? { ...message, streaming: false }
              : message,
          ),
        );
        void refreshMeta();
      }
    },
    [routing, setMessages, persistMessages, refreshMeta, clearIdleTimer],
  );

  return { waiting, stop, streamAssistant };
}
