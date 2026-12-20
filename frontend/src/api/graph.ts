import { apiRequest } from "./client";
import type { DocumentStatus } from "./types";

/** A point in a document's own version history. */
export interface GraphVersion {
  version: number;
  chunks: number;
  createdAt: number;
  current: boolean;
  reused: number;
  newlyEmbedded: number;
  note?: string;
}

/** A chunk summary. The full text stays in the document inspector. */
export interface GraphChunk {
  id: string;
  documentId: string;
  version: number;
  ordinal: number;
  chunkType: string;
  page?: number;
  section?: string;
  symbol?: string;
  lineStart?: number;
  lineEnd?: number;
  tokens: number;
  excerpt: string;
}

export interface GraphDocument {
  id: string;
  filename: string;
  path: string;
  extension: string;
  language: string;
  sizeBytes: number;
  status: DocumentStatus;
  version: number;
  pages?: number;
  updatedAt?: number;
  indexedAt?: number;
  chunks: number;
  versions: GraphVersion[];
}

export interface GraphWorkspace {
  id: string;
  name: string;
  documents: number;
  chunks: number;
  versions: number;
}

export interface GraphSnapshot {
  workspace: GraphWorkspace;
  documents: GraphDocument[];
  chunks: GraphChunk[];
  chunkTotal: number;
  chunkLimit: number;
}

type Row = Record<string, unknown>;

function number(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normaliseVersion(value: Row): GraphVersion {
  return {
    version: number(value.version),
    chunks: number(value.chunks),
    createdAt: number(value.created_at),
    current: Boolean(value.current),
    reused: number(value.reused),
    newlyEmbedded: number(value.newly_embedded),
    note: optionalString(value.note),
  };
}

function normaliseChunk(value: Row): GraphChunk {
  return {
    id: String(value.id),
    documentId: String(value.document_id),
    version: number(value.version),
    ordinal: number(value.ordinal),
    chunkType: String(value.chunk_type ?? "text"),
    page: optionalNumber(value.page_number),
    section: optionalString(value.section),
    symbol: optionalString(value.symbol),
    lineStart: optionalNumber(value.line_start),
    lineEnd: optionalNumber(value.line_end),
    tokens: number(value.tokens),
    excerpt: String(value.excerpt ?? ""),
  };
}

function normaliseDocument(value: Row): GraphDocument {
  return {
    id: String(value.id),
    filename: String(value.filename),
    path: String(value.path ?? ""),
    extension: String(value.extension ?? ""),
    language: String(value.language ?? "Document"),
    sizeBytes: number(value.size_bytes),
    status: value.status as DocumentStatus,
    version: number(value.version),
    pages: optionalNumber(value.pages),
    updatedAt: optionalNumber(value.updated_at),
    indexedAt: optionalNumber(value.indexed_at),
    chunks: number(value.chunks),
    versions: Array.isArray(value.versions)
      ? value.versions.map((item) => normaliseVersion(item as Row))
      : [],
  };
}

/**
 * Read the workspace graph. Without a `documentId` this returns the whole
 * document/version skeleton; passing one adds that document's chunk summaries.
 */
export async function fetchGraph(
  documentId?: string,
  chunkLimit = 200,
  signal?: AbortSignal,
): Promise<GraphSnapshot> {
  const params = new URLSearchParams({ chunk_limit: String(chunkLimit) });
  if (documentId) params.set("document_id", documentId);
  const value = await apiRequest<{
    workspace: Row;
    documents?: Row[];
    chunks?: Row[];
    chunk_total?: number;
    chunk_limit?: number;
  }>(`/graph?${params.toString()}`, { signal });
  return {
    workspace: {
      id: String(value.workspace.id),
      name: String(value.workspace.name ?? value.workspace.id),
      documents: number(value.workspace.documents),
      chunks: number(value.workspace.chunks),
      versions: number(value.workspace.versions),
    },
    documents: (value.documents ?? []).map(normaliseDocument),
    chunks: (value.chunks ?? []).map(normaliseChunk),
    chunkTotal: number(value.chunk_total),
    chunkLimit: number(value.chunk_limit, chunkLimit),
  };
}
