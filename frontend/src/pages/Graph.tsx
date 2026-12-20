import { fetchGraph, type GraphChunk, type GraphSnapshot } from "@/api/graph";
import { AppShell } from "@/components/AppShell";
import { GraphCanvas } from "@/components/graph/GraphCanvas";
import { GraphInspector } from "@/components/graph/GraphInspector";
import type { GraphSelection } from "@/components/graph/selection";
import { PageHeader, Workspace } from "@/components/system/layout";
import { Button } from "@/components/ui/button";
import { buildGraphLayout, type GraphNode } from "@/lib/graph-layout";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ChevronsDownUp, FileStack, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

const CHUNK_FETCH_LIMIT = 500;
const CHUNK_WINDOW_STEP = 24;

function LegendItem({
  label,
  value,
  dot,
  title,
}: {
  label: string;
  value: string;
  dot: string;
  title?: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[10.5px] text-muted-foreground"
      title={title}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
      {label}
      <span className="font-mono text-[10px] text-foreground/75 tabular-nums">
        {value}
      </span>
    </span>
  );
}

function GraphWorkspace() {
  const [snapshot, setSnapshot] = useState<GraphSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [chunkData, setChunkData] = useState<{
    documentId: string;
    chunks: GraphChunk[];
    total: number;
  } | null>(null);
  const [chunkLoading, setChunkLoading] = useState(false);
  const [chunkError, setChunkError] = useState<string | null>(null);
  const [chunkWindow, setChunkWindow] = useState(CHUNK_WINDOW_STEP);
  const [selection, setSelection] = useState<GraphSelection>({
    kind: "workspace",
  });

  /* Skeleton: workspace + documents + version rows, then focus the first
     document that actually has chunks so every node type is visible. */
  useEffect(() => {
    const controller = new AbortController();
    fetchGraph(undefined, CHUNK_FETCH_LIMIT, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setSnapshot(next);
        setError(null);
        const first =
          next.documents.find((document) => document.chunks > 0) ??
          next.documents[0];
        if (first) {
          setExpandedId(first.id);
          setChunkWindow(CHUNK_WINDOW_STEP);
          setSelection({ kind: "document", documentId: first.id });
          setChunkLoading(first.chunks > 0);
          setChunkData(null);
        } else {
          setExpandedId(null);
          setSelection({ kind: "workspace" });
        }
      })
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setSnapshot(null);
        setError(
          value instanceof Error ? value.message : "Could not load the graph",
        );
      });
    return () => controller.abort();
  }, [reloadKey]);

  /* Chunks are expanded one document at a time. */
  useEffect(() => {
    if (!expandedId) return;
    const controller = new AbortController();
    fetchGraph(expandedId, CHUNK_FETCH_LIMIT, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setChunkData({
          documentId: expandedId,
          chunks: next.chunks,
          total: next.chunkTotal,
        });
        setChunkLoading(false);
        setChunkError(null);
      })
      .catch((value: unknown) => {
        if (controller.signal.aborted) return;
        setChunkLoading(false);
        setChunkError(
          value instanceof Error ? value.message : "Could not load chunks",
        );
      });
    return () => controller.abort();
  }, [expandedId, reloadKey]);

  const loading = snapshot === null && error === null;

  const expansion = useMemo(() => {
    if (!expandedId) return null;
    const loaded = chunkData?.documentId === expandedId;
    return {
      documentId: expandedId,
      chunks: loaded ? chunkData.chunks : [],
      total: loaded ? chunkData.total : 0,
    };
  }, [expandedId, chunkData]);

  const layout = useMemo(
    () => (snapshot ? buildGraphLayout(snapshot, expansion, chunkWindow) : null),
    [snapshot, expansion, chunkWindow],
  );

  const selectedId = useMemo(() => {
    if (!snapshot) return null;
    switch (selection.kind) {
      case "workspace":
        return `workspace:${snapshot.workspace.id}`;
      case "document":
        return `document:${selection.documentId}`;
      case "version":
        return `version:${selection.documentId}:${selection.version}`;
      case "chunk":
        return `chunk:${selection.chunkId}`;
    }
  }, [selection, snapshot]);

  const refresh = () => {
    setSnapshot(null);
    setError(null);
    setExpandedId(null);
    setChunkData(null);
    setChunkLoading(false);
    setChunkError(null);
    setSelection({ kind: "workspace" });
    setReloadKey((key) => key + 1);
  };

  const expandDocument = (documentId: string) => {
    setExpandedId(documentId);
    setChunkData(null);
    setChunkWindow(CHUNK_WINDOW_STEP);
    setChunkLoading(true);
    setChunkError(null);
  };

  const toggleDocument = (documentId: string) => {
    setSelection({ kind: "document", documentId });
    if (expandedId === documentId) {
      setExpandedId(null);
      setChunkData(null);
      setChunkLoading(false);
      setChunkError(null);
      return;
    }
    expandDocument(documentId);
  };

  const handleNode = (node: GraphNode) => {
    switch (node.kind) {
      case "workspace":
        setSelection({ kind: "workspace" });
        break;
      case "document":
        if (node.docId) toggleDocument(node.docId);
        break;
      case "version":
        if (node.docId && node.version !== undefined) {
          if (expandedId !== node.docId) expandDocument(node.docId);
          setSelection({
            kind: "version",
            documentId: node.docId,
            version: node.version,
          });
        }
        break;
      case "chunk":
        if (node.docId && node.chunk) {
          if (expandedId !== node.docId) expandDocument(node.docId);
          setSelection({
            kind: "chunk",
            documentId: node.docId,
            chunkId: node.chunk.id,
          });
        }
        break;
      case "more":
        setChunkWindow((current) => current + CHUNK_WINDOW_STEP);
        break;
    }
  };

  return (
    <Workspace>
      <PageHeader
        title="Knowledge graph"
        description="Workspace → document → version → chunk lineage, projected from the local SQLite catalog."
      >
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-[11px]"
          onClick={refresh}
          disabled={loading}
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          Refresh
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-[11px]" asChild>
          <Link to="/documents">
            <FileStack className="size-3.5" />
            Documents
          </Link>
        </Button>
      </PageHeader>

      {loading ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading workspace graph…
          </p>
        </div>
      ) : error ? (
        <div className="term-grid min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto max-w-md rounded-lg border border-[var(--term-bad)]/40 bg-[var(--term-bad)]/10 px-3 py-3">
            <p className="text-[12px] font-semibold text-[var(--term-bad)]">
              Could not load the graph
            </p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">{error}</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2 h-7 text-[11px]"
              onClick={refresh}
            >
              Retry
            </Button>
          </div>
        </div>
      ) : snapshot && layout ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-border px-4 py-2">
            <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="font-mono text-[10px] text-muted-foreground">
                {snapshot.workspace.id}
              </span>
              <span className="h-3 w-px bg-border" />
              <LegendItem
                label="Workspace"
                value="1"
                dot="bg-[var(--term-ok)]"
              />
              <LegendItem
                label="Documents"
                value={formatCount(layout.counts.documents)}
                dot="bg-foreground/45"
              />
              <LegendItem
                label="Versions"
                value={formatCount(layout.counts.versions)}
                dot="bg-[var(--term-info)]"
              />
              <LegendItem
                label="Chunks"
                value={`${formatCount(layout.counts.chunks)} / ${formatCount(layout.counts.chunksTotal)}`}
                dot="bg-[var(--term-dim)]"
                title="Chunks currently on the canvas / chunks in the workspace"
              />

              <div className="ml-auto flex items-center gap-1.5">
                {expandedId ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10.5px]"
                    onClick={() => toggleDocument(expandedId)}
                  >
                    <ChevronsDownUp className="size-3" />
                    Collapse chunks
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <div className="relative flex min-h-[320px] min-w-0 flex-1 flex-col">
              <GraphCanvas
                key={`${expandedId ?? "none"}:${chunkData?.documentId ?? ""}:${
                  chunkData?.chunks.length ?? 0
                }:${chunkWindow}`}
                layout={layout}
                selectedId={selectedId}
                focusDocId={
                  selection.kind === "workspace" ? null : selection.documentId
                }
                loading={chunkLoading}
                error={chunkError}
                onNodeClick={handleNode}
              />

              {snapshot.documents.length === 0 ? (
                <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
                  <div className="pointer-events-auto max-w-sm rounded-lg border border-dashed border-border bg-card px-5 py-5 text-center">
                    <FileStack className="mx-auto size-5 text-muted-foreground/60" />
                    <p className="mt-2 text-[12.5px] font-semibold">
                      No documents in this workspace
                    </p>
                    <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                      Add files to build the graph. The workspace node is ready;
                      documents, versions and chunks appear as they are indexed.
                    </p>
                    <Button
                      size="sm"
                      className="mt-3 h-7 text-[11px]"
                      asChild
                    >
                      <Link to="/documents">Add documents</Link>
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            <aside className="flex max-h-[42%] w-full shrink-0 flex-col border-t border-border md:max-h-none md:w-[300px] md:border-t-0 md:border-l">
              <GraphInspector
                snapshot={snapshot}
                selection={selection}
                expandedId={expandedId}
                chunkData={chunkData}
                onSelect={setSelection}
                onToggle={toggleDocument}
              />
            </aside>
          </div>
        </div>
      ) : null}
    </Workspace>
  );
}

export default function Graph() {
  return <AppShell>{() => <GraphWorkspace />}</AppShell>;
}
