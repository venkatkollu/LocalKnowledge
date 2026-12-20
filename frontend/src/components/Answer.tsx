import type { ChatResponse, Citation } from "@/api/types";
import { sendFeedback } from "@/api/feedback";
import { MarkdownAnswer } from "@/components/answer/MarkdownAnswer";
import { citationLocation, formatLatency } from "@/components/answer/source-utils";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { Check, Copy, ThumbsDown, ThumbsUp } from "lucide-react";
import { useMemo, useState } from "react";

/**
 * Backend decisions. `answer`, `answer_with_uncertainty` and `abstain` cover the
 * retrieval pipeline; the catalog, greeting and provider-failure paths report
 * their own outcomes and should not be presented as a cited answer.
 */
const DECISION: Record<string, { label: string; className: string }> = {
  answer: {
    label: "Answer",
    className:
      "border-[var(--term-ok)]/35 bg-[var(--term-ok)]/10 text-[var(--term-ok)]",
  },
  answer_with_uncertainty: {
    label: "Partial evidence",
    className:
      "border-[var(--term-warn)]/40 bg-[var(--term-warn)]/10 text-[var(--term-warn)]",
  },
  abstain: {
    label: "No grounded answer",
    className:
      "border-[var(--term-bad)]/35 bg-[var(--term-bad)]/8 text-[var(--term-bad)]",
  },
  metadata_answer: {
    label: "Catalog lookup",
    className: "border-border bg-muted/60 text-muted-foreground",
  },
  conversational: {
    label: "Conversation",
    className: "border-border bg-muted/60 text-muted-foreground",
  },
  generation_unavailable: {
    label: "Provider unavailable",
    className:
      "border-[var(--term-warn)]/40 bg-[var(--term-warn)]/10 text-[var(--term-warn)]",
  },
};

const ACTION =
  "grid size-7 place-items-center rounded-lg text-muted-foreground transition-colors duration-[var(--dur-quick)] hover:bg-accent hover:text-accent-foreground";

function basename(value: string): string {
  return value.toLowerCase().split(/[\\/]/).pop() ?? value.toLowerCase();
}

/**
 * Which retrieved passages the answer text actually points at. Numeric markers
 * (`[1]`, `[2, 3]`) are the current contract; the filename forms are kept for
 * cached answers produced before the numeric prompt.
 */
function citedIndices(answer: string, sources: Citation[]): Set<number> {
  const cited = new Set<number>();

  for (const match of answer.matchAll(/\[(\d{1,2}(?:\s*[,;–-]\s*\d{1,2})*)\]/g)) {
    for (const part of match[1].split(/\s*[,;]\s*/)) {
      const range = /^(\d{1,2})\s*[–-]\s*(\d{1,2})$/.exec(part);
      const ids = range
        ? Array.from(
            { length: Number(range[2]) - Number(range[1]) + 1 },
            (_, offset) => Number(range[1]) + offset,
          )
        : [Number(part)];
      for (const id of ids) {
        if (id >= 1 && id <= sources.length) cited.add(id - 1);
      }
    }
  }

  for (const match of answer.matchAll(/\[([^[\]\n]{1,240})\]/g)) {
    const label = match[1];
    const name = /([^\s,;[\]]+\.[a-z0-9]{1,12})\s*:/i.exec(label)?.[1];
    if (!name) continue;
    const target = basename(name);
    sources.forEach((source, index) => {
      if (
        basename(source.filename) === target ||
        (source.path ? basename(source.path) === target : false)
      ) {
        cited.add(index);
      }
    });
  }

  return cited;
}

export function Answer({
  response,
  onOpenSource,
}: {
  response: ChatResponse;
  onOpenSource: (citation: Citation) => void;
}) {
  const { preferences } = usePreferences();
  const sources = useMemo(() => response.citations ?? [], [response.citations]);

  const [feedback, setFeedback] = useState<1 | -1 | null>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(() =>
    preferences.expandSources && sources.length > 0 ? 0 : null,
  );
  const [copied, setCopied] = useState(false);

  const cited = useMemo(
    () => citedIndices(response.answer, sources),
    [response.answer, sources],
  );

  const badge =
    DECISION[response.evidence?.decision ?? "answer"] ?? DECISION.answer;
  const retrievalMode = response.retrieval?.mode;
  const modeLabel: Record<string, string> = {
    hybrid: "Hybrid",
    graph: "Graph RAG",
    hybrid_graph: "Hybrid + Graph",
  };
  const matchedEntities = (response.retrieval?.graph?.entities ?? [])
    .filter((entity) => entity.matched)
    .map((entity) => entity.name);
  const latency = formatLatency(response.latencyMs);
  const active = openIndex !== null ? sources[openIndex] : null;

  const copy = () => {
    void navigator.clipboard
      ?.writeText(response.answer)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => undefined);
  };

  const vote = (value: 1 | -1) => {
    setFeedback(value);
    if (response.traceId) {
      void sendFeedback(response.traceId, value).catch(() => undefined);
    }
  };

  const selectSource = (index: number) => {
    const citation = sources[index];
    if (!citation) return;
    setOpenIndex(openIndex === index ? null : index);
    onOpenSource(citation);
  };

  return (
    <article className="group/answer">
      <div className="mb-2.5 flex items-center gap-2">
        {preferences.showEvidence ? (
          <>
            <span
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-wide",
                badge.className,
              )}
            >
              {badge.label}
            </span>
            {latency ? (
              <span className="font-mono text-[10.5px] text-muted-foreground/80">
                {latency}
              </span>
            ) : null}
            {sources.length > 0 ? (
              <span className="text-[10.5px] text-muted-foreground/70">
                {sources.length} source{sources.length === 1 ? "" : "s"}
                {cited.size > 0 ? ` · ${cited.size} cited` : ""}
              </span>
            ) : null}
            {retrievalMode && modeLabel[retrievalMode] ? (
              <span
                className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground"
                title={matchedEntities.length > 0 ? `Matched entities: ${matchedEntities.join(", ")}` : "Retrieval mode"}
              >
                {modeLabel[retrievalMode]}
                {matchedEntities.length > 0 ? ` · ${matchedEntities.slice(0, 3).join(", ")}` : ""}
              </span>
            ) : null}
          </>
        ) : null}

        <div className="ml-auto flex items-center gap-0.5 transition-opacity duration-[var(--dur-quick)] sm:opacity-0 sm:group-hover/answer:opacity-100 sm:focus-within:opacity-100">
          <button
            type="button"
            onClick={copy}
            className={ACTION}
            aria-label={copied ? "Copied answer" : "Copy answer"}
            title="Copy answer"
          >
            {copied ? (
              <Check className="size-3.5 text-[var(--term-ok)]" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => vote(1)}
            className={ACTION}
            aria-label="Helpful answer"
            aria-pressed={feedback === 1}
          >
            <ThumbsUp
              className={cn(
                "size-3.5",
                feedback === 1 && "text-[var(--term-ok)]",
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => vote(-1)}
            className={ACTION}
            aria-label="Unhelpful answer"
            aria-pressed={feedback === -1}
          >
            <ThumbsDown
              className={cn(
                "size-3.5",
                feedback === -1 && "text-[var(--term-bad)]",
              )}
            />
          </button>
        </div>
      </div>

      <MarkdownAnswer
        content={response.answer}
        citations={sources}
        onCitationClick={(index) => selectSource(index - 1)}
      />

      {sources.length > 0 ? (
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-2">
            <p className="text-[10px] font-medium tracking-[0.14em] text-muted-foreground/70 uppercase">
              Sources
            </p>
            <span className="font-mono text-[10px] text-muted-foreground/60">
              {cited.size > 0
                ? `${cited.size} cited in the answer`
                : `${sources.length} retrieved`}
            </span>
          </div>
          <ol className="flex flex-wrap gap-1.5">
            {sources.map((citation, index) => {
              const selected = openIndex === index;
              const isCited = cited.has(index);
              return (
                <li key={`${citation.chunkId}-${index}`}>
                  <button
                    type="button"
                    onClick={() => selectSource(index)}
                    aria-expanded={selected}
                    className={cn(
                      "flex max-w-[20rem] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors duration-[var(--dur-quick)]",
                      selected
                        ? "border-[var(--term-info)]/45 bg-[var(--term-info)]/8 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:bg-accent hover:text-accent-foreground",
                      !isCited && !selected && "opacity-75",
                    )}
                    title={`[${index + 1}] ${citation.filename} · ${citationLocation(citation)}`}
                  >
                    <span
                      className={cn(
                        "font-mono text-[10px]",
                        isCited
                          ? "text-[var(--term-info)]"
                          : "text-muted-foreground/60",
                      )}
                    >
                      [{index + 1}]
                    </span>
                    <span className="truncate font-medium">
                      {citation.filename}
                    </span>
                    <span className="hidden shrink-0 text-[10.5px] text-muted-foreground/70 sm:inline">
                      {citationLocation(citation)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          {cited.size === 0 ? (
            <p className="mt-2 text-[11px] text-muted-foreground/70">
              The answer did not include inline markers; these are the passages
              it was built from.
            </p>
          ) : null}

          {active ? (
            <div className="kos-fade mt-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3">
              <p className="font-mono text-[10px] text-muted-foreground">
                {active.filename}
                {active.path && active.path !== active.filename
                  ? ` · ${active.path}`
                  : ""}
                {` · ${citationLocation(active)}`}
              </p>
              <p className="mt-1.5 max-h-64 overflow-y-auto text-[12.5px] leading-6 whitespace-pre-wrap text-foreground/85">
                {active.excerpt}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
