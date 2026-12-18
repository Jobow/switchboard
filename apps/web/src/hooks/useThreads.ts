"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { ChatMessage, ThreadSummary } from "@/components/chat/types";

type UseThreadsArgs = {
  token: string;
  onStop?: () => void;
};

export function useThreads({ token, onStop }: UseThreadsArgs) {
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);

  const loadThreads = useCallback(async () => {
    if (!token) {
      setThreads([]);
      return;
    }
    setThreadsLoading(true);
    try {
      const response = await apiFetch("/threads", token);
      if (response.ok) {
        const body = await response.json();
        setThreads(body.data as ThreadSummary[]);
      }
    } finally {
      setThreadsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const ensureThread = useCallback(async (): Promise<string | null> => {
    if (activeThreadId) return activeThreadId;
    if (!token) return null;
    const response = await apiFetch("/threads", token, {
      method: "POST",
      body: JSON.stringify({ title: "New chat" }),
    });
    if (!response.ok) return null;
    const body = await response.json();
    const thread = body.data as ThreadSummary;
    setActiveThreadId(thread.id);
    setThreads((prev) => [
      thread,
      ...prev.filter((item) => item.id !== thread.id),
    ]);
    return thread.id;
  }, [activeThreadId, token]);

  const startNewChat = useCallback(async () => {
    onStop?.();
    setMessages([]);
    if (!token) {
      setActiveThreadId(null);
      return;
    }
    const response = await apiFetch("/threads", token, {
      method: "POST",
      body: JSON.stringify({ title: "New chat" }),
    });
    if (!response.ok) return;
    const body = await response.json();
    const thread = body.data as ThreadSummary;
    setActiveThreadId(thread.id);
    setThreads((prev) => [thread, ...prev]);
  }, [onStop, token]);

  const loadThread = useCallback(
    async (threadId: string) => {
      onStop?.();
      if (!token) return;
      const response = await apiFetch(`/threads/${threadId}`, token);
      if (!response.ok) return;
      const body = await response.json();
      const rows = body.data.messages as Array<{
        id: string;
        role: "user" | "assistant";
        content: string;
        meta?: ChatMessage["meta"];
      }>;
      setActiveThreadId(threadId);
      setMessages(
        rows.map((row) => ({
          id: row.id,
          role: row.role,
          content: row.content,
          meta: row.meta,
        })),
      );
      setMobileOpen(false);
    },
    [onStop, token],
  );

  const renameThread = useCallback(
    async (threadId: string, title: string) => {
      if (!token) return;
      await apiFetch(`/threads/${threadId}`, token, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim() || "New chat" }),
      });
      await loadThreads();
    },
    [token, loadThreads],
  );

  const deleteThread = useCallback(
    async (threadId: string) => {
      if (!token) return;
      await apiFetch(`/threads/${threadId}`, token, { method: "DELETE" });
      if (activeThreadId === threadId) {
        setActiveThreadId(null);
        setMessages([]);
      }
      await loadThreads();
    },
    [token, activeThreadId, loadThreads],
  );

  return {
    threads,
    threadsLoading,
    activeThreadId,
    setActiveThreadId,
    messages,
    setMessages,
    mobileOpen,
    setMobileOpen,
    loadThreads,
    ensureThread,
    startNewChat,
    loadThread,
    renameThread,
    deleteThread,
  };
}
