import { apiRequest, ApiError, getApiBase } from "./client";
import type { ChatResponse, GraphEntity, GraphRelation, RetrievalMode } from "./types";

/** Progress reported by the streaming endpoint before the answer arrives. */
export interface StreamProgress {
  phase: "retrieved" | "answering";
  /** Citations found for this question, when the backend has finished retrieval. */
  citations?: number;
}

/** One earlier message, sent so follow-up questions stay in context. */
export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface HealthStatus {
  ok: boolean;
  version?: string;
  documents?: number;
  chunks?: number;
  fts5Active?: boolean;
  activeIndex?: string;
  embeddingProvider?: string;
}

function healthPayload(value: unknown): HealthStatus {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    ok: Boolean(record.ok),
    version: typeof record.version === "string" ? record.version : undefined,
    documents: typeof record.documents === "number" ? record.documents : undefined,
    chunks: typeof record.chunks === "number" ? record.chunks : undefined,
    fts5Active: Boolean(record.fts5_active),
    activeIndex: typeof record.active_index === "string" ? record.active_index : undefined,
    embeddingProvider: typeof record.embedding_provider === "string" ? record.embedding_provider : undefined,
  };
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  return healthPayload(await apiRequest<unknown>("/health", { signal, timeoutMs: 5000 }));
}

const RETRIEVAL_MODES: RetrievalMode[] = ["auto", "hybrid", "graph", "hybrid_graph"];

function parseMode(value: unknown): RetrievalMode | undefined {
  return typeof value === "string" && (RETRIEVAL_MODES as string[]).includes(value)
    ? (value as RetrievalMode)
    : undefined;
}

export async function askKnowledge(question: string, signal?: AbortSignal, retrievalMode?: RetrievalMode): Promise<ChatResponse> {
  const value = await apiRequest<Record<string, unknown>>("/chat", {
    method: "POST",
    body: JSON.stringify(retrievalMode ? { question, retrieval_mode: retrievalMode } : { question }),
    headers: { "Content-Type": "application/json" },
    signal,
    timeoutMs: 60000,
  });
  return normaliseChatResponse(value);
}

export async function askKnowledgeStream(question: string, signal: AbortSignal | undefined, onToken: (text: string) => void, onProgress?: (progress: StreamProgress) => void, topK?: number, history?: ChatHistoryTurn[], retrievalMode?: RetrievalMode, folderId?: string): Promise<ChatResponse> {
  const streamHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    "X-Workspace-ID": window.localStorage.getItem("knowledgeos.workspace") || "default",
    "X-User-ID": window.localStorage.getItem("knowledgeos.user") || "local",
  };
  const token = window.localStorage.getItem("knowledgeos.token");
  if (token) streamHeaders.Authorization = `Bearer ${token}`;
  const body: Record<string, unknown> = { question, stream: true };
  if (typeof topK === "number" && Number.isFinite(topK)) body.top_k = topK;
  if (history?.length) body.history = history;
  if (retrievalMode) body.retrieval_mode = retrievalMode;
  if (folderId) body.folder_id = folderId;
  const response = await fetch(`${getApiBase()}/chat/stream`, {
    method: "POST", body: JSON.stringify(body), signal,
    headers: streamHeaders,
  });
  if (!response.ok || !response.body) throw new ApiError(`Stream failed (${response.status})`, response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "message";
  let final: ChatResponse | null = null;
  let answering = false;
  const parseBlock = (block: string) => {
    let data = "";
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) {
      event = "message";
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(data) as Record<string, unknown>;
    } catch {
      event = "message";
      return;
    }
    if (event === "citations") onProgress?.({ phase: "retrieved", citations: Array.isArray(payload.citations) ? payload.citations.length : 0 });
    if (event === "token") {
      if (!answering) { answering = true; onProgress?.({ phase: "answering" }); }
      onToken(String(payload.text ?? ""));
    }
    if (event === "done") final = normaliseChatResponse(payload);
    if (event === "error") throw new ApiError(String(payload.error ?? "Stream failed"));
    event = "message";
  };
  while (true) {
    const chunk = await reader.read();
    buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";
    for (const block of blocks) parseBlock(block);
    if (chunk.done) break;
  }
  if (buffer.trim()) parseBlock(buffer);
  if (!final) throw new ApiError("The stream ended before a complete answer was received");
  return final;
}

export function normaliseChatResponse(value: Record<string, unknown>): ChatResponse {
  const evidence = (value.evidence ?? {}) as Record<string, unknown>;
  const rawCitations = Array.isArray(value.citations) ? value.citations : [];
  return {
    question: String(value.question ?? ""), answer: String(value.answer ?? ""),
    evidence: {
      decision: evidence.decision as ChatResponse["evidence"]["decision"],
      queryCoverage: Number(evidence.query_coverage ?? 0) || undefined,
      evidenceAgreement: Number(evidence.evidence_agreement ?? 0) || undefined,
      supportingSources: Number(evidence.supporting_sources ?? 0) || undefined,
      citationVerification: Boolean(evidence.citation_verification),
      evidenceScore: Number(evidence.evidence_score ?? 0) || undefined,
    },
    citations: rawCitations.map((item) => {
      const citation = item as Record<string, unknown>;
      return {
        chunkId: String(citation.chunk_id), documentId: typeof citation.document_id === "string" ? citation.document_id : undefined,
        filename: String(citation.filename ?? ""), path: typeof citation.path === "string" ? citation.path : undefined,
        section: typeof citation.section === "string" && citation.section ? citation.section : undefined,
        symbol: typeof citation.symbol === "string" && citation.symbol ? citation.symbol : undefined,
        page: Number(citation.page ?? citation.page_number ?? 0) || undefined, lineStart: Number(citation.line_start ?? 0) || undefined,
        lineEnd: Number(citation.line_end ?? 0) || undefined, version: Number(citation.version ?? 0) || undefined,
        excerpt: String(citation.excerpt ?? ""), score: Number(citation.score ?? 0) || undefined,
        verification: citation.verification as ChatResponse["citations"][number]["verification"],
      };
    }),
    retrieval: value.retrieval ? (() => {
      const retrieval = value.retrieval as Record<string, unknown>;
      const rawGraph = (retrieval.graph ?? {}) as Record<string, unknown>;
      const graph = {
        used: Boolean(rawGraph.used),
        seedCount: Number(rawGraph.seed_count ?? 0) || 0,
        entities: Array.isArray(rawGraph.entities) ? rawGraph.entities.map((entry): GraphEntity => {
          const item = (entry ?? {}) as Record<string, unknown>;
          return { name: String(item.name ?? ""), kind: String(item.kind ?? "concept"), mentions: Number(item.mentions ?? 0) || undefined, weight: Number(item.weight ?? 0) || undefined, matched: Boolean(item.matched ?? item.seed) };
        }) : [],
        relations: Array.isArray(rawGraph.relations) ? rawGraph.relations.map((entry): GraphRelation => {
          const item = (entry ?? {}) as Record<string, unknown>;
          return { source: String(item.source ?? ""), target: String(item.target ?? ""), kind: String(item.kind ?? "co_occurs"), weight: Number(item.weight ?? 0) || undefined };
        }) : [],
      };
      return {
        stages: Array.isArray(retrieval.stages) ? retrieval.stages.map((stage) => {
          const item = stage as Record<string, unknown>;
          return { label: String(item.label), candidates: Number(item.candidates ?? 0) || undefined, ms: Number(item.ms ?? 0) || undefined };
        }) : [],
        candidates: Array.isArray(retrieval.candidates) ? retrieval.candidates.map((candidate) => {
          const item = candidate as Record<string, unknown>;
          return { chunkId: String(item.chunk_id), filename: String(item.filename ?? ""), source: item.source as NonNullable<ChatResponse["retrieval"]>["candidates"][number]["source"], cosine: Number(item.cosine ?? 0) || undefined, bm25Rank: Number(item.bm25_rank ?? 0) || undefined, rrfScore: Number(item.rrf_score ?? 0) || undefined, rerankerScore: Number(item.reranker_score ?? 0) || undefined, graphScore: Number(item.graph_score ?? 0) || undefined, graphEntities: Array.isArray(item.graph_entities) ? item.graph_entities.map(String) : undefined, excerpt: typeof item.excerpt === "string" ? item.excerpt : undefined };
        }) : [],
        evidencePassed: Boolean(retrieval.evidence_passed),
        mode: parseMode(retrieval.mode),
        modeRequested: parseMode(retrieval.mode_requested),
        graph,
        denseUsed: typeof retrieval.dense_used === "boolean" ? retrieval.dense_used : undefined,
        synthesis: typeof retrieval.synthesis === "boolean" ? retrieval.synthesis : undefined,
        folderId: typeof retrieval.folder_id === "string" ? retrieval.folder_id : undefined,
        folderName: typeof retrieval.folder_name === "string" ? retrieval.folder_name : undefined,
      };
    })() : undefined,
    traceId: typeof value.trace_id === "string" ? value.trace_id : undefined,
    latencyMs: Number(value.latency_ms ?? 0) || undefined,
  };
}

export { ApiError };
