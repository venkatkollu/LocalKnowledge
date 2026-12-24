import type { ChatResponse, Citation } from "@/api/types";
import { sendFeedback } from "@/api/feedback";
import { MarkdownAnswer } from "@/components/answer/MarkdownAnswer";
import { citationLocation, formatLatency } from "@/components/answer/source-utils";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { Check, Copy, ThumbsDown, ThumbsUp } from "lucide-react";
import { useMemo, useState } from "react";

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

const MODE_LABEL: Record<string, string> = {
  hybrid: "hybrid",
  graph: "graph",
  hybrid_graph: "hybrid_graph",
};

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

  const decision = response.evidence?.decision ?? "answer";
  const synthesis = Boolean(response.retrieval?.synthesis);
  const retrievalMode = response.retrieval?.mode;
  const latency = formatLatency(response.latencyMs);
  const active = openIndex !== null ? sources[openIndex] : null;

  const pillLabel = synthesis
    ? "Synthesis"
    : decision === "abstain"
      ? "No answer"
      : retrievalMode
        ? "Scoped"
        : "Answer";
  const pillClass = synthesis ? "" : retrievalMode ? " scoped" : " neutral";

  const metaParts = [
    synthesis
      ? `${sources.length} paper${sources.length === 1 ? "" : "s"} · fair budget`
      : `${retrievalMode ? (MODE_LABEL[retrievalMode] ?? retrievalMode) : "grounded"} · ${sources.length} source${sources.length === 1 ? "" : "s"}`,
  ];
  if (preferences.showEvidence && latency) metaParts.push(latency);

  const verify =
    decision === "answer" && sources.length > 0
      ? { label: "Claims verified", className: "v-ok" }
      : decision === "answer_with_uncertainty"
        ? { label: "Partial evidence", className: "v-warn" }
        : decision === "abstain"
          ? { label: "No grounded answer", className: "v-bad" }
          : { label: "No citations", className: "v-warn" };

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
    <article className="msg-ai group/answer">
      <div className="ai-head">
        <span className={cn("mode-pill", pillClass)}>{pillLabel}</span>
        <span className="ai-meta">{metaParts.join(" · ")}</span>
        <div className="answer-actions">
          <button
            type="button"
            onClick={copy}
            className="icon-btn sm"
            aria-label={copied ? "Copied answer" : "Copy answer"}
            title="Copy answer"
          >
            {copied ? <Check className="ico sm" /> : <Copy className="ico sm" />}
          </button>
          <button
            type="button"
            onClick={() => vote(1)}
            className="icon-btn sm"
            aria-label="Helpful answer"
            aria-pressed={feedback === 1}
            title="Helpful"
          >
            <ThumbsUp className="ico sm" />
          </button>
          <button
            type="button"
            onClick={() => vote(-1)}
            className="icon-btn sm"
            aria-label="Unhelpful answer"
            aria-pressed={feedback === -1}
            title="Not helpful"
          >
            <ThumbsDown className="ico sm" />
          </button>
        </div>
      </div>

      <MarkdownAnswer
        content={response.answer}
        citations={sources}
        onCitationClick={(index) => selectSource(index - 1)}
      />

      {sources.length > 0 ? (
        <>
          <div className="cites">
            {sources.map((citation, index) => {
              const selected = openIndex === index;
              const isCited = cited.has(index);
              return (
                <button
                  key={`${citation.chunkId}-${index}`}
                  type="button"
                  onClick={() => selectSource(index)}
                  aria-expanded={selected}
                  className={cn("cite", selected && "active")}
                  title={`[${index + 1}] ${citation.filename} · ${citationLocation(citation)}${isCited ? " · cited" : ""}`}
                >
                  <b>{index + 1}</b>
                  <span className="nm">{citation.filename}</span>
                  {citation.score !== undefined ? (
                    <span className="sc">{citation.score.toFixed(2)}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {active ? (
            <div className="cite-excerpt">
              <span className="src-name">
                {active.filename}
                {active.path && active.path !== active.filename ? ` · ${active.path}` : ""}
                {` · ${citationLocation(active)}`}
              </span>
              {active.excerpt}
            </div>
          ) : null}
        </>
      ) : null}

      {preferences.showEvidence ? (
        <div className="verify">
          <span className={verify.className}>
            <Check className="ico sm" />
            {verify.label}
          </span>
          <span className="ai-meta">
            {latency ? `${latency} · ` : ""}
            gate 0.35
          </span>
        </div>
      ) : null}
    </article>
  );
}
