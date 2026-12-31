"use client";

import { useEffect, useState } from "react";
import ChatMarkdown from "@/components/apps/chat/ChatMarkdown";
import type { ChatMessage } from "@/components/chat/types";
import { attachmentIcon } from "@/lib/attachments";
import {
  DOCUMENT_FORMATS,
  documentFormatLabel,
  looksIncompleteDocument,
  parseDocumentFormat,
  type DocumentFormatId,
} from "@/lib/documents";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatElapsed,
  formatLatency,
  formatTokenUsage,
} from "@/lib/formatStats";
import { phaseLabel } from "@/lib/phaseLabel";
import BrandMark from "@/components/shared/BrandMark";
import { formatRouteExplain } from "@/lib/routeExplain";
import { responseRouteLabel } from "@/lib/routeChoice";
import { isReplyTruncated } from "@/lib/replyLength";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

type Props = {
  message: ChatMessage;
  showRegenerate?: boolean;
  cloudAvailable?: boolean;
  hasAttachments?: boolean;
  userText?: string;
  onCopy: (content: string) => void;
  onRegenerate?: () => void;
  onForceCloud?: () => void;
  onMakeLonger?: () => void;
  onDownload?: () => void;
  downloadLabel?: string;
  downloadFormats?: { id: DocumentFormatId; label: string }[];
  onDownloadFormat?: (format: DocumentFormatId) => void;
  onRetryAsDocument?: () => void;
};

function looksLikeMarkdown(content: string): boolean {
  return (
    content.includes("```") ||
    content.includes("**") ||
    /^#{1,6}\s/m.test(content) ||
    /^(\s*[-*+]|\s*\d+\.)\s/m.test(content) ||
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
  hasAttachments,
  userText,
  onCopy,
  onRegenerate,
  onForceCloud,
  onMakeLonger,
  onDownload,
  downloadLabel,
  downloadFormats,
  onDownloadFormat,
  onRetryAsDocument,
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
  const truncated = isReplyTruncated(message.meta, message.streaming);
  const incompleteDocument =
    !message.streaming &&
    looksIncompleteDocument(message.content, {
      ...message.meta,
      hasAttachments,
      userText,
      error: message.error,
    });
  const thinkingLive = Boolean(message.streaming && phase === "thinking");
  const [thinkingOpen, setThinkingOpen] = useState(thinkingLive);

  useEffect(() => {
    if (thinkingLive) setThinkingOpen(true);
  }, [thinkingLive]);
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
      !message.meta?.document &&
      !looksLikeMarkdown(message.content);
    const useMarkdown = looksLikeMarkdown(message.content);

    return (
      <div className="flex justify-end">
        <div
          className={`max-w-xl px-4 py-2.5 bg-brand-navy text-on-brand-navy flex flex-col gap-2 shadow-sm ${
            short ? "rounded-full" : "rounded-3xl rounded-br-md"
          }`}
        >
          {message.meta?.document ? (
            <span className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded-full bg-white/15 font-label text-label-sm">
              <span className="material-symbols-outlined text-sm" aria-hidden>
                description
              </span>
              Document
              {message.meta?.document_format
                ? ` · ${documentFormatLabel(
                    parseDocumentFormat(message.meta.document_format),
                  )}`
                : ""}
            </span>
          ) : null}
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

  const modelLabel = `${message.meta?.document ? "Document · " : ""}${
    message.meta?.route
      ? `Switchboard · ${responseRouteLabel(
          message.meta.route,
          message.meta.model,
          message.meta.fallback,
          message.meta.failed_side,
        )}`
      : "Switchboard"
  }`;

  const waitingLabel = phaseLabel(
    phase,
    Boolean(message.streaming),
    message.waitMs,
    message.meta?.route,
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-6 h-6 rounded-lg bg-brand-navy text-on-brand-navy flex items-center justify-center shrink-0">
          <BrandMark tone="on-brand" decorative className="h-4 w-4" />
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
        <div className="rounded-2xl border border-light-outline-variant/50 dark:border-dark-outline-variant/50 bg-light-surface/80 dark:bg-dark-surface/70 px-4 py-3 flex flex-col gap-3">
        {thinking || (message.streaming && phase === "thinking") ? (
          <Accordion
            type="single"
            collapsible
            value={thinkingOpen ? "thinking" : ""}
            onValueChange={(value) => setThinkingOpen(value === "thinking")}
            className="rounded-xl border border-light-outline-variant/40 dark:border-dark-outline-variant/40 bg-light-surface-container/60 dark:bg-dark-surface-container/40 px-3"
          >
            <AccordionItem value="thinking" className="border-b-0">
              <AccordionTrigger className="py-2 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span className="inline-flex items-center gap-2">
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
                </span>
              </AccordionTrigger>
              <AccordionContent>
                {thinking ? (
                  <pre className="whitespace-pre-wrap font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    {thinking}
                  </pre>
                ) : null}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        ) : null}

        {message.content ? (
          <div className="font-body text-body-md leading-relaxed text-light-on-surface dark:text-dark-on-surface text-pretty max-w-prose min-w-0">
            <ChatMarkdown content={message.content} />
            {message.streaming ? (
              <span className="animate-pulse" aria-hidden>
                ▍
              </span>
            ) : null}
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
          <p className="font-code text-code-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {explainLabel}
          </p>
        ) : null}

        {incompleteDocument ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-container/80 bg-warning-container/40 px-3 py-2"
          >
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              This reply looks incomplete — it restated the file, repeated sections, used placeholders, or cut the draft short.
            </p>
            {showRegenerate && onRegenerate ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-brand-navy text-on-brand-navy font-label text-label-sm hover:brightness-110"
                onClick={onRegenerate}
              >
                {message.meta?.document ? "Retry document" : "Retry"}
              </button>
            ) : null}
          </div>
        ) : null}

        {truncated && !message.streaming ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-container/80 bg-warning-container/40 px-3 py-2"
          >
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              Reply stopped early — length limit reached.
            </p>
            {onMakeLonger ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-brand-navy text-on-brand-navy font-label text-label-sm hover:brightness-110"
                onClick={onMakeLonger}
              >
                <span className="material-symbols-outlined text-sm" aria-hidden>
                  unfold_more
                </span>
                Try longer reply
              </button>
            ) : null}
          </div>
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
              {onDownload ? (
                <button
                  type="button"
                  aria-label={downloadLabel || "Download"}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                  onClick={onDownload}
                >
                  <span
                    className="material-symbols-outlined text-sm"
                    aria-hidden
                  >
                    download
                  </span>
                  {downloadLabel || "Download"}
                </button>
              ) : null}
              {onDownload && onDownloadFormat ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                    >
                      Other formats
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {(downloadFormats || DOCUMENT_FORMATS).map((item) => (
                      <DropdownMenuItem
                        key={item.id}
                        onSelect={() => onDownloadFormat(item.id)}
                      >
                        {item.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              {onRetryAsDocument ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                  onClick={onRetryAsDocument}
                >
                  <span
                    className="material-symbols-outlined text-sm"
                    aria-hidden
                  >
                    description
                  </span>
                  Retry as document
                </button>
              ) : null}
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
    </div>
  );
}
