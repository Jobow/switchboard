"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ResponseCard from "@/components/shared/ResponseCard";
import {
  apiFetch,
  getApiBase,
  profileLabel,
  routeLabel,
  type ProfileChoice,
  type RouteChoice,
} from "@/lib/api";
import { readSse } from "@/lib/sse";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import type { ChatMessage, ThreadSummary } from "@/components/chat/types";
import ThreadSidebar from "./ThreadSidebar";
import ChatComposer from "./ChatComposer";
import ModelParametersPanel from "./ModelParametersPanel";
import {
  ATTACH_MAX_BYTES,
  isAllowedAttachmentName,
} from "@/lib/attachments";

const STARTERS = [
  {
    title: "Measure local latency",
    subtitle: "Check TTFT & tok/s on local node",
    prompt: "how much latency do I have on my local model",
  },
  {
    title: "Compare models",
    subtitle: "Local vs cloud fallback",
    prompt:
      "Compare local vs cloud for code review — when should I escalate?",
  },
];

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

type PendingFile = {
  id: string;
  filename: string;
  excerpt: string;
  bytes?: number;
};

export default function ChatApp() {
  const {
    token,
    routing,
    saveRouting,
    paramsPanelOpen,
    setParamsPanelOpen,
    refreshMeta,
  } = useApp();
  const { showToast } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  const persistMessages = useCallback(
    (threadId: string, nextMessages: ChatMessage[]) => {
      if (!token || !threadId) return;
      if (persistTimer.current) clearTimeout(persistTimer.current);
      persistTimer.current = setTimeout(() => {
        void apiFetch(`/threads/${threadId}/messages`, token, {
          method: "PUT",
          body: JSON.stringify({
            messages: nextMessages
              .filter((item) => !item.streaming && !item.error)
              .map(({ id, role, content, meta }) => ({
                id,
                role,
                content,
                meta: meta || {},
              })),
          }),
        }).then(() => loadThreads());
      }, 400);
    },
    [token, loadThreads],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setWaiting(false);
    setMessages((prev) =>
      prev.map((message) =>
        message.streaming ? { ...message, streaming: false } : message,
      ),
    );
  }, []);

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
    setThreads((prev) => [thread, ...prev.filter((item) => item.id !== thread.id)]);
    return thread.id;
  }, [activeThreadId, token]);

  const startNewChat = useCallback(async () => {
    stop();
    setMessages([]);
    setDraft("");
    setAttachments([]);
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
  }, [stop, token]);

  const loadThread = useCallback(
    async (threadId: string) => {
      stop();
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
    [stop, token],
  );

  const streamAssistant = useCallback(
    async (history: ChatMessage[], assistantId: string, threadId: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setWaiting(true);
      try {
        const response = await fetch(`${getApiBase()}/route/stream`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            route: routing.route,
            profile: routing.profile,
            temperature: routing.temperature,
            max_completion_tokens: routing.max_completion_tokens,
            messages: history
              .filter((item) => item.content.trim().length > 0)
              .map(({ role, content }) => ({ role, content })),
          }),
          signal: controller.signal,
        });
        if (response.status === 401) {
          throw new Error("Sign in again to continue.");
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        let metaRoute = "";
        let metaModel = "";

        for await (const event of readSse(response)) {
          if (event.type === "status") {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      phase: event.phase,
                      meta: {
                        ...message.meta,
                        route: event.route || message.meta?.route || metaRoute,
                        model: event.model || message.meta?.model || metaModel,
                        profile: routing.profile,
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
                      meta: {
                        ...message.meta,
                        route: event.route,
                        model: event.model,
                        profile: event.profile || routing.profile,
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
              prev.map((message) =>
                message.id === assistantId
                  ? {
                      ...message,
                      phase: "generating",
                      content: `${message.content}${event.text}`,
                    }
                  : message,
              ),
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
                      meta: {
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
                  ? { ...message, streaming: false, phase: undefined, error: event.message }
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
        abortRef.current = null;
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
    [token, routing, persistMessages, refreshMeta],
  );

  const sendText = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (waiting || uploading) return;
      if (!clean && attachments.length === 0) return;
      if (!token) return;
      const threadId = await ensureThread();
      if (!threadId) return;
      const attached = attachments
        .map((file) => `--- ${file.filename} ---\n${file.excerpt}`)
        .join("\n\n");
      const displayContent =
        clean ||
        (attachments.length > 0
          ? `Shared ${attachments.length} file${attachments.length === 1 ? "" : "s"}`
          : "");
      const modelContent = attached
        ? `${clean || "Please review the attached files."}\n\nAttached context:\n${attached}`
        : clean;
      const userMessage: ChatMessage = {
        id: newId(),
        role: "user",
        content: displayContent,
        meta:
          attachments.length > 0
            ? {
                attachments: attachments.map((file) => ({
                  filename: file.filename,
                })),
              }
            : undefined,
      };
      const assistantId = newId();
      const historyForUi = [...messages, userMessage];
      const historyForModel = [
        ...messages,
        { ...userMessage, content: modelContent },
      ];
      setMessages([
        ...historyForUi,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          thinking: "",
          phase: "thinking",
          streaming: true,
          startedAt: Date.now(),
        },
      ]);
      setDraft("");
      setAttachments([]);
      persistMessages(threadId, historyForModel);
      await streamAssistant(historyForModel, assistantId, threadId);
    },
    [
      waiting,
      token,
      ensureThread,
      messages,
      persistMessages,
      streamAssistant,
      attachments,
      uploading,
    ],
  );

  const regenerate = useCallback(
    async (assistantId: string) => {
      if (waiting || !token || !activeThreadId) return;
      const index = messages.findIndex((item) => item.id === assistantId);
      if (index < 1) return;
      let cut = index - 1;
      while (cut >= 0 && messages[cut].role !== "user") cut -= 1;
      if (cut < 0) return;
      const trimmed = messages.slice(0, cut + 1);
      const newAssistantId = newId();
      setMessages([
        ...trimmed,
        {
          id: newAssistantId,
          role: "assistant",
          content: "",
          thinking: "",
          phase: "thinking",
          streaming: true,
          startedAt: Date.now(),
        },
      ]);
      await streamAssistant(trimmed, newAssistantId, activeThreadId);
    },
    [waiting, token, activeThreadId, messages, streamAssistant],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        void startNewChat();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === ",") {
        event.preventDefault();
        setParamsPanelOpen(true);
      }
      if (event.key === "Escape" && paramsPanelOpen) {
        setParamsPanelOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startNewChat, setParamsPanelOpen, paramsPanelOpen]);

  const activeTitle =
    threads.find((thread) => thread.id === activeThreadId)?.title ||
    (messages.length === 0 ? "New chat" : "Chat");

  const gridClass = paramsPanelOpen
    ? "grid-cols-1 md:grid-cols-[256px_1fr] xl:grid-cols-[256px_1fr_300px]"
    : "grid-cols-1 md:grid-cols-[256px_1fr]";

  async function updateRoutingField<K extends keyof typeof routing>(
    key: K,
    value: (typeof routing)[K],
  ) {
    const result = await saveRouting({ ...routing, [key]: value });
    if (!result.ok) showToast(result.message);
  }

  return (
    <>
      <section
        className={`flex-1 min-h-0 bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant rounded-xl shadow-sm grid ${gridClass} overflow-hidden relative`}
      >
        <div className="md:hidden border-b border-light-outline-variant p-2">
          <button
            type="button"
            className="inline-flex items-center gap-2 px-3 py-2 rounded-full text-sm"
            onClick={() => setMobileOpen((v) => !v)}
          >
            <span className="material-symbols-outlined">menu</span>
            Threads
          </button>
          {mobileOpen ? (
            <ThreadSidebar
              threads={threads}
              activeId={activeThreadId}
              loading={threadsLoading}
              onNew={() => void startNewChat()}
              onSelect={(id) => void loadThread(id)}
              onRename={(id) => {
                const thread = threads.find((item) => item.id === id);
                setRenameId(id);
                setRenameTitle(thread?.title || "");
              }}
              onDelete={(id) => setDeleteId(id)}
            />
          ) : null}
        </div>
        <div className="hidden md:block min-h-0 overflow-hidden">
          <ThreadSidebar
            threads={threads}
            activeId={activeThreadId}
            loading={threadsLoading}
            onNew={() => void startNewChat()}
            onSelect={(id) => void loadThread(id)}
            onRename={(id) => {
              const thread = threads.find((item) => item.id === id);
              setRenameId(id);
              setRenameTitle(thread?.title || "");
            }}
            onDelete={(id) => setDeleteId(id)}
          />
        </div>

        <div className="flex flex-col justify-between bg-light-surface dark:bg-dark-surface min-w-0 min-h-0">
          <div className="px-6 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-title text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                {activeTitle}
              </h1>
              <button
                type="button"
                onClick={() => setParamsPanelOpen(!paramsPanelOpen)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-primary-soft dark:bg-dark-primary-soft text-light-on-primary-soft dark:text-dark-on-primary-soft font-label text-label-md shrink-0 hover:opacity-90"
                title="Adjust mode and temperature"
              >
                <span className="material-symbols-outlined text-sm" aria-hidden>
                  tune
                </span>
                {routeLabel(routing.route)} · {profileLabel(routing.profile)}
                <span className="font-code text-code-sm opacity-80">
                  · t{routing.temperature.toFixed(1)}
                </span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center">
                <span className="sr-only">Chat mode</span>
                <select
                  value={routing.profile}
                  className="min-w-[120px] px-3 py-1 pr-8 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md focus:outline-none focus:border-light-primary cursor-pointer"
                  onChange={(event) =>
                    void updateRoutingField(
                      "profile",
                      event.target.value as ProfileChoice,
                    )
                  }
                >
                  <option value="chat">Chat</option>
                  <option value="code">Code</option>
                  <option value="concise">Concise</option>
                </select>
              </label>
              <label className="inline-flex items-center">
                <span className="sr-only">Model routing</span>
                <select
                  value={routing.route}
                  className="min-w-[120px] px-3 py-1 pr-8 rounded-full bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-md focus:outline-none focus:border-light-primary cursor-pointer"
                  onChange={(event) =>
                    void updateRoutingField(
                      "route",
                      event.target.value as RouteChoice,
                    )
                  }
                >
                  <option value="auto">Auto (local+cloud)</option>
                  <option value="ollama">Local</option>
                  <option value="cloud">Cloud</option>
                </select>
              </label>
              <button
                type="button"
                title="Copy thread as Markdown"
                aria-label="Copy thread as Markdown"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={async () => {
                  const md = messages
                    .map(
                      (m) =>
                        `## ${m.role === "user" ? "You" : "Switchboard"}\n\n${m.content}`,
                    )
                    .join("\n\n");
                  try {
                    await navigator.clipboard.writeText(md || "");
                    showToast("Thread copied as Markdown");
                  } catch {
                    showToast("Copy failed");
                  }
                }}
              >
                <span className="material-symbols-outlined text-lg">
                  content_copy
                </span>
              </button>
            </div>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-6 py-6 flex flex-col gap-6"
            role="log"
            aria-live="off"
            aria-relevant="additions"
          >
            {messages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8 gap-4">
                <div className="flex flex-col gap-2">
                  <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tracking-tight">
                    Switchboard
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance-pretty">
                    Team chat on this host. Route prompts automatically across
                    local GPU nodes and cloud models.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full pt-2">
                  {STARTERS.map((chip) => (
                    <button
                      key={chip.title}
                      type="button"
                      className="text-left p-3 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low hover:border-light-primary dark:hover:border-dark-primary transition-colors"
                      onClick={() => void sendText(chip.prompt)}
                    >
                      <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface block">
                        {chip.title}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {chip.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6 max-w-3xl w-full mx-auto">
                {messages.map((message, index) => (
                  <ResponseCard
                    key={message.id}
                    message={message}
                    showRegenerate={
                      message.role === "assistant" &&
                      index === messages.length - 1 &&
                      !waiting
                    }
                    onCopy={async (content) => {
                      try {
                        await navigator.clipboard.writeText(content);
                        showToast("Response copied");
                      } catch {
                        // ignore
                      }
                    }}
                    onRegenerate={() => void regenerate(message.id)}
                  />
                ))}
              </div>
            )}
          </div>

          <ChatComposer
            value={draft}
            waiting={waiting}
            uploading={uploading}
            attachments={attachments.map((file) => ({
              id: file.id,
              filename: file.filename,
              excerptChars: file.excerpt.length,
              bytes: file.bytes,
            }))}
            onChange={setDraft}
            onSubmit={() => void sendText(draft)}
            onStop={stop}
            onToggleParams={() => setParamsPanelOpen(!paramsPanelOpen)}
            onRemoveAttachment={(id) =>
              setAttachments((prev) => prev.filter((file) => file.id !== id))
            }
            onAttach={async (file) => {
              if (!isAllowedAttachmentName(file.name)) {
                showToast(
                  "Use a text or source file (.py, .ts, .md, .json, …).",
                );
                return;
              }
              if (file.size > ATTACH_MAX_BYTES) {
                showToast("Files must be 512 KB or smaller.");
                return;
              }
              if (
                attachments.some(
                  (item) =>
                    item.filename === file.name && item.bytes === file.size,
                )
              ) {
                showToast(`${file.name} is already attached.`);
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
                  showToast(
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
                showToast(
                  `Attached ${saved.filename} (${saved.excerpt.length.toLocaleString()} chars context)`,
                );
              } finally {
                setUploading(false);
              }
            }}
          />
        </div>

        {paramsPanelOpen ? (
          <>
            <div className="hidden xl:contents">
              <ModelParametersPanel
                onClose={() => setParamsPanelOpen(false)}
              />
            </div>
            <div
              className="xl:hidden absolute inset-0 z-30 flex justify-end bg-slate-900/40"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setParamsPanelOpen(false);
                }
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Model settings and parameters"
                className="w-full max-w-sm h-full shadow-xl outline-none"
              >
                <ModelParametersPanel
                  className="h-full border-0"
                  onClose={() => setParamsPanelOpen(false)}
                />
              </div>
            </div>
          </>
        ) : null}
      </section>

      {renameId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setRenameId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-thread-title"
            className="w-full max-w-md rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-xl overflow-hidden"
          >
            <header className="px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2
                id="rename-thread-title"
                className="font-title text-headline-sm text-light-on-surface dark:text-dark-on-surface"
              >
                Rename chat
              </h2>
            </header>
            <div className="p-6">
              <input
                autoFocus
                className="w-full px-4 py-2.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low font-body text-body-md focus:outline-none focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary"
                value={renameTitle}
                onChange={(e) => setRenameTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setRenameId(null);
                }}
              />
            </div>
            <footer className="flex justify-end gap-2 px-6 py-4 border-t border-light-outline-variant dark:border-dark-outline-variant">
              <button
                type="button"
                className="px-4 py-2 rounded-full font-label text-label-lg text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => setRenameId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-5 py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-lg"
                onClick={() => {
                  if (!renameId || !token) return;
                  void apiFetch(`/threads/${renameId}`, token, {
                    method: "PATCH",
                    body: JSON.stringify({
                      title: renameTitle.trim() || "New chat",
                    }),
                  }).then(() => {
                    setRenameId(null);
                    void loadThreads();
                  });
                }}
              >
                Save
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {deleteId ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-thread-title"
            className="w-full max-w-md rounded-xl bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant shadow-xl overflow-hidden"
          >
            <header className="px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2
                id="delete-thread-title"
                className="font-title text-headline-sm text-light-on-surface dark:text-dark-on-surface"
              >
                Delete chat?
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                This cannot be undone.
              </p>
            </header>
            <footer className="flex justify-end gap-2 px-6 py-4">
              <button
                type="button"
                className="px-4 py-2 rounded-full font-label text-label-lg text-light-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                onClick={() => setDeleteId(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-5 py-2 rounded-full bg-light-error text-light-on-error font-label text-label-lg hover:opacity-90"
                onClick={() => {
                  if (!deleteId || !token) return;
                  void apiFetch(`/threads/${deleteId}`, token, {
                    method: "DELETE",
                  }).then(() => {
                    if (activeThreadId === deleteId) {
                      setActiveThreadId(null);
                      setMessages([]);
                    }
                    setDeleteId(null);
                    void loadThreads();
                  });
                }}
              >
                Delete
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </>
  );
}
