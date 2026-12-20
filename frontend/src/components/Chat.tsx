import { useCallback, useEffect, useRef, useState } from "react";

import { askKnowledgeStream } from "@/api/knowledge";
import type { ChatResponse, RetrievalMode } from "@/api/types";
import { Answer } from "@/components/Answer";
import { GraphLines } from "@/components/GraphLines";
import { MarkdownAnswer } from "@/components/answer/MarkdownAnswer";
import { useChatSessions } from "@/hooks/use-chat-sessions";
import { createSessionId, type ChatTurn } from "@/lib/chat-sessions";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { ArrowUp, Loader2 } from "lucide-react";

const SUGGESTIONS = [
  "Summarize the documents in this workspace",
  "What do these documents have in common?",
  "Compare the methods described in the papers",
];

const PHASE_LABEL = {
  searching: "Searching your documents",
  writing: "Writing the answer",
} as const;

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
  return RETRIEVAL_MODES.some((mode) => mode.value === stored) ? (stored as RetrievalMode) : "auto";
}

function EmptyState({ onPick }: { onPick: (question: string) => void }) {
  return (
    <div className="relative flex min-h-[58vh] flex-col items-center justify-center px-2 py-10 text-center">
      <GraphLines className="pointer-events-none absolute inset-x-0 top-8 mx-auto h-28 w-full max-w-sm opacity-70" />
      <div className="kos-rise relative max-w-lg">
        <p className="text-[10.5px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
          Local · private · grounded
        </p>
        <h1 className="mt-3 text-[26px] leading-tight font-semibold tracking-tight sm:text-[30px]">
          Ask your documents anything
        </h1>
        <p className="mx-auto mt-2.5 max-w-md text-[13.5px] leading-6 text-muted-foreground">
          Every answer is built only from your indexed files, with the exact
          passages attached.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onPick(suggestion)}
              className="rounded-full border border-border bg-card px-3.5 py-1.5 text-[12px] text-muted-foreground transition-colors duration-[var(--dur-quick)] hover:border-foreground/20 hover:bg-accent hover:text-accent-foreground"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Chat() {
  const { activeSession, saveSession } = useChatSessions();
  const { preferences } = usePreferences();

  // The page remounts per conversation (see KnowledgeOS), so the stored turns
  // can seed local state directly without a syncing effect.
  const [turns, setTurns] = useState<ChatTurn[]>(
    () => activeSession?.turns ?? [],
  );
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [phase, setPhase] = useState<keyof typeof PHASE_LABEL>("searching");
  const [candidates, setCandidates] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retrievalMode, setRetrievalModeState] = useState<RetrievalMode>(loadRetrievalMode);

  const setRetrievalMode = useCallback((mode: RetrievalMode) => {
    setRetrievalModeState(mode);
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Storage may be unavailable in private mode; the choice still applies.
    }
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const turnsRef = useRef<ChatTurn[]>([]);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  // Leaving a conversation abandons its in-flight request so a stale answer
  // can never land in another thread.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the newest turn in view without fighting a reader who scrolled up.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      node.scrollTo({
        top: node.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
          .matches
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

  useEffect(() => {
    if (!pending) return;
    const startedAt = Date.now();
    const clock = window.setInterval(
      () => setElapsed((Date.now() - startedAt) / 1000),
      200,
    );
    return () => window.clearInterval(clock);
  }, [pending]);

  const submit = useCallback(
    async (preset?: string) => {
      const question = (preset ?? input).trim();
      if (!question || pending) return;

      setInput("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      setPending(true);
      setStreaming("");
      setError(null);
      setPhase("searching");
      setCandidates(null);
      setElapsed(0);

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
          (token) => setStreaming((current) => current + token),
          (progress) => {
            if (progress.phase === "retrieved") {
              setCandidates(progress.citations ?? 0);
            } else {
              setPhase("writing");
            }
          },
          preferences.passages,
          history,
          retrievalMode,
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
        if (!controller.signal.aborted) {
          setPending(false);
          setStreaming("");
        }
      }
    },
    [input, pending, saveSession, preferences.passages, retrievalMode],
  );

  const grow = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
    const element = event.target;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`;
  };

  const keyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const empty = turns.length === 0 && !pending && !error;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        className="kos-scroll min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-3xl px-5 pt-8 pb-8 sm:px-6 sm:pt-10">
          {empty ? (
            <EmptyState
              onPick={(question) => {
                void submit(question);
                inputRef.current?.focus();
              }}
            />
          ) : null}

          <div className="space-y-8">
            {turns.map((turn) => (
              <div key={turn.id} className="kos-rise space-y-4">
                <div className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[14px] leading-6 text-secondary-foreground">
                    {turn.question}
                  </p>
                </div>
                <Answer response={turn.response} onOpenSource={() => undefined} />
              </div>
            ))}

            {pending ? (
              <div className="kos-fade space-y-4">
                <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--term-ok)]" />
                  <span>{PHASE_LABEL[phase]}</span>
                  {candidates !== null ? (
                    <span className="text-muted-foreground/60">
                      · {candidates} passage{candidates === 1 ? "" : "s"}
                    </span>
                  ) : null}
                  <span className="ml-auto font-mono text-[10.5px] tabular-nums text-muted-foreground/60">
                    {elapsed.toFixed(1)}s
                  </span>
                </div>
                {streaming ? (
                  <MarkdownAnswer content={streaming} streaming />
                ) : null}
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="kos-fade rounded-xl border border-[var(--term-bad)]/35 bg-[var(--term-bad)]/8 px-4 py-3"
              >
                <p className="text-[12.5px] font-medium text-[var(--term-bad)]">
                  That question did not come back
                </p>
                <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="mt-2 text-[11.5px] text-foreground/80 underline underline-offset-2 hover:text-foreground"
                >
                  Dismiss
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-border bg-background/85 px-4 py-3 backdrop-blur">
        <form
          className="mx-auto w-full max-w-3xl"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-border bg-card px-2.5 py-2 transition-[border-color,box-shadow] duration-[var(--dur-soft)] focus-within:border-ring/50 focus-within:ring-2 focus-within:ring-ring/15">
            <textarea
              ref={inputRef}
              value={input}
              onChange={grow}
              onKeyDown={keyDown}
              disabled={pending}
              rows={1}
              placeholder="Ask about your indexed documents…"
              aria-label="Ask a question"
              className="max-h-40 min-h-[34px] flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[14px] leading-6 outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={pending || !input.trim()}
              aria-label="Send question"
              className={cn(
                "mb-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground transition-[transform,opacity] duration-[var(--dur-quick)]",
                "hover:opacity-90 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35",
              )}
            >
              {pending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowUp className="size-4" strokeWidth={2.4} />
              )}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Retrieval mode">
            <span className="text-[10px] font-medium tracking-[0.14em] text-muted-foreground/70 uppercase">
              Retrieval
            </span>
            {RETRIEVAL_MODES.map((mode) => (
              <button
                key={mode.value}
                type="button"
                title={mode.hint}
                disabled={pending}
                aria-pressed={retrievalMode === mode.value}
                onClick={() => setRetrievalMode(mode.value)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[10.5px] transition-colors duration-[var(--dur-quick)] disabled:opacity-60",
                  retrievalMode === mode.value
                    ? "border-foreground/30 bg-accent text-accent-foreground"
                    : "border-border bg-transparent text-muted-foreground hover:bg-accent/60 hover:text-accent-foreground",
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-center text-[10.5px] text-muted-foreground/70">
            Answers are grounded in your documents and always cite their
            sources. Shift + Enter for a new line.
          </p>
        </form>
      </div>
    </div>
  );
}
