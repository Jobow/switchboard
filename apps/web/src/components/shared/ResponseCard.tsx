"use client";

import { useEffect, useState } from "react";
import ChatMarkdown from "@/components/apps/chat/ChatMarkdown";
import type { ChatMessage } from "@/components/chat/types";
import { attachmentIcon } from "@/lib/attachments";
import {
  formatElapsed,
  formatLatency,
  formatTokenUsage,
} from "@/lib/formatStats";
import { phaseLabel } from "@/lib/phaseLabel";
import { formatRouteExplain } from "@/lib/routeExplain";

type Props = {
  message: ChatMessage;
  showRegenerate?: boolean;
  cloudAvailable?: boolean;
  onCopy: (content: string) => void;
  onRegenerate?: () => void;
  onForceCloud?: () => void;
};

function looksLikeMarkdown(content: string): boolean {
  return (
    content.includes("```") ||
    /^#{1,6}\s/m.test(content) ||
    /\[[^\]]+\]\([^)]+\)/.test(content)
  );
}

function useLiveElapsed(active: boolean, startedAt?: number): number {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active || typeof startedAt !== "number") {
      setElapsedMs(0);
      return;
    }
    const tick = () => setElapsedMs(Date.now() - startedAt);
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [active, startedAt]);

  return elapsedMs;
}

export default function ResponseCard({
  message,
  showRegenerate,
  cloudAvailable,
  onCopy,
  onRegenerate,
  onForceCloud,
}: Props) {
  const isUser = message.role === "user";
  const liveElapsedMs = useLiveElapsed(
    Boolean(message.streaming),
    message.startedAt,
  );
  const latencyLabel = formatLatency(message.meta?.latency_ms);
  const tokenLabel = formatTokenUsage(message.meta || {});
  const attachments = message.meta?.attachments || [];
  const thinking = message.thinking?.trim() || "";
  const phase = message.phase || (message.streaming ? "thinking" : undefined);
  const explainLabel = formatRouteExplain(message.meta?.explain);
  const showForceCloud =
    Boolean(onForceCloud) &&
    Boolean(cloudAvailable) &&
    (message.streaming ||
      Boolean(message.error) ||
      message.meta?.route === "ollama" ||
      message.meta?.route === "unsloth");

  if (isUser) {
    const short =
      message.content.length < 160 &&
      !message.content.includes("\n") &&
      attachments.length === 0 &&
      !looksLikeMarkdown(message.content);
    const useMarkdown = looksLikeMarkdown(message.content);

    return (
      <div className="flex justify-end">
        <div
          className={`max-w-xl px-4 py-2.5 bg-brand-navy text-on-brand-navy flex flex-col gap-2 shadow-sm ${
            short ? "rounded-full" : "rounded-3xl rounded-br-md"
          }`}
        >
          {attachments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((file) => (
                <span
                  key={file.filename}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 font-code text-code-sm"
                >
                  <span
                    className="material-symbols-outlined text-sm"
                    aria-hidden
                  >
                    {attachmentIcon(file.filename)}
                  </span>
                  {file.filename}
                </span>
              ))}
            </div>
          ) : null}
          {message.content ? (
            useMarkdown ? (
              <div className="[&_a]:underline [&_pre]:bg-black/10 dark:[&_pre]:bg-black/20 [&_.not-prose]:bg-black/10">
                <ChatMarkdown content={message.content} />
              </div>
            ) : (
              <p className="font-body text-body-md leading-relaxed text-pretty whitespace-pre-wrap">
                {message.content}
              </p>
            )
          ) : null}
        </div>
      </div>
    );
  }

  const modelLabel = message.meta?.route
    ? `Switchboard · ${message.meta.route}${
        message.meta.model ? ` (${message.meta.model})` : ""
      }${
        message.meta.fallback && message.meta.failed_side
          ? ` · fell back from ${message.meta.failed_side}`
          : message.meta.fallback
            ? " · fallback"
            : ""
      }`
    : "Switchboard";

  const waitingLabel = phaseLabel(
    phase,
    Boolean(message.streaming),
    message.waitMs,
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-6 h-6 rounded-full bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft flex items-center justify-center shrink-0">
          <span className="font-label text-label-sm">S</span>
        </div>
        <span className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {modelLabel}
        </span>
        {message.streaming && waitingLabel && !message.content ? (
          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant animate-pulse">
            {waitingLabel} {formatElapsed(liveElapsedMs)}
          </span>
        ) : null}
        {message.streaming && !message.content && showForceCloud ? (
          <button
            type="button"
            className="text-light-primary dark:text-dark-primary hover:underline font-label text-label-sm"
            onClick={onForceCloud}
          >
            Force cloud
          </button>
        ) : null}
      </div>

      <div className="pl-8 flex flex-col gap-3 min-w-0">
        {thinking || (message.streaming && phase === "thinking") ? (
          <details
            className="rounded-xl border border-light-outline-variant/40 dark:border-dark-outline-variant/40 bg-light-surface-container/60 dark:bg-dark-surface-container/40 px-3 py-2"
            open={message.streaming && phase === "thinking"}
          >
            <summary className="cursor-pointer list-none font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-2">
              <span
                className={`material-symbols-outlined text-base ${
                  message.streaming && phase === "thinking" ? "animate-pulse" : ""
                }`}
                aria-hidden
              >
                psychology
              </span>
              <span>
                {message.streaming && phase === "thinking"
                  ? `Thinking… ${formatElapsed(liveElapsedMs)}`
                  : "Thinking"}
              </span>
            </summary>
            {thinking ? (
              <pre className="mt-2 whitespace-pre-wrap font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                {thinking}
              </pre>
            ) : null}
          </details>
        ) : null}

        {message.content ? (
          <div className="font-body text-body-md leading-relaxed text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose min-w-0">
            {message.streaming ? (
              <p className="whitespace-pre-wrap">
                {message.content}
                <span className="animate-pulse" aria-hidden>
                  ▍
                </span>
              </p>
            ) : (
              <ChatMarkdown content={message.content} />
            )}
          </div>
        ) : message.streaming &&
          (phase === "generating" || phase === "writing") ? (
          <span
            className="inline-flex items-center gap-1 font-label text-label-md text-light-on-surface-variant"
            aria-live="polite"
          >
            <span className="animate-pulse">Writing</span>
            <span className="animate-pulse" aria-hidden>
              ▍
            </span>
          </span>
        ) : null}

        {message.error ? (
          <div className="flex flex-col gap-2 items-start">
            <p className="rounded-full bg-light-error-container px-4 py-2 font-body text-body-sm text-light-error dark:text-dark-error w-fit">
              {message.error}
            </p>
            <div className="flex flex-wrap gap-2">
              {showRegenerate && onRegenerate ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  onClick={onRegenerate}
                >
                  Retry
                </button>
              ) : null}
              {showForceCloud && onForceCloud ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-light-outline-variant font-label text-label-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  onClick={onForceCloud}
                >
                  Force cloud
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {message.streaming && message.content ? (
          <div className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums flex flex-wrap gap-2">
            <span>
              Streaming · {formatElapsed(liveElapsedMs)}
              {tokenLabel
                ? ` · Tokens ${tokenLabel}${
                    message.meta?.tokens_estimated ? " (est.)" : ""
                  }`
                : ""}
            </span>
            {showForceCloud ? (
              <button
                type="button"
                className="text-light-primary dark:text-dark-primary hover:underline font-label text-label-sm"
                onClick={onForceCloud}
              >
                Force cloud
              </button>
            ) : null}
          </div>
        ) : null}

        {explainLabel && !message.streaming ? (
          <details className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <summary className="cursor-pointer list-none hover:underline">
              {explainLabel}
            </summary>
          </details>
        ) : null}

        {message.content && !message.streaming ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                onClick={() => onCopy(message.content)}
              >
                <span className="material-symbols-outlined text-sm" aria-hidden>
                  content_copy
                </span>
                Copy
              </button>
              {showRegenerate && onRegenerate ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                  onClick={onRegenerate}
                >
                  <span
                    className="material-symbols-outlined text-sm"
                    aria-hidden
                  >
                    refresh
                  </span>
                  Regenerate
                </button>
              ) : null}
              {showForceCloud && onForceCloud ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                  onClick={onForceCloud}
                >
                  <span
                    className="material-symbols-outlined text-sm"
                    aria-hidden
                  >
                    cloud
                  </span>
                  Force cloud
                </button>
              ) : null}
            </div>
            {(latencyLabel || tokenLabel) && (
              <div className="flex flex-col items-end gap-0.5 font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                {latencyLabel ? <span>Time {latencyLabel}</span> : null}
                {tokenLabel ? (
                  <span>
                    Tokens {tokenLabel}
                    {message.meta?.tokens_estimated ? " (est.)" : ""}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
