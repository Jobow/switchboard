"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import ResponseCard from "@/components/shared/ResponseCard";
import BrandMark from "@/components/shared/BrandMark";
import { apiFetch, profileLabel, routeLabel } from "@/lib/api";
import { localDownMessage, selectedLocalDown } from "@/lib/routeChoice";
import { applyReplyLength } from "@/lib/routingPresets";
import {
  continueReplyPrompt,
  longerReplyPlan,
  replyTail,
} from "@/lib/replyLength";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import type { ChatMessage } from "@/components/chat/types";
import { resolveAttachMaxBytes } from "@/lib/attachments";
import {
  applyDocumentPrompts,
  DOCUMENT_FORMATS,
  documentFormatForIntent,
  documentFormatLabel,
  documentIntent,
  shouldTreatAsDocumentTurn,
  documentMaxTokens,
  documentRequestText,
  looksLikeFileRefusal,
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
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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
  const cloudUp = Boolean(status?.cloud.up);
  const { showToast } = useToast();
  const [draft, setDraft] = useState("");
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [slowLocalHint, setSlowLocalHint] = useState(false);
  const [contextPanelOpen, setContextPanelOpen] = useState(false);
  const [documentMode, setDocumentMode] = useState(false);
  const [documentFormat, setDocumentFormat] = useState<DocumentFormatId>("md");
  const [narrowPanels, setNarrowPanels] = useState(false);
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
    const media = window.matchMedia("(max-width: 1279px)");
    const sync = () => setNarrowPanels(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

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
      const asDocument = shouldTreatAsDocumentTurn(clean, documentMode);
      const inferredDocument = asDocument && documentIntent(clean);
      const turnFormat = inferredDocument
        ? documentFormatForIntent(clean, documentFormat)
        : documentFormat;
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
                ? { document: true, document_format: turnFormat }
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
            ? { document: true, document_format: turnFormat }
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
      setDocumentMode(false);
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

  const retryAsDocument = useCallback(
    async (assistantId: string) => {
      if (waiting || !token || !activeThreadId) return;
      const index = messages.findIndex((item) => item.id === assistantId);
      if (index < 1) return;
      let cut = index - 1;
      while (cut >= 0 && messages[cut].role !== "user") cut -= 1;
      if (cut < 0) return;
      const userTurn = messages[cut];
      const format = documentFormatForIntent(
        userTurn.content,
        parseDocumentFormat(userTurn.meta?.document_format || documentFormat),
      );
      const markedUser: ChatMessage = {
        ...userTurn,
        meta: {
          ...userTurn.meta,
          document: true,
          document_format: format,
        },
      };
      const trimmed = [...messages.slice(0, cut), markedUser];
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
          meta: { document: true, document_format: format },
        },
      ]);
      persistMessages(activeThreadId, trimmed);
      await streamAssistant(
        applyDocumentPrompts(trimmed),
        newAssistantId,
        activeThreadId,
        undefined,
        {
          max_completion_tokens: documentMaxTokens(
            routing.max_completion_tokens,
          ),
        },
      );
    },
    [
      waiting,
      token,
      activeThreadId,
      messages,
      documentFormat,
      setMessages,
      persistMessages,
      streamAssistant,
      routing.max_completion_tokens,
    ],
  );

  const continueLonger = useCallback(
    async (assistantId: string, tokens: number) => {
      if (waiting || !token || !activeThreadId) return;
      const index = messages.findIndex((item) => item.id === assistantId);
      if (index < 1) return;
      const assistant = messages[index];
      const prefix = assistant.content;
      if (!prefix.trim()) return;
      let cut = index - 1;
      while (cut >= 0 && messages[cut].role !== "user") cut -= 1;
      if (cut < 0) return;
      const documentTurn = Boolean(messages[cut]?.meta?.document);
      const history = [
        ...applyDocumentPrompts(messages.slice(0, index + 1)),
        {
          id: newId(),
          role: "user" as const,
          content: continueReplyPrompt(replyTail(prefix), documentTurn),
        },
      ];
      setMessages((prev) =>
        prev.map((item) =>
          item.id === assistantId
            ? {
                ...item,
                streaming: true,
                phase: "routing",
                error: undefined,
                startedAt: Date.now(),
              }
            : item,
        ),
      );
      await streamAssistant(
        history,
        assistantId,
        activeThreadId,
        cloudUp ? "cloud" : undefined,
        { max_completion_tokens: cloudUp ? Math.max(tokens, 2048) : tokens },
        prefix,
      );
    },
    [
      waiting,
      token,
      activeThreadId,
      messages,
      setMessages,
      streamAssistant,
      cloudUp,
    ],
  );

  const makeLonger = useCallback(
    async (assistantId: string) => {
      if (waiting) return;
      const message = messages.find((item) => item.id === assistantId);
      const currentCap =
        message?.meta?.max_completion_tokens ?? routing.max_completion_tokens;
      const plan = longerReplyPlan(currentCap);
      if (plan.action === "continue") {
        showToast(
          cloudUp
            ? "Continuing the reply on cloud."
            : "Continuing the reply from where it stopped.",
        );
        try {
          await continueLonger(assistantId, plan.tokens);
        } catch (err: unknown) {
          showToast(
            err instanceof Error
              ? err.message
              : "Could not continue the longer reply.",
          );
        }
        return;
      }
      const next = applyReplyLength(
        routing,
        plan.tokens <= 512 ? "medium" : "long",
      );
      const saved = await saveRouting(next);
      if (!saved.ok) {
        showToast(saved.message || "Could not raise reply length.");
        return;
      }
      showToast(
        `Reply length set to ${plan.tokens <= 512 ? "Medium" : "Long"}.`,
      );
      try {
        await regenerate(assistantId, undefined, {
          max_completion_tokens: plan.tokens,
        });
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : "Could not regenerate with a longer reply.",
        );
      }
    },
    [
      waiting,
      messages,
      routing,
      saveRouting,
      showToast,
      regenerate,
      continueLonger,
      cloudUp,
    ],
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
      setMobileOpen(false);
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
        <div className="hidden md:flex w-[15.5rem] shrink-0 min-h-0">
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
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      setParamsPanelOpen(false);
                      setRoutingOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-light-surface/80 dark:bg-dark-surface/80 border border-light-outline-variant/70 dark:border-dark-outline-variant/70 text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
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
                </TooltipTrigger>
                <TooltipContent>Change routing</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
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
                </TooltipTrigger>
                <TooltipContent>Copy thread as Markdown</TooltipContent>
              </Tooltip>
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
              <div className="flex-1 flex flex-col items-center justify-center text-center max-w-5xl w-full mx-auto py-8 gap-5 sb-fade-in">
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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-3 w-full">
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
              <div className="flex flex-col gap-6 max-w-5xl w-full mx-auto pb-4">
                {messages.map((message, index) => (
                  <div key={message.id} className="sb-rise">
                    <ResponseCard
                      message={message}
                      userText={
                        [...messages.slice(0, index)]
                          .reverse()
                          .find((item) => item.role === "user")?.content
                      }
                      hasAttachments={messages.some(
                        (item) => (item.meta?.attachments?.length || 0) > 0,
                      )}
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
                      downloadFormats={
                        message.role === "assistant" &&
                        message.meta?.document &&
                        message.content &&
                        !message.streaming
                          ? DOCUMENT_FORMATS
                          : undefined
                      }
                      onDownloadFormat={
                        message.role === "assistant" &&
                        message.meta?.document &&
                        message.content &&
                        !message.streaming
                          ? (format) => {
                              triggerDocumentDownload(message.content, format);
                              showToast(
                                `${documentFormatLabel(format)} document downloaded`,
                              );
                            }
                          : undefined
                      }
                      onRetryAsDocument={
                        message.role === "assistant" &&
                        !message.streaming &&
                        !message.meta?.document &&
                        looksLikeFileRefusal(message.content) &&
                        (message.meta?.route === "ollama" ||
                          message.meta?.route === "unsloth" ||
                          !message.meta?.route)
                          ? () => void retryAsDocument(message.id)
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
            <div className="hidden xl:flex w-[17rem] shrink-0 min-h-0 sb-panel-in">
              <ModelParametersPanel
                className="w-full h-full bg-light-surface/80 dark:bg-dark-surface/70 backdrop-blur-md"
                onClose={() => setParamsPanelOpen(false)}
              />
            </div>
            <Sheet
              open={paramsPanelOpen && narrowPanels}
              onOpenChange={(open) => setParamsPanelOpen(open)}
            >
              <SheetContent side="right" className="w-full p-0 sm:max-w-sm">
                <SheetHeader className="sr-only">
                  <SheetTitle>Model settings and parameters</SheetTitle>
                  <SheetDescription>
                    Adjust sampling and reply length for this chat.
                  </SheetDescription>
                </SheetHeader>
                <ModelParametersPanel
                  className="h-full border-0"
                  onClose={() => setParamsPanelOpen(false)}
                />
              </SheetContent>
            </Sheet>
          </>
        ) : null}

        {contextPanelOpen ? (
          <>
            <div className="hidden xl:flex w-[17rem] shrink-0 min-h-0 sb-panel-in">
              <ContextPanel
                token={token}
                threadId={activeThreadId}
                messages={messages}
                threadSummary={activeThread?.summary_text}
                className="w-full h-full bg-light-surface/80 dark:bg-dark-surface/70 backdrop-blur-md"
                onClose={() => setContextPanelOpen(false)}
              />
            </div>
            <Sheet
              open={contextPanelOpen && narrowPanels}
              onOpenChange={(open) => setContextPanelOpen(open)}
            >
              <SheetContent side="right" className="w-full p-0 sm:max-w-sm">
                <SheetHeader className="sr-only">
                  <SheetTitle>Context used for this chat</SheetTitle>
                  <SheetDescription>
                    Tokens, dropped turns, and included documents.
                  </SheetDescription>
                </SheetHeader>
                <ContextPanel
                  token={token}
                  threadId={activeThreadId}
                  messages={messages}
                  threadSummary={activeThread?.summary_text}
                  className="h-full border-0"
                  onClose={() => setContextPanelOpen(false)}
                />
              </SheetContent>
            </Sheet>
          </>
        ) : null}

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent
            side="left"
            className="w-[min(100%,15.5rem)] p-0 sm:max-w-[15.5rem] md:hidden"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Threads</SheetTitle>
              <SheetDescription>Open a previous chat.</SheetDescription>
            </SheetHeader>
            <ThreadSidebar {...threadProps} />
          </SheetContent>
        </Sheet>
      </section>

      <Dialog
        open={Boolean(renameId)}
        onOpenChange={(open) => {
          if (!open) setRenameId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename chat</DialogTitle>
            <DialogDescription>
              Give this thread a name you will recognize in the sidebar.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={renameTitle}
            onChange={(e) => setRenameTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && renameId && renameTitle.trim()) {
                e.preventDefault();
                void renameThread(renameId, renameTitle).then(() =>
                  setRenameId(null),
                );
              }
            }}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => setRenameId(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              onClick={() => {
                if (!renameId) return;
                void renameThread(renameId, renameTitle).then(() =>
                  setRenameId(null),
                );
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteId)}
        kind="chat-delete"
        name={threads.find((thread) => thread.id === deleteId)?.title}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
        onConfirm={() => {
          if (!deleteId) return;
          void deleteThread(deleteId).then(() => setDeleteId(null));
        }}
      />
    </>
  );
}
