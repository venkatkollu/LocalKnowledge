import type { GraphChunk, GraphDocument, GraphSnapshot, GraphVersion } from "@/api/graph";
import { DOC_STATUS } from "@/components/documents/status";
import type { Tone } from "@/components/StatusDot";

export type GraphNodeKind = "workspace" | "document" | "version" | "chunk" | "more";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Short label rendered inside the node. */
  label: string;
  /** Right-aligned secondary label. */
  meta?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tone: Tone;
  /** Full text for the SVG title and the inspector. */
  tooltip: string;
  docId?: string;
  version?: number;
  chunk?: GraphChunk;
  current?: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  /** Document lineage this edge belongs to, used for focus dimming. */
  docId?: string;
}

export interface GraphExpansion {
  documentId: string;
  chunks: GraphChunk[];
  total: number;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  counts: {
    documents: number;
    versions: number;
    chunks: number;
    chunksTotal: number;
  };
}

const WIDTH = 1010;
const TOP = 26;
const BOTTOM = 26;

const WORKSPACE = { x: 20, w: 178, h: 78 };
const DOC = { x: 244, w: 240, h: 26, pitch: 30 };
const VERSION = { x: 548, w: 158, h: 24, pitch: 30 };
const CHUNK = { x: 766, w: 222, h: 19, pitch: 22 };

const TONE: Record<GraphNode["kind"], Tone> = {
  workspace: "ok",
  document: "idle",
  version: "info",
  chunk: "idle",
  more: "idle",
};

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

function ordinalLabel(ordinal: number): string {
  return `#${String(ordinal + 1).padStart(2, "0")}`;
}

function locationLabel(chunk: GraphChunk): string {
  if (chunk.page !== undefined) return `p${chunk.page}`;
  if (chunk.lineStart !== undefined) return `L${chunk.lineStart}`;
  return `${chunk.tokens} tok`;
}

function documentTone(doc: GraphDocument): Tone {
  return DOC_STATUS[doc.status]?.tone ?? "idle";
}

function versionsFor(doc: GraphDocument, expansion: GraphExpansion | null): GraphVersion[] {
  const versions = [...doc.versions];
  if (expansion?.documentId === doc.id) {
    const known = new Set(versions.map((version) => version.version));
    const counts = new Map<number, number>();
    for (const chunk of expansion.chunks) {
      counts.set(chunk.version, (counts.get(chunk.version) ?? 0) + 1);
    }
    for (const [version, count] of counts) {
      if (known.has(version)) continue;
      versions.push({
        version,
        chunks: count,
        createdAt: 0,
        current: false,
        reused: 0,
        newlyEmbedded: 0,
      });
    }
  }
  return versions.sort((a, b) => b.version - a.version);
}

/**
 * Layer the workspace, its documents, versions and the expanded document's
 * chunks into fixed columns. Rows grow with version history so version cards
 * never collide, while chunks are centered on their document and windowed so
 * a large corpus stays readable.
 */
export function buildGraphLayout(
  snapshot: GraphSnapshot,
  expansion: GraphExpansion | null,
  chunkWindow: number,
): GraphLayout {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const workspaceId = `workspace:${snapshot.workspace.id}`;

  const bands = snapshot.documents.map((doc) => {
    const versions = versionsFor(doc, expansion);
    const height = Math.max(DOC.pitch, versions.length * VERSION.pitch + 10);
    return { doc, versions, height };
  });

  let cursor = TOP;
  const chunkNodes: GraphNode[] = [];
  const chunkEdges: GraphEdge[] = [];
  let versionCount = 0;

  for (const band of bands) {
    const center = cursor + band.height / 2;
    const docNode: GraphNode = {
      id: `document:${band.doc.id}`,
      kind: "document",
      label: clip(band.doc.filename, 28),
      meta: `${band.doc.chunks} ch`,
      x: DOC.x,
      y: center - DOC.h / 2,
      w: DOC.w,
      h: DOC.h,
      tone: documentTone(band.doc),
      docId: band.doc.id,
      tooltip: `${band.doc.filename} · ${DOC_STATUS[band.doc.status]?.label ?? band.doc.status} · ${band.doc.chunks} chunks${
        band.versions.length ? ` · ${band.versions.length} version${band.versions.length === 1 ? "" : "s"}` : ""
      } · ${band.doc.path}/${band.doc.filename}`,
    };
    nodes.push(docNode);
    edges.push({
      id: `${workspaceId}->${docNode.id}`,
      source: workspaceId,
      target: docNode.id,
      docId: band.doc.id,
    });

    const versionTop = cursor + (band.height - band.versions.length * VERSION.pitch) / 2;
    band.versions.forEach((version, index) => {
      const versionNode: GraphNode = {
        id: `version:${band.doc.id}:${version.version}`,
        kind: "version",
        label: `v${version.version}`,
        meta: `${version.chunks} ch`,
        x: VERSION.x,
        y: versionTop + index * VERSION.pitch + (VERSION.pitch - VERSION.h) / 2,
        w: VERSION.w,
        h: VERSION.h,
        tone: TONE.version,
        docId: band.doc.id,
        version: version.version,
        current: version.current,
        tooltip: `${band.doc.filename} · version ${version.version}${
          version.current ? " (current)" : ""
        } · ${version.chunks} chunks${
          version.note ? ` · ${version.note}` : ""
        }`,
      };
      nodes.push(versionNode);
      versionCount += 1;
      edges.push({
        id: `${docNode.id}->${versionNode.id}`,
        source: docNode.id,
        target: versionNode.id,
        docId: band.doc.id,
      });
    });

    if (expansion?.documentId === band.doc.id) {
      const chunks = expansion.chunks;
      const shown = chunks.slice(0, Math.max(0, chunkWindow));
      const remaining = Math.max(0, expansion.total - shown.length);
      const rows = shown.length + (remaining > 0 ? 1 : 0);
      const start = Math.max(TOP, center - (rows * CHUNK.pitch) / 2);

      shown.forEach((chunk, index) => {
        const chunkNode: GraphNode = {
          id: `chunk:${chunk.id}`,
          kind: "chunk",
          label: clip(
            chunk.section
              ? `${ordinalLabel(chunk.ordinal)} · ${chunk.section}`
              : ordinalLabel(chunk.ordinal),
            31,
          ),
          meta: locationLabel(chunk),
          x: CHUNK.x,
          y: start + index * CHUNK.pitch,
          w: CHUNK.w,
          h: CHUNK.h,
          tone: TONE.chunk,
          docId: band.doc.id,
          version: chunk.version,
          chunk,
          tooltip: `${band.doc.filename} · v${chunk.version} ${ordinalLabel(chunk.ordinal)} · ${
            chunk.page !== undefined
              ? `page ${chunk.page}`
              : chunk.lineStart !== undefined
                ? `line ${chunk.lineStart}–${chunk.lineEnd ?? chunk.lineStart}`
                : `${chunk.tokens} tokens`
          }${chunk.section ? ` · ${chunk.section}` : ""} · ${chunk.tokens} tokens`,
        };
        chunkNodes.push(chunkNode);
        chunkEdges.push({
          id: `version:${band.doc.id}:${chunk.version}->${chunkNode.id}`,
          source: `version:${band.doc.id}:${chunk.version}`,
          target: chunkNode.id,
          docId: band.doc.id,
        });
      });

      if (remaining > 0) {
        const moreNode: GraphNode = {
          id: `more:${band.doc.id}`,
          kind: "more",
          label: `+ ${remaining.toLocaleString("en-US")} more chunk${remaining === 1 ? "" : "s"}`,
          x: CHUNK.x,
          y: start + shown.length * CHUNK.pitch,
          w: CHUNK.w,
          h: CHUNK.h,
          tone: TONE.more,
          docId: band.doc.id,
          tooltip:
            expansion.total > chunks.length
              ? `Showing ${chunks.length} of ${expansion.total} chunks. Open the document for the rest.`
              : `${remaining} more chunks`,
        };
        chunkNodes.push(moreNode);
        const latest = band.versions[0];
        chunkEdges.push({
          id: `${latest ? `version:${band.doc.id}:${latest.version}` : docNode.id}->${moreNode.id}`,
          source: latest ? `version:${band.doc.id}:${latest.version}` : docNode.id,
          target: moreNode.id,
          docId: band.doc.id,
        });
      }
    }

    cursor += band.height;
  }

  const chunkBottom = chunkNodes.reduce((bottom, node) => Math.max(bottom, node.y + node.h), 0);
  const height = Math.max(cursor + BOTTOM, chunkBottom + BOTTOM, 300);

  nodes.push({
    id: workspaceId,
    kind: "workspace",
    label: clip(snapshot.workspace.name, 21),
    meta: `${snapshot.workspace.documents} docs · ${snapshot.workspace.chunks} chunks`,
    x: WORKSPACE.x,
    y: height / 2 - WORKSPACE.h / 2,
    w: WORKSPACE.w,
    h: WORKSPACE.h,
    tone: TONE.workspace,
    tooltip: `${snapshot.workspace.name} · ${snapshot.workspace.documents} documents · ${snapshot.workspace.chunks} chunks · ${snapshot.workspace.versions} versions`,
  });

  nodes.push(...chunkNodes);
  edges.push(...chunkEdges);

  return {
    nodes,
    edges,
    width: WIDTH,
    height,
    counts: {
      documents: snapshot.documents.length,
      versions: versionCount,
      chunks: chunkNodes.filter((node) => node.kind === "chunk").length,
      chunksTotal: snapshot.workspace.chunks,
    },
  };
}

/** Nodes that belong to the selected lineage, for focus dimming. */
export function focusDocumentId(
  kind: GraphNodeKind,
  docId: string | undefined,
  fallback: string | null,
): string | null {
  if (kind === "workspace") return null;
  return docId ?? fallback;
}
