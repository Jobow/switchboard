"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { attachmentIcon, formatByteSize } from "@/lib/attachments";
import {
  budgetFillPercent,
  contextTargetLabel,
  latestContextExplain,
  latestUserAttachmentIds,
  type ThreadAttachmentView,
} from "@/lib/contextView";
import type { ChatMessage } from "@/components/chat/types";

type Props = {
  token: string;
  threadId: string | null;
  messages: ChatMessage[];
  threadSummary?: string;
  onClose: () => void;
  className?: string;
};

export default function ContextPanel({
  token,
  threadId,
  messages,
  threadSummary,
  onClose,
  className = "",
}: Props) {
  const [attachments, setAttachments] = useState<ThreadAttachmentView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ctx = latestContextExplain(messages);
  const usedIds = new Set([
    ...latestUserAttachmentIds(messages),
    ...(ctx?.attachment_ids || []),
  ]);
  const fill = budgetFillPercent(ctx);

  useEffect(() => {
    if (!token || !threadId) {
      setAttachments([]);
      setError(null);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    let retryTimer: number | null = null;
    setLoading(true);
    setError(null);

    const load = async (attempt: number): Promise<void> => {
      try {
        const response = await apiFetch(`/threads/${threadId}/attachments`, token, {
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail =
            typeof payload.detail === "string"
              ? payload.detail
              : "Could not load attachments";
          if (!cancelled) {
            setAttachments([]);
            setError(detail);
          }
          return;
        }
        const rows = Array.isArray(payload.data) ? payload.data : [];
        if (!cancelled) {
          setAttachments(
            rows.map(
              (row: {
                id: string;
                filename: string;
                excerpt?: string;
                chunk_count?: number;
                byte_size?: number;
                mime?: string;
              }) => ({
                id: row.id,
                filename: row.filename,
                excerpt: row.excerpt,
                chunk_count: row.chunk_count,
                byte_size: row.byte_size,
                mime: row.mime,
              }),
            ),
          );
        }
      } catch (err: unknown) {
        if (cancelled || controller.signal.aborted) return;
        if (attempt < 1) {
          await new Promise<void>((resolve) => {
            retryTimer = window.setTimeout(() => resolve(), 400);
          });
          if (!cancelled) await load(attempt + 1);
          return;
        }
        if (!cancelled) {
          setAttachments([]);
          const raw = err instanceof Error ? err.message : "";
          setError(
            raw && raw !== "Failed to fetch"
              ? raw
              : "Could not load attachments",
          );
        }
      }
    };

    void load(0).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      controller.abort();
    };
  }, [token, threadId, messages.length]);

  return (
    <aside
      aria-label="Context used for this chat"
      className={`bg-light-surface-container-low/90 dark:bg-dark-surface-container-low/80 border-t xl:border-t-0 xl:border-l border-light-outline-variant/70 dark:border-dark-outline-variant/70 p-5 flex flex-col gap-5 min-h-0 overflow-y-auto backdrop-blur-md ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">
          Context
        </h2>
        <button
          type="button"
          aria-label="Close context panel"
          className="w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
          onClick={onClose}
        >
          <span className="material-symbols-outlined text-base" aria-hidden>
            close
          </span>
        </button>
      </div>

      <section className="flex flex-col gap-3">
        <h3 className="font-label text-label-md uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Last packed prompt
        </h3>
        {ctx ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                {typeof ctx.tokens_used === "number" && typeof ctx.budget === "number"
                  ? `${ctx.tokens_used.toLocaleString()} / ${ctx.budget.toLocaleString()} tokens`
                  : "Budget unknown"}
              </span>
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {contextTargetLabel(ctx.target)}
              </span>
            </div>
            {fill !== null ? (
              <div
                className="h-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={fill}
                aria-label="Context budget used"
              >
                <div
                  className="h-full rounded-full bg-brand-navy transition-[width] duration-300"
                  style={{ width: `${fill}%` }}
                />
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 font-body text-body-sm">
              <div>
                <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Reply reserved
                </dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">
                  {ctx.reply_reserved ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Dropped turns
                </dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">
                  {ctx.dropped_turns ?? 0}
                </dd>
              </div>
              <div>
                <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Docs included
                </dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">
                  {ctx.docs_included ?? 0}
                  {typeof ctx.docs_truncated === "number" && ctx.docs_truncated > 0
                    ? ` (${ctx.docs_truncated} truncated)`
                    : ""}
                </dd>
              </div>
              <div>
                <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Latest draft
                </dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">
                  {ctx.draft_pinned ? "Pinned" : "Not pinned"}
                </dd>
              </div>
              <div>
                <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Thread summary
                </dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">
                  {ctx.summary_included ? "Included" : "Not used"}
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Send a message to see how Switchboard packed context for the model.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-label text-label-md uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Thread summary
        </h3>
        {threadSummary?.trim() ? (
          <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface whitespace-pre-wrap rounded-xl bg-light-surface/70 dark:bg-dark-surface/50 border border-light-outline-variant/50 dark:border-dark-outline-variant/50 px-3 py-2">
            {threadSummary.trim()}
          </p>
        ) : (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No rolling summary yet. Longer threads get one after the token trigger.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-label text-label-md uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Documents
        </h3>
        {!threadId ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Start a thread to attach files.
          </p>
        ) : loading ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Loading attachments…
          </p>
        ) : error ? (
          <p className="font-body text-body-sm text-light-error dark:text-dark-error">
            {error}
          </p>
        ) : attachments.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No documents on this thread yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {attachments.map((file) => {
              const active = usedIds.has(file.id);
              return (
                <li
                  key={file.id}
                  className={`rounded-xl border px-3 py-2 ${
                    active
                      ? "border-light-primary/40 dark:border-dark-primary/40 bg-light-primary-soft/40 dark:bg-dark-primary-soft/30"
                      : "border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface/60 dark:bg-dark-surface/40"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className="material-symbols-outlined text-base text-light-on-surface-variant mt-0.5"
                      aria-hidden
                    >
                      {attachmentIcon(file.filename)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {file.filename}
                        </span>
                        {active ? (
                          <span className="shrink-0 font-label text-label-sm text-light-primary dark:text-dark-primary">
                            In last turn
                          </span>
                        ) : null}
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                        {[
                          typeof file.chunk_count === "number"
                            ? `${file.chunk_count} chunk${file.chunk_count === 1 ? "" : "s"}`
                            : null,
                          typeof file.byte_size === "number" && file.byte_size > 0
                            ? formatByteSize(file.byte_size)
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Stored for retrieval"}
                      </p>
                      {file.excerpt ? (
                        <p className="mt-1 font-body text-body-sm text-light-on-surface-variant/90 dark:text-dark-on-surface-variant/90 line-clamp-3">
                          {file.excerpt}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}
