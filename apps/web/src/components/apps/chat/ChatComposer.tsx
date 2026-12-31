"use client";

import {
  ClipboardEvent,
  DragEvent,
  FormEvent,
  KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ATTACH_ACCEPT,
  attachmentIcon,
  formatByteSize,
  maybeFencePastedCode,
} from "@/lib/attachments";
import {
  DOCUMENT_FORMATS,
  type DocumentFormatId,
} from "@/lib/documents";

export type PendingAttachment = {
  id: string;
  filename: string;
  excerptChars?: number;
  bytes?: number;
};

type Props = {
  value: string;
  waiting: boolean;
  uploading?: boolean;
  attachments?: PendingAttachment[];
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onAttach?: (file: File) => void;
  onRemoveAttachment?: (id: string) => void;
  onToggleParams?: () => void;
  onToggleContext?: () => void;
  contextOpen?: boolean;
  onOpenRouting?: () => void;
  routeLabel?: string;
  documentMode?: boolean;
  onToggleDocument?: () => void;
  documentFormat?: DocumentFormatId;
  onDocumentFormat?: (format: DocumentFormatId) => void;
};

export default function ChatComposer({
  value,
  waiting,
  uploading = false,
  attachments = [],
  onChange,
  onSubmit,
  onStop,
  onAttach,
  onRemoveAttachment,
  onToggleParams,
  onToggleContext,
  contextOpen = false,
  onOpenRouting,
  routeLabel,
  documentMode = false,
  onToggleDocument,
  documentFormat = "md",
  onDocumentFormat,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (waiting || uploading) return;
    if (!value.trim() && attachments.length === 0) return;
    onSubmit();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (waiting || uploading) return;
      if (!value.trim() && attachments.length === 0) return;
      onSubmit();
    }
  }

  function takeFiles(list: FileList | null) {
    if (!list || !onAttach) return;
    Array.from(list).forEach((file) => onAttach(file));
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const text = event.clipboardData.getData("text");
    if (!text) return;
    const next = maybeFencePastedCode(text);
    if (next === text) return;

    event.preventDefault();
    const el = ref.current;
    if (!el) {
      onChange(`${value}${next}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const merged = `${value.slice(0, start)}${next}${value.slice(end)}`;
    onChange(merged);
    requestAnimationFrame(() => {
      const cursor = start + next.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function onDragOver(event: DragEvent) {
    if (!onAttach) return;
    event.preventDefault();
    setDragging(true);
  }

  function onDragLeave(event: DragEvent) {
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    setDragging(false);
  }

  function onDrop(event: DragEvent) {
    if (!onAttach) return;
    event.preventDefault();
    setDragging(false);
    takeFiles(event.dataTransfer.files);
  }

  const canSend =
    !waiting &&
    !uploading &&
    (value.trim().length > 0 || attachments.length > 0);

  return (
    <div className="px-4 sm:px-6 pb-5 pt-2">
      <div className="max-w-5xl mx-auto flex flex-col gap-2">
        {documentMode && onDocumentFormat ? (
          <div
            className="flex flex-wrap gap-1.5 px-1"
            role="radiogroup"
            aria-label="Document type"
          >
            {DOCUMENT_FORMATS.map((item) => {
              const selected = documentFormat === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  title={item.hint}
                  aria-checked={selected}
                  disabled={waiting}
                  className={`inline-flex items-center px-2.5 py-1 rounded-xl font-label text-label-sm disabled:opacity-50 ${
                    selected
                      ? "bg-light-primary-soft/70 dark:bg-dark-primary-soft/40 text-light-primary dark:text-dark-primary"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  }`}
                  onClick={() => onDocumentFormat(item.id)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-1">
            {attachments.map((file) => (
              <span
                key={file.id}
                className="inline-flex items-center gap-2 max-w-full pl-2.5 pr-1.5 py-1.5 rounded-xl bg-light-surface/90 dark:bg-dark-surface/90 border border-light-outline-variant/80 dark:border-dark-outline-variant/80 text-light-on-surface dark:text-dark-on-surface shadow-sm"
              >
                <span
                  className="material-symbols-outlined text-base text-light-primary dark:text-dark-primary shrink-0"
                  aria-hidden
                >
                  {attachmentIcon(file.filename)}
                </span>
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="font-code text-code-sm truncate max-w-[12rem]">
                    {file.filename}
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {[
                      file.bytes != null ? formatByteSize(file.bytes) : null,
                      file.excerptChars != null
                        ? `${file.excerptChars.toLocaleString()} chars`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Attached"}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${file.filename}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                  onClick={() => onRemoveAttachment?.(file.id)}
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-2"
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <div
            className={`flex-1 flex flex-col rounded-3xl border px-4 py-3 shadow-[0_10px_40px_-24px_rgba(44,33,24,0.35)] transition-all duration-200 ${
              dragging
                ? "border-light-primary dark:border-dark-primary bg-light-primary-soft/50 dark:bg-dark-primary-soft/40 ring-1 ring-light-primary dark:ring-dark-primary"
                : "border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface/90 dark:bg-dark-surface/85 backdrop-blur-md focus-within:border-light-primary dark:focus-within:border-dark-primary focus-within:ring-1 focus-within:ring-light-primary/40"
            }`}
          >
            {dragging ? (
              <p className="font-label text-label-md text-light-primary dark:text-dark-primary py-6 text-center">
                Drop files to attach
              </p>
            ) : (
              <textarea
                ref={ref}
                rows={1}
                value={value}
                placeholder={
                  documentMode
                    ? "Describe the document to generate…"
                    : "Message Switchboard…"
                }
                aria-label="Message"
                className="w-full resize-none overflow-hidden bg-transparent border-0 p-0 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:ring-0 focus:outline-none max-h-[200px]"
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
              />
            )}
            <div className="flex items-center justify-between pt-2 gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                <input
                  ref={fileRef}
                  type="file"
                  className="hidden"
                  multiple
                  accept={ATTACH_ACCEPT}
                  onChange={(event) => {
                    takeFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  title="Attach files"
                  disabled={uploading || waiting}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm disabled:opacity-50"
                  onClick={() => fileRef.current?.click()}
                >
                  <span
                    className="material-symbols-outlined text-base"
                    aria-hidden
                  >
                    attach_file
                  </span>
                  Attach
                </button>
                {onToggleDocument ? (
                  <button
                    type="button"
                    title="Generate a downloadable document"
                    aria-label="Document"
                    aria-pressed={documentMode}
                    disabled={waiting}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-label text-label-sm disabled:opacity-50 ${
                      documentMode
                        ? "bg-light-primary-soft/70 dark:bg-dark-primary-soft/40 text-light-primary dark:text-dark-primary"
                        : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                    onClick={onToggleDocument}
                  >
                    <span
                      className="material-symbols-outlined text-base"
                      aria-hidden
                    >
                      description
                    </span>
                    Document
                  </button>
                ) : null}
                {onOpenRouting ? (
                  <button
                    type="button"
                    title="Change where prompts run"
                    aria-haspopup="dialog"
                    aria-label={`Change routing, currently ${routeLabel || "Auto"}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm max-w-[12rem]"
                    onClick={onOpenRouting}
                  >
                    <span
                      className="material-symbols-outlined text-base"
                      aria-hidden
                    >
                      alt_route
                    </span>
                    <span className="truncate">{routeLabel || "Auto"}</span>
                  </button>
                ) : null}
                {onToggleParams ? (
                  <button
                    type="button"
                    title="Model parameters"
                    aria-label="Model parameters"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
                    onClick={onToggleParams}
                  >
                    <span
                      className="material-symbols-outlined text-base"
                      aria-hidden
                    >
                      tune
                    </span>
                    Params
                  </button>
                ) : null}
                {onToggleContext ? (
                  <button
                    type="button"
                    title="Context used for this chat"
                    aria-label="Context panel"
                    aria-pressed={contextOpen}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-label text-label-sm ${
                      contextOpen
                        ? "bg-light-primary-soft/70 dark:bg-dark-primary-soft/40 text-light-primary dark:text-dark-primary"
                        : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                    onClick={onToggleContext}
                  >
                    <span
                      className="material-symbols-outlined text-base"
                      aria-hidden
                    >
                      psychology_alt
                    </span>
                    Context
                  </button>
                ) : null}
                {uploading ? (
                  <span className="inline-flex items-center gap-1 px-2 py-1 font-label text-label-sm text-light-on-surface-variant">
                    <span
                      className="material-symbols-outlined text-sm animate-spin"
                      aria-hidden
                    >
                      progress_activity
                    </span>
                    Uploading…
                  </span>
                ) : null}
              </div>
              <span className="hidden sm:inline font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Enter to send
              </span>
            </div>
          </div>

          {waiting ? (
            <button
              type="button"
              aria-label="Stop generating"
              className="inline-flex items-center justify-center w-12 h-12 shrink-0 rounded-2xl bg-light-error dark:bg-dark-error text-white hover:opacity-90 shadow-md"
              onClick={onStop}
            >
              <span className="material-symbols-outlined text-lg">stop</span>
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send message"
              disabled={!canSend}
              className="inline-flex items-center justify-center w-12 h-12 shrink-0 rounded-2xl bg-brand-navy text-on-brand-navy hover:brightness-110 disabled:opacity-40 shadow-md transition-all duration-200"
            >
              <span className="material-symbols-outlined text-lg">send</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
