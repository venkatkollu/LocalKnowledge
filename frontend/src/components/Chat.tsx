import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { fetchFolders } from "@/api/folders";
import { askKnowledgeStream } from "@/api/knowledge";
import type { ChatResponse, Folder, RetrievalMode } from "@/api/types";
import { Answer } from "@/components/Answer";
import { MarkdownAnswer } from "@/components/answer/MarkdownAnswer";
import { useChatSessions } from "@/hooks/use-chat-sessions";
import { groupSessionsByDate } from "@/lib/chat-sessions";
import { createSessionId, type ChatTurn } from "@/lib/chat-sessions";
import { readStoredScope, storeScope } from "@/lib/events";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import {
  ArrowUp,
  Check,
  FolderOpen,
  History,
  Loader2,
  Paperclip,
  Plus,
  Trash2,
  X,
} from "lucide-react";

const SUGGESTIONS = [
  "Summarize the documents in this workspace",
  "What do these documents have in common?",
  "Compare the methods described in the papers",
];

const FOLDER_SUGGESTIONS = [
  "Batch all questions from every year, plus recurring and most important topics.",
  "Give an overview of what these documents are about",
  "What are the most recurring and important topics?",
];

const RETRIEVAL_MODES: { value: RetrievalMode; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Hybrid search, fused with the entity graph when entities match" },
  { value: "hybrid", label: "Hybrid", hint: "Keyword BM25 + dense vector search" },
  { value: "graph", label: "Graph", hint: "Follow entities and relations in the knowledge graph (no embedding call)" },
  { value: "hybrid_graph", label: "Hybrid + Graph", hint: "Run both retrievers and fuse the rankings" },
];
const MODE_STORAGE_KEY = "knowledgeos.retrievalMode";

function loadRetrievalMode(): RetrievalMode {
  if (typeof window === "undefined") return "auto";
  const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
  return RETRIEVAL_MODES.some((mode) => mode.value === stored)
    ? (stored as RetrievalMode)
    : "auto";
}

export function Chat({ onClose }: { onClose: () => void }) {
  const { activeSession, sessions, activeId, startNewChat, openSession, saveSession, deleteSession } =
    useChatSessions();
  const { preferences } = usePreferences();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  // The panel remounts per conversation (see AppShell), so stored turns seed
  // local state directly without a syncing effect.
  const [turns, setTurns] = useState<ChatTurn[]>(() => activeSession?.turns ?? []);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [retrievalMode, setRetrievalModeState] = useState<RetrievalMode>(loadRetrievalMode);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [foldersLoaded, setFoldersLoaded] = useState(false);
  const [folderId, setFolderIdState] = useState<string>(
    () => params.get("folder") || readStoredScope(),
  );
  const [scopeOpen, setScopeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);

  const setFolderId = useCallback((id: string) => {
    setFolderIdState(id);
    storeScope(id);
    setScopeOpen(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void fetchFolders(controller.signal)
      .then((items) => {
        if (active) setFolders(items);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setFoldersLoaded(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const requested = params.get("folder") ?? "";
    if (requested) setFolderId(requested);
  }, [params, setFolderId]);

  useEffect(() => {
    if (foldersLoaded && folderId && !folders.some((folder) => folder.id === folderId)) {
      setFolderId("");
    }
  }, [foldersLoaded, folders, folderId, setFolderId]);

  useEffect(() => {
    const onScope = (event: Event) => {
      const detail = (event as CustomEvent<{ folderId?: string }>).detail;
      const next = detail?.folderId ?? "";
      setFolderIdState(next);
      storeScope(next);
      setScopeOpen(false);
    };
    const onAsk = (event: Event) => {
      const question = (event as CustomEvent<{ question?: string }>).detail?.question ?? "";
      if (!question) return;
      setInput(question);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    };
    window.addEventListener("kos:chat-scope", onScope);
    window.addEventListener("kos:ask", onAsk);
    return () => {
      window.removeEventListener("kos:chat-scope", onScope);
      window.removeEventListener("kos:ask", onAsk);
    };
  }, []);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest(".scope-wrap")) setScopeOpen(false);
      if (!target.closest("[data-chat-history]")) setHistoryOpen(false);
      if (!target.closest(".attach-wrap")) setModeOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setScopeOpen(false);
        setHistoryOpen(false);
        setModeOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const activeFolder = folders.find((folder) => folder.id === folderId);
  const totalDocs = folders.reduce((sum, folder) => sum + folder.documents, 0);

  const setRetrievalMode = useCallback((mode: RetrievalMode) => {
    setRetrievalModeState(mode);
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Storage may be unavailable in private mode; the choice still applies.
    }
    setModeOpen(false);
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const turnsRef = useRef<ChatTurn[]>([]);
  const streamingRef = useRef("");
  const streamFrameRef = useRef<number | null>(null);

  const cancelStreamFrame = useCallback(() => {
    if (streamFrameRef.current !== null) {
      cancelAnimationFrame(streamFrameRef.current);
      streamFrameRef.current = null;
    }
  }, []);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  // Leaving a conversation abandons its in-flight request so a stale answer
  // can never land in another thread.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (streamFrameRef.current !== null) cancelAnimationFrame(streamFrameRef.current);
    },
    [],
  );

  // Keep the newest turn in view without fighting a reader who scrolled up.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      node.scrollTo({
        top: node.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [turns, pending]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    if (distance < 220) node.scrollTop = node.scrollHeight;
  }, [streaming]);

  const submit = useCallback(
    async (preset?: string) => {
      const question = (preset ?? input).trim();
      if (!question || pending) return;

      setInput("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      setPending(true);
      cancelStreamFrame();
      streamingRef.current = "";
      setStreaming("");
      setError(null);

      const controller = new AbortController();
      abortRef.current = controller;

      // The backend is stateless, so the last few turns travel with the
      // question. That is what lets "explain them in simple terms" resolve
      // against the previous answer instead of being searched on its own.
      const history = turnsRef.current
        .slice(-4)
        .flatMap((turn) => [
          { role: "user" as const, content: turn.question },
          { role: "assistant" as const, content: turn.response.answer },
        ])
        .filter((turn) => turn.content.trim());

      try {
        const response: ChatResponse = await askKnowledgeStream(
          question,
          controller.signal,
          // Batch token updates to one render per animation frame. Fast models
          // can send hundreds of tokens per second; re-rendering markdown for
          // each one made streaming feel sluggish.
          (token) => {
            streamingRef.current += token;
            if (streamFrameRef.current === null) {
              streamFrameRef.current = requestAnimationFrame(() => {
                streamFrameRef.current = null;
                setStreaming(streamingRef.current);
              });
            }
          },
          () => undefined,
          preferences.passages,
          history,
          retrievalMode,
          folderId || undefined,
        );
        const turn: ChatTurn = {
          id: createSessionId(),
          question,
          response,
          createdAt: Date.now(),
        };
        const next = [...turnsRef.current, turn];
        turnsRef.current = next;
        setTurns(next);
        saveSession(next);
      } catch (value) {
        if (!controller.signal.aborted) {
          setError(
            value instanceof Error
              ? value.message
              : "The question could not be answered right now.",
          );
        }
      } finally {
        cancelStreamFrame();
        streamingRef.current = "";
        if (!controller.signal.aborted) {
          setPending(false);
          setStreaming("");
        }
      }
    },
    [input, pending, saveSession, preferences.passages, retrievalMode, folderId, cancelStreamFrame],
  );

  const grow = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
    const element = event.target;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  };

  const keyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const suggestions = activeFolder ? FOLDER_SUGGESTIONS : SUGGESTIONS;
  const groupedHistory = groupSessionsByDate(sessions);

  return (
    <aside className="chat" id="chatPanel">
      <div className="chat-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="chat-title">Ask Knowledge</div>
              <div className="chat-sub">Grounded · cited · verified</div>
            </div>
            <button
              type="button"
              className="icon-btn sm chat-close"
              title="Close chat"
              aria-label="Close chat"
              onClick={onClose}
            >
              <X className="ico sm" />
            </button>
          </div>

          <div className="scope-wrap">
            <button
              type="button"
              className="scope"
              onClick={() => {
                setScopeOpen((value) => !value);
                setHistoryOpen(false);
              }}
              aria-expanded={scopeOpen}
              aria-label="Chat scope"
            >
              <FolderOpen className="ico sm" />
              <span className="scope-name">{activeFolder?.name ?? "All folders"}</span>
              <span className="badge">{activeFolder ? activeFolder.documents : totalDocs}</span>
              <svg className="ico sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            <div className={cn("scope-menu", scopeOpen && "open")}>
              <button
                type="button"
                className={cn("scope-opt", !activeFolder && "cur")}
                onClick={() => setFolderId("")}
              >
                <FolderOpen className="ico sm" />
                <span>All folders</span>
                <span className="n">{totalDocs}</span>
              </button>
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className={cn("scope-opt", folderId === folder.id && "cur")}
                  onClick={() => setFolderId(folder.id)}
                >
                  <FolderOpen className="ico sm" />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {folder.name}
                  </span>
                  <span className="n">{folder.documents}</span>
                </button>
              ))}
              <div className="scope-actions">
                <button
                  type="button"
                  className="scope-opt"
                  onClick={() => {
                    startNewChat();
                    setScopeOpen(false);
                    setHistoryOpen(false);
                  }}
                >
                  <Plus className="ico sm" />
                  <span>New chat</span>
                </button>
                <button
                  type="button"
                  className="scope-opt"
                  data-chat-history
                  onClick={() => {
                    setScopeOpen(false);
                    setHistoryOpen((value) => !value);
                  }}
                >
                  <History className="ico sm" />
                  <span>Chat history</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          className={cn("chat-history-menu", historyOpen && "open")}
          data-chat-history
        >
          {groupedHistory.length === 0 ? (
            <p className="palette-empty" style={{ padding: "14px 8px" }}>
              Conversations collect here as you ask questions.
            </p>
          ) : (
            groupedHistory.map((group) => (
              <div key={group.label}>
                <div className="palette-group">{group.label}</div>
                {group.sessions.map((session) => (
                  <div
                    key={session.id}
                    className={cn("history-row", session.id === activeId && "current")}
                  >
                    <button
                      type="button"
                      className="history-row"
                      onClick={() => {
                        openSession(session.id);
                        setHistoryOpen(false);
                      }}
                      style={{ padding: 0 }}
                    >
                      <span className="title">{session.title}</span>
                    </button>
                    <button
                      type="button"
                      className="history-del"
                      aria-label={`Delete conversation: ${session.title}`}
                      title="Delete conversation"
                      onClick={() => deleteSession(session.id)}
                    >
                      <Trash2 className="ico sm" />
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="chat-body scroll" ref={scrollRef}>
        {turns.length === 0 && !pending && !error ? (
          <div className="chat-empty">
            <div className="sys">No conversation yet</div>
            <p className="chat-empty-title">
              {activeFolder ? `Ask ${activeFolder.name}` : "Ask across your folders…"}
            </p>
            <p className="chat-empty-text">
              {activeFolder
                ? "Answers use only the documents in this folder. Synthesis questions read every paper in the folder, not just a few passages."
                : "Answers use only your indexed files, with the exact passages attached."}
            </p>
            <div className="chat-suggestions">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="suggest-chip"
                  onClick={() => {
                    void submit(suggestion);
                    inputRef.current?.focus();
                  }}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {turns.map((turn) => (
          <div key={turn.id} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="msg-user">{turn.question}</div>
            <Answer response={turn.response} onOpenSource={() => undefined} />
          </div>
        ))}

        {pending ? (
          <div className="msg-ai">
            {streaming ? (
              <MarkdownAnswer content={streaming} streaming />
            ) : (
              <div className="typing" aria-label="Searching your documents">
                <i />
                <i />
                <i />
              </div>
            )}
          </div>
        ) : null}

        {error ? (
          <div className="msg-ai" role="alert">
            <p style={{ color: "var(--brand-ink)", fontWeight: 600 }}>
              That question did not come back
            </p>
            <p>{error}</p>
            <button type="button" className="attach" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}
      </div>

      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="composer-box">
          <textarea
            ref={inputRef}
            value={input}
            onChange={grow}
            onKeyDown={keyDown}
            disabled={pending}
            rows={2}
            placeholder="Ask across your folders…"
            aria-label="Ask a question"
          />
          <div className="composer-foot">
            <div className="attach-wrap">
              <button
                type="button"
                className="attach"
                onClick={() => setModeOpen((value) => !value)}
                aria-expanded={modeOpen}
                title="Retrieval mode and sources"
              >
                <Paperclip className="ico sm" />
                Attach
              </button>
              <div className={cn("attach-menu", modeOpen && "open")}>
                <div className="palette-group">Retrieval mode</div>
                {RETRIEVAL_MODES.map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    className={cn("palette-item", retrievalMode === mode.value && "sel")}
                    title={mode.hint}
                    onClick={() => setRetrievalMode(mode.value)}
                  >
                    <Check
                      className={cn("ico sm", retrievalMode !== mode.value && "opacity-0")}
                    />
                    <span>{mode.label}</span>
                  </button>
                ))}
                <div className="palette-group">Sources</div>
                <button
                  type="button"
                  className="palette-item"
                  onClick={() => {
                    setModeOpen(false);
                    navigate("/documents");
                  }}
                >
                  <FolderOpen className="ico" />
                  <span>Open documents</span>
                </button>
              </div>
            </div>
            <span className="gate-note">gate 0.35</span>
            <button
              type="submit"
              className="send"
              disabled={pending || !input.trim()}
              aria-label="Send question"
              title="Send"
            >
              {pending ? (
                <Loader2 className="ico sm animate-spin" />
              ) : (
                <ArrowUp className="ico sm" strokeWidth={2.4} />
              )}
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}
