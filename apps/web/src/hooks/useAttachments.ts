"use client";

import { useCallback, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  ATTACH_MAX_BYTES,
  attachLimitMessage,
  isAllowedAttachmentName,
} from "@/lib/attachments";

export type PendingFile = {
  id: string;
  filename: string;
  excerpt: string;
  bytes?: number;
};

type UseAttachmentsArgs = {
  token: string;
  ensureThread: () => Promise<string | null>;
  onToast: (message: string) => void;
  maxBytes?: number;
};

export function useAttachments({
  token,
  ensureThread,
  onToast,
  maxBytes = ATTACH_MAX_BYTES,
}: UseAttachmentsArgs) {
  const [attachments, setAttachments] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);

  const clearAttachments = useCallback(() => setAttachments([]), []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((file) => file.id !== id));
  }, []);

  const attachFile = useCallback(
    async (file: File) => {
      if (!isAllowedAttachmentName(file.name)) {
        onToast(
          "Use a text, source, or PDF file (.py, .ts, .md, .json, .pdf, …).",
        );
        return;
      }
      if (file.size > maxBytes) {
        onToast(attachLimitMessage(maxBytes));
        return;
      }
      if (
        attachments.some(
          (item) => item.filename === file.name && item.bytes === file.size,
        )
      ) {
        onToast(`${file.name} is already attached.`);
        return;
      }
      const threadId = await ensureThread();
      if (!threadId) return;
      setUploading(true);
      try {
        const body = new FormData();
        body.append("file", file);
        const response = await apiFetch(
          `/threads/${threadId}/attachments`,
          token,
          { method: "POST", body },
        );
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          const detail = payload.detail;
          onToast(
            typeof detail === "string"
              ? detail
              : Array.isArray(detail)
                ? detail
                    .map((item: { msg?: string }) => item.msg)
                    .filter(Boolean)
                    .join(" ") || "Could not attach that file"
                : "Could not attach that file",
          );
          return;
        }
        const saved = payload.data as PendingFile;
        setAttachments((prev) => [
          ...prev,
          {
            id: saved.id,
            filename: saved.filename,
            excerpt: saved.excerpt,
            bytes: file.size,
          },
        ]);
        onToast(
          `Attached ${saved.filename} (${saved.excerpt.length.toLocaleString()} chars context)`,
        );
      } finally {
        setUploading(false);
      }
    },
    [attachments, ensureThread, maxBytes, onToast, token],
  );

  return {
    attachments,
    uploading,
    clearAttachments,
    removeAttachment,
    attachFile,
    setAttachments,
  };
}
