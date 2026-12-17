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
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (waiting) {
      onStop();
      return;
    }
    onSubmit();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!waiting && !uploading) onSubmit();
    }
  }

  function takeFiles(fileList: FileList | File[] | null) {
    if (!fileList || !onAttach) return;
    Array.from(fileList).forEach((file) => onAttach(file));
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const clipboard = event.clipboardData;
    if (!clipboard) return;

    const files = Array.from(clipboard.files || []);
    if (files.length > 0 && onAttach) {
      event.preventDefault();
      takeFiles(files);
      return;
    }

    const text = clipboard.getData("text/plain");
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
    <div className="px-6 py-4 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface">
      <div className="max-w-3xl mx-auto flex flex-col gap-2">
        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {attachments.map((file) => (
              <span
                key={file.id}
                className="inline-flex items-center gap-2 max-w-full pl-2.5 pr-1.5 py-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface"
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
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error hover:bg-light-surface dark:hover:bg-dark-surface"
                  onClick={() => onRemoveAttachment?.(file.id)}
                >
                  <span className="material-symbols-outlined text-sm">close</span>
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <div
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            className={`flex-1 flex flex-col rounded-xl border px-4 py-2 transition-colors ${
              dragging
                ? "border-light-primary dark:border-dark-primary bg-light-primary-soft/40 dark:bg-dark-primary-soft/40 ring-1 ring-light-primary dark:ring-dark-primary"
                : "border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low focus-within:border-light-primary dark:focus-within:border-dark-primary focus-within:ring-1 focus-within:ring-light-primary"
            }`}
          >
            {dragging ? (
              <p className="font-label text-label-md text-light-primary dark:text-dark-primary py-6 text-center">
                Drop text files to attach
              </p>
            ) : (
              <textarea
                ref={ref}
                rows={1}
                value={value}
                placeholder="Message Switchboard… paste code or drop files"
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
                  title="Attach text files"
                  disabled={uploading || waiting}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm disabled:opacity-50"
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
                {onToggleParams ? (
                  <button
                    type="button"
                    title="Model parameters"
                    aria-label="Model parameters"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-sm"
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
              <span className="hidden sm:inline font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                Drop files · large pastes become code blocks
              </span>
            </div>
          </div>

          {waiting ? (
            <button
              type="button"
              aria-label="Stop generating"
              className="inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-full bg-light-error dark:bg-dark-error text-white hover:opacity-90"
              onClick={onStop}
            >
              <span className="material-symbols-outlined text-lg">stop</span>
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send message"
              disabled={!canSend}
              className="inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:bg-light-primary dark:hover:bg-dark-primary disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-lg">send</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
