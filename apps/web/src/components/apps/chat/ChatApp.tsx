"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ResponseCard from "@/components/shared/ResponseCard";
import BrandMark from "@/components/shared/BrandMark";
import { apiFetch, profileLabel, routeLabel } from "@/lib/api";
import { localDownMessage, selectedLocalDown } from "@/lib/routeChoice";
import {
  applyReplyLength,
  nextReplyLength,
  replyLengthFromTokens,
} from "@/lib/routingPresets";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import type { ChatMessage } from "@/components/chat/types";
import { resolveAttachMaxBytes } from "@/lib/attachments";
import {
  applyDocumentPrompts,
  documentFormatLabel,
  documentMaxTokens,
  documentRequestText,
  parseDocumentFormat,
  triggerDocumentDownload,
  type DocumentFormatId,
} from "@/lib/documents";
import { useAttachments } from "@/hooks/useAttachments";
import { useChatStream } from "@/hooks/useChatStream";
import { useThreads } from "@/hooks/useThreads";
import ThreadSidebar from "./ThreadSidebar";
import ChatComposer from "./ChatComposer";
import ContextPanel from "./ContextPanel";
import ModelParametersPanel from "./ModelParametersPanel";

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

export default function ChatApp() {
  const {
    token,
    routing,
    paramsPanelOpen,
    setParamsPanelOpen,
    setRoutingOpen,
    refreshMeta,
    status,
    saveRouting,
  } = useApp();
  const { showToast } = useToast();
  const [draft, setDraft] = useState("");
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [slowLocalHint, setSlowLocalHint] = useState(false);
  const [contextPanelOpen, setContextPanelOpen] = useState(false);
  const [documentMode, setDocumentMode] = useState(false);
  const [documentFormat, setDocumentFormat] = useState<DocumentFormatId>("md");
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const waitStartedAt = useRef<number | null>(null);
  const loadThreadsRef = useRef<() => Promise<void>>(async () => undefined);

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
        })
          .then((response) => {
            if (response.ok) void loadThreadsRef.current();
          })
          .catch(() => undefined);
      }, 400);
    },
    [token],
  );

  const stopRef = useRef<() => void>(() => undefined);

  const {
    threads,
    threadsLoading,
    activeThreadId,
    messages,
    setMessages,
    mobileOpen,
    setMobileOpen,
    loadThreads,
    ensureThread,
    startNewChat: startNewThread,
    loadThread,
    renameThread,
    deleteThread,
  } = useThreads({
    token,
    onStop: () => stopRef.current(),
  });
  const { waiting, stop, streamAssistant } = useChatStream({
    routing,
    setMessages,
    persistMessages,
    refreshMeta,
  });

  useLayoutEffect(() => {
    loadThreadsRef.current = loadThreads;
    stopRef.current = stop;
  }, [loadThreads, stop]);

  const {
    attachments,
    uploading,
    clearAttachments,
    removeAttachment,
    attachFile,
  } = useAttachments({
    token,
    ensureThread,
    onToast: showToast,
    maxBytes: resolveAttachMaxBytes(status),
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  useEffect(() => {
    if (!waiting && contextPanelOpen) {
      void loadThreads();
    }
  }, [waiting, contextPanelOpen, loadThreads]);

  useEffect(() => {
    if (!waiting) {
      waitStartedAt.current = null;
      setSlowLocalHint(false);
      return;
    }
    waitStartedAt.current = Date.now();
    const id = window.setInterval(() => {
      const started = waitStartedAt.current;
      if (!started) return;
      const streamingMsg = messages.find((m) => m.streaming && !m.content);
      const routeHint = streamingMsg?.meta?.route || routing.route;
      const onLocal =
        routeHint === "ollama" ||
        routeHint === "unsloth" ||
        (routeHint === "auto" && !streamingMsg?.meta?.route);
      if (streamingMsg && onLocal && Date.now() - started > 12_000) {
        setSlowLocalHint(true);
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [waiting, messages, routing.route]);

  const startNewChat = useCallback(async () => {
    setDraft("");
    setDocumentMode(false);
    clearAttachments();
    await startNewThread();
  }, [clearAttachments, startNewThread]);

  const sendText = useCallback(
    async (text: string, routeOverride?: "cloud") => {
      const clean = text.trim();
      if (waiting || uploading) return;
      if (!clean && attachments.length === 0) return;
      if (!token) return;
      const threadId = await ensureThread();
      if (!threadId) return;
      if (messages.length === 0) {
        const title = clean.split("\n")[0]?.trim().slice(0, 80);
        if (title) void renameThread(threadId, title);
      }
      const asDocument = documentMode;
      const displayContent = asDocument
        ? documentRequestText(clean, attachments.length > 0)
        : clean ||
          (attachments.length > 0
            ? `Shared ${attachments.length} file${attachments.length === 1 ? "" : "s"}`
            : "");
      const modelContent = asDocument
        ? documentRequestText(clean, attachments.length > 0)
        : clean ||
          (attachments.length > 0 ? "Please review the attached files." : "");
      const userMeta =
        attachments.length > 0 || asDocument
          ? {
              ...(attachments.length > 0
                ? {
                    attachments: attachments.map((file) => ({
                      id: file.id,
                      filename: file.filename,
                    })),
                  }
                : {}),
              ...(asDocument
                ? { document: true, document_format: documentFormat }
                : {}),
            }
          : undefined;
      const userMessage: ChatMessage = {
        id: newId(),
        role: "user",
        content: displayContent,
        meta: userMeta,
      };
      const assistantId = newId();
      const historyForUi = [...messages, userMessage];
      const historyForModel = applyDocumentPrompts([
        ...messages,
        { ...userMessage, content: modelContent },
      ]);
      setMessages([
        ...historyForUi,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          thinking: "",
          phase: "routing",
          streaming: true,
          startedAt: Date.now(),
          meta: asDocument
            ? { document: true, document_format: documentFormat }
            : undefined,
        },
      ]);
      setDraft("");
      clearAttachments();
      persistMessages(threadId, historyForUi);
      await streamAssistant(
        historyForModel,
        assistantId,
        threadId,
        routeOverride,
        asDocument
          ? { max_completion_tokens: documentMaxTokens(routing.max_completion_tokens) }
          : undefined,
      );
    },
    [
      waiting,
      token,
      ensureThread,
      messages,
      setMessages,
      persistMessages,
      streamAssistant,
      attachments,
      uploading,
      clearAttachments,
      renameThread,
      documentMode,
      documentFormat,
      routing.max_completion_tokens,
    ],
  );

  const regenerate = useCallback(
    async (
      assistantId: string,
      routeOverride?: "cloud",
      samplingOverride?: { max_completion_tokens: number },
    ) => {
      if (waiting || !token || !activeThreadId) return;
      const index = messages.findIndex((item) => item.id === assistantId);
      if (index < 1) return;
      let cut = index - 1;
      while (cut >= 0 && messages[cut].role !== "user") cut -= 1;
      if (cut < 0) return;
      const trimmed = messages.slice(0, cut + 1);
      const documentTurn = Boolean(trimmed[cut]?.meta?.document);
      const documentFormatForTurn = parseDocumentFormat(
        trimmed[cut]?.meta?.document_format,
      );
      const newAssistantId = newId();
      setMessages([
        ...trimmed,
        {
          id: newAssistantId,
          role: "assistant",
          content: "",
          thinking: "",
          phase: "routing",
          streaming: true,
          startedAt: Date.now(),
          meta: documentTurn
            ? { document: true, document_format: documentFormatForTurn }
            : undefined,
        },
      ]);
      await streamAssistant(
        applyDocumentPrompts(trimmed),
        newAssistantId,
        activeThreadId,
        routeOverride,
        samplingOverride ??
          (documentTurn
            ? {
                max_completion_tokens: documentMaxTokens(
                  routing.max_completion_tokens,
                ),
              }
            : undefined),
      );
    },
    [
      waiting,
      token,
      activeThreadId,
      messages,
      setMessages,
      streamAssistant,
      routing.max_completion_tokens,
    ],
  );

  const forceCloud = useCallback(
    (assistantId: string) => {
      stop();
      void regenerate(assistantId, "cloud");
    },
    [stop, regenerate],
  );

  const makeLonger = useCallback(
    async (assistantId: string) => {
      if (waiting) return;
      const message = messages.find((item) => item.id === assistantId);
      const current = replyLengthFromTokens(
        message?.meta?.max_completion_tokens ?? routing.max_completion_tokens,
      );
      const nextLength = nextReplyLength(current);
      const next = applyReplyLength(routing, nextLength);
      const saved = await saveRouting(next);
      if (!saved.ok) {
        showToast(saved.message || "Could not raise reply length.");
        return;
      }
      showToast(
        `Reply length set to ${
          nextLength === "long"
            ? "Long"
            : nextLength === "medium"
              ? "Medium"
              : "Short"
        }.`,
      );
      try {
        await regenerate(assistantId, undefined, {
          max_completion_tokens: next.max_completion_tokens,
        });
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : "Could not regenerate with a longer reply.",
        );
      }
    },
    [waiting, messages, routing, saveRouting, showToast, regenerate],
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
      if (event.key === "Escape" && contextPanelOpen) {
        setContextPanelOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startNewChat, setParamsPanelOpen, paramsPanelOpen, contextPanelOpen]);

  const activeThread = threads.find((thread) => thread.id === activeThreadId);
  const activeTitle =
    activeThread?.title ||
    (messages.length === 0 ? "New chat" : "Chat");
  const currentRouteLabel = `${routeLabel(routing.route)} · ${profileLabel(routing.profile)}`;

  const localDown = selectedLocalDown(status, routing.route);
  const cloudUp = Boolean(status?.cloud.up);
  const streamingLocal = messages.some(
    (m) =>
      m.streaming &&
      (m.meta?.route === "ollama" ||
        m.meta?.route === "unsloth" ||
        (!m.meta?.route && routing.route !== "cloud")),
  );

  const threadProps = {
    threads,
    activeId: activeThreadId,
    loading: threadsLoading,
    onNew: () => void startNewChat(),
    onSelect: (id: string) => {
      setDocumentMode(false);
      void loadThread(id);
    },
    onRename: (id: string) => {
      const thread = threads.find((item) => item.id === id);
      setRenameId(id);
      setRenameTitle(thread?.title || "");
    },
    onDelete: (id: string) => setDeleteId(id),
  };

  return (
    <>
      <section className="flex-1 min-h-0 flex overflow-hidden relative">
        <div className="hidden md:flex w-[17.5rem] shrink-0 min-h-0">
          <div className="w-full min-h-0 overflow-hidden">
            <ThreadSidebar {...threadProps} />
          </div>
        </div>

        <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          <header className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl bg-light-surface/80 dark:bg-dark-surface/80 border border-light-outline-variant/70 dark:border-dark-outline-variant/70"
                aria-label="Open threads"
                onClick={() => setMobileOpen(true)}
              >
                <span className="material-symbols-outlined text-lg">menu</span>
              </button>
              <div className="min-w-0">
                <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {currentRouteLabel}
                </p>
                <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface truncate">
                  {activeTitle}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setParamsPanelOpen(false);
                  setRoutingOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-light-surface/80 dark:bg-dark-surface/80 border border-light-outline-variant/70 dark:border-dark-outline-variant/70 text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
                title="Change routing"
                aria-haspopup="dialog"
                aria-label={`Change routing, currently ${routeLabel(routing.route)} · ${profileLabel(routing.profile)}`}
              >
                <span className="material-symbols-outlined text-sm" aria-hidden>
                  alt_route
                </span>
                <span className="hidden sm:inline">
                  {routeLabel(routing.route)} · {profileLabel(routing.profile)}
                </span>
              </button>
              <button
                type="button"
                title="Copy thread as Markdown"
                aria-label="Copy thread as Markdown"
                disabled={messages.length === 0}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface/80 dark:hover:bg-dark-surface/80 disabled:opacity-40"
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
          </header>

          {localDown ? (
            <div
              className="mx-4 sm:mx-6 mb-2 rounded-2xl border border-warning-container bg-warning-container/50 px-4 py-2.5 font-body text-body-sm sb-rise"
              role="status"
            >
              {localDownMessage(status, routing.route)}
            </div>
          ) : null}

          {slowLocalHint && streamingLocal && cloudUp ? (
            <div
              className="mx-4 sm:mx-6 mb-2 rounded-2xl border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface/80 dark:bg-dark-surface/70 px-4 py-2.5 font-body text-body-sm flex flex-wrap items-center justify-between gap-2 sb-rise"
              role="status"
            >
              <span>Local reply is taking a while.</span>
              <button
                type="button"
                className="px-3 py-1 rounded-xl bg-brand-navy text-on-brand-navy font-label text-label-md"
                onClick={() => {
                  const streaming = messages.find((m) => m.streaming);
                  if (streaming) forceCloud(streaming.id);
                }}
              >
                Force cloud
              </button>
            </div>
          ) : null}

          <div
            ref={scrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 flex flex-col gap-6"
            role="log"
            aria-live="off"
            aria-relevant="additions"
          >
            {messages.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center max-w-xl mx-auto py-10 gap-6 sb-fade-in">
                <div className="flex flex-col items-center gap-3">
                  <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-navy text-on-brand-navy shadow-lg ring-1 ring-white/10">
                    <BrandMark tone="on-brand" decorative className="h-9 w-9" />
                  </span>
                  <h2 className="font-headline text-display-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
                    Switchboard
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance-pretty max-w-md">
                    Next prompt uses {routeLabel(routing.route)}. Start a thread
                    or pick a starter.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                  {STARTERS.map((chip) => (
                    <button
                      key={chip.title}
                      type="button"
                      className="group text-left p-4 rounded-2xl bg-light-surface/85 dark:bg-dark-surface/65 border border-light-outline-variant/60 dark:border-dark-outline-variant/60 hover:border-light-primary/50 dark:hover:border-dark-primary/50 hover:shadow-md transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary/50"
                      onClick={() => void sendText(chip.prompt)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                          {chip.title}
                        </span>
                        <span
                          className="material-symbols-outlined text-base text-light-on-surface-variant opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                          aria-hidden
                        >
                          arrow_forward
                        </span>
                      </div>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block mt-0.5">
                        {chip.subtitle}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-7 max-w-3xl w-full mx-auto pb-4">
                {messages.map((message, index) => (
                  <div key={message.id} className="sb-rise">
                    <ResponseCard
                      message={message}
                      showRegenerate={
                        message.role === "assistant" &&
                        index === messages.length - 1 &&
                        !waiting
                      }
                      cloudAvailable={cloudUp}
                      onCopy={async (content) => {
                        try {
                          await navigator.clipboard.writeText(content);
                          showToast("Response copied");
                        } catch {
                          // ignore
                        }
                      }}
                      onRegenerate={() => void regenerate(message.id)}
                      onForceCloud={
                        message.streaming ||
                        Boolean(message.error) ||
                        message.meta?.route === "ollama" ||
                        message.meta?.route === "unsloth"
                          ? () => forceCloud(message.id)
                          : undefined
                      }
                      onMakeLonger={
                        message.role === "assistant" && !waiting
                          ? () => void makeLonger(message.id)
                          : undefined
                      }
                      onDownload={
                        message.role === "assistant" &&
                        message.meta?.document &&
                        message.content &&
                        !message.streaming
                          ? () => {
                              const format = parseDocumentFormat(
                                message.meta?.document_format,
                              );
                              triggerDocumentDownload(message.content, format);
                              showToast(
                                `${documentFormatLabel(format)} document downloaded`,
                              );
                            }
                          : undefined
                      }
                      downloadLabel={
                        message.role === "assistant" && message.meta?.document
                          ? `Download ${documentFormatLabel(
                              parseDocumentFormat(message.meta.document_format),
                            )}`
                          : undefined
                      }
                    />
                  </div>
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
            documentMode={documentMode}
            onToggleDocument={() => setDocumentMode((open) => !open)}
            documentFormat={documentFormat}
            onDocumentFormat={setDocumentFormat}
            onOpenRouting={() => {
              setParamsPanelOpen(false);
              setContextPanelOpen(false);
              setRoutingOpen(true);
            }}
            routeLabel={routeLabel(routing.route)}
            onToggleParams={() => {
              setRoutingOpen(false);
              setContextPanelOpen(false);
              setParamsPanelOpen(!paramsPanelOpen);
            }}
            onToggleContext={() => {
              setRoutingOpen(false);
              setParamsPanelOpen(false);
              setContextPanelOpen((open) => !open);
            }}
            contextOpen={contextPanelOpen}
            onRemoveAttachment={removeAttachment}
            onAttach={(file) => void attachFile(file)}
          />
        </div>

        {paramsPanelOpen ? (
          <>
            <div className="hidden xl:flex w-[19rem] shrink-0 min-h-0 sb-panel-in">
              <ModelParametersPanel
                className="w-full h-full bg-light-surface/80 dark:bg-dark-surface/70 backdrop-blur-md"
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
                className="w-full max-w-sm h-full shadow-xl outline-none sb-panel-in"
              >
                <ModelParametersPanel
                  className="h-full border-0"
                  onClose={() => setParamsPanelOpen(false)}
                />
              </div>
            </div>
          </>
        ) : null}

        {contextPanelOpen ? (
          <>
            <div className="hidden xl:flex w-[19rem] shrink-0 min-h-0 sb-panel-in">
              <ContextPanel
                token={token}
                threadId={activeThreadId}
                messages={messages}
                threadSummary={activeThread?.summary_text}
                className="w-full h-full bg-light-surface/80 dark:bg-dark-surface/70 backdrop-blur-md"
                onClose={() => setContextPanelOpen(false)}
              />
            </div>
            <div
              className="xl:hidden absolute inset-0 z-30 flex justify-end bg-slate-900/40"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setContextPanelOpen(false);
                }
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Context used for this chat"
                className="w-full max-w-sm h-full shadow-xl outline-none sb-panel-in"
              >
                <ContextPanel
                  token={token}
                  threadId={activeThreadId}
                  messages={messages}
                  threadSummary={activeThread?.summary_text}
                  className="h-full border-0"
                  onClose={() => setContextPanelOpen(false)}
                />
              </div>
            </div>
          </>
        ) : null}

        {mobileOpen ? (
          <div
            className="md:hidden absolute inset-0 z-40 flex bg-slate-900/40"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setMobileOpen(false);
            }}
          >
            <div className="w-[min(100%,18rem)] h-full shadow-xl sb-panel-in bg-light-background dark:bg-dark-background">
              <ThreadSidebar {...threadProps} />
            </div>
          </div>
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
                  if (e.key === "Enter" && renameId && renameTitle.trim()) {
                    e.preventDefault();
                    void renameThread(renameId, renameTitle).then(() =>
                      setRenameId(null),
                    );
                  }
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
                  if (!renameId) return;
                  void renameThread(renameId, renameTitle).then(() =>
                    setRenameId(null),
                  );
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
                  if (!deleteId) return;
                  void deleteThread(deleteId).then(() => setDeleteId(null));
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
