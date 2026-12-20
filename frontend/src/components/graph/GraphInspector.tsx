import type { GraphChunk, GraphDocument, GraphSnapshot } from "@/api/graph";
import { DOC_STATUS } from "@/components/documents/status";
import type { GraphSelection } from "@/components/graph/selection";
import { StatusDot } from "@/components/StatusDot";
import { Button } from "@/components/ui/button";
import { KeyValue } from "@/components/system/panels";
import {
  formatBytes,
  formatCount,
  formatDateTime,
  formatRelative,
} from "@/lib/format";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  FileStack,
  Network,
} from "lucide-react";
import { Link } from "react-router";
import type { ReactNode } from "react";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <p className="mb-1 text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase">
        {title}
      </p>
      {children}
    </section>
  );
}

function Tiles({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-md border border-border bg-background px-2 py-1.5"
        >
          <p className="text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
            {item.label}
          </p>
          <p className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

function ChunkExcerpt({ chunk }: { chunk: GraphChunk }) {
  return (
    <div className="rounded-md border border-border bg-background">
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5 text-[9.5px] text-muted-foreground">
        <span className="font-mono">#{String(chunk.ordinal + 1).padStart(2, "0")}</span>
        <span>·</span>
        <span>{chunk.chunkType}</span>
        <span className="ml-auto tabular-nums">{chunk.tokens} tokens</span>
      </div>
      <p className="max-h-56 overflow-y-auto px-2.5 py-2 font-mono text-[10.5px] leading-5 whitespace-pre-wrap text-foreground/85">
        {chunk.excerpt || "No excerpt stored for this chunk."}
      </p>
    </div>
  );
}

/**
 * Details for the node picked in the graph. It mirrors the lineage: workspace
 * overview, document metadata and version rail, a single version, or one
 * chunk excerpt. Nothing is fetched here; the page already owns that state.
 */
export function GraphInspector({
  snapshot,
  selection,
  expandedId,
  chunkData,
  onSelect,
  onToggle,
}: {
  snapshot: GraphSnapshot;
  selection: GraphSelection;
  expandedId: string | null;
  chunkData: { documentId: string; chunks: GraphChunk[]; total: number } | null;
  onSelect: (selection: GraphSelection) => void;
  onToggle: (documentId: string) => void;
}) {
  const document: GraphDocument | undefined =
    selection.kind === "workspace"
      ? undefined
      : snapshot.documents.find((doc) => doc.id === selection.documentId);
  const version =
    selection.kind === "version"
      ? document?.versions.find((item) => item.version === selection.version)
      : undefined;
  const chunk =
    selection.kind === "chunk"
      ? chunkData?.documentId === selection.documentId
        ? chunkData.chunks.find((item) => item.id === selection.chunkId)
        : undefined
      : undefined;

  const kind =
    selection.kind === "workspace"
      ? "workspace"
      : selection.kind;

  return (
    <section className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-card">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        <Network className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="text-[10.5px] font-semibold tracking-[0.14em] uppercase">
          Inspector
        </span>
        <span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
          {kind}
        </span>
      </header>

      <div className="kos-scroll min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3 py-3">
        {selection.kind === "workspace" ? (
          <>
            <div>
              <p className="text-[14px] font-semibold leading-tight tracking-tight">
                {snapshot.workspace.name}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {snapshot.workspace.id}
              </p>
            </div>

            <Tiles
              items={[
                { label: "Documents", value: formatCount(snapshot.workspace.documents) },
                { label: "Versions", value: formatCount(snapshot.workspace.versions) },
                { label: "Chunks", value: formatCount(snapshot.workspace.chunks) },
              ]}
            />

            <Section title="How to read it">
              <ul className="space-y-1.5 text-[11px] leading-4 text-muted-foreground">
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-[var(--term-ok)]" />
                  Workspace — the root of this catalog
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-[var(--term-info)]" />
                  Document — a file on disk, one node each
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-[var(--term-warn)]" />
                  Version — a pass through the ingestion pipeline
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-[var(--term-dim)]" />
                  Chunk — retrievable text, grouped by version
                </li>
              </ul>
            </Section>

            <Section title="Data source">
              <p className="text-[11px] leading-5 text-muted-foreground">
                A read-only projection of this workspace's SQLite catalog
                (workspaces, documents, document_versions and chunks). Chunks
                are loaded one document at a time so the map stays readable.
              </p>
            </Section>

            <div className="flex flex-wrap gap-1.5">
              <Button variant="outline" size="sm" className="h-7 text-[11px]" asChild>
                <Link to="/documents">
                  <FileStack className="size-3.5" />
                  Open documents
                </Link>
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-[11px]" asChild>
                <Link to="/settings">Switch workspace</Link>
              </Button>
            </div>
          </>
        ) : null}

        {document && selection.kind === "document" ? (
          <>
            <div>
              <p className="break-words text-[13px] font-semibold leading-snug tracking-tight">
                {document.filename}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[10.5px]">
                <StatusDot
                  tone={DOC_STATUS[document.status]?.tone ?? "idle"}
                  pulse={document.status === "processing"}
                />
                <span className="text-muted-foreground">
                  {DOC_STATUS[document.status]?.label ?? document.status}
                </span>
              </p>
              <p className="mt-1 truncate font-mono text-[9.5px] text-muted-foreground">
                {document.path}/{document.filename}
              </p>
            </div>

            <div className="rounded-md border border-border bg-background px-2.5 py-1">
              <KeyValue label="Size" value={formatBytes(document.sizeBytes)} />
              <KeyValue label="Language" value={document.language} />
              <KeyValue label="Chunks" value={formatCount(document.chunks)} />
              <KeyValue
                label="Current version"
                value={document.version ? `v${document.version}` : "—"}
              />
              {document.pages ? (
                <KeyValue label="Pages" value={formatCount(document.pages)} />
              ) : null}
              <KeyValue label="Indexed" value={formatRelative(document.indexedAt)} />
              <KeyValue label="Updated" value={formatRelative(document.updatedAt)} />
            </div>

            <Section title={`Versions · ${document.versions.length}`}>
              {document.versions.length === 0 ? (
                <p className="text-[11px] leading-5 text-muted-foreground">
                  No version rows yet. Index this document to create the first
                  one.
                </p>
              ) : (
                <ul className="space-y-1">
                  {document.versions.map((item) => (
                    <li key={item.version}>
                      <button
                        type="button"
                        onClick={() =>
                          onSelect({
                            kind: "version",
                            documentId: document.id,
                            version: item.version,
                          })
                        }
                        className="flex w-full items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-left text-[10.5px] transition-colors duration-[var(--dur-quick)] hover:bg-secondary"
                      >
                        <span className="font-mono font-semibold">
                          v{item.version}
                        </span>
                        <span className="text-muted-foreground">
                          {formatCount(item.chunks)} chunks
                        </span>
                        {item.current ? (
                          <span className="ml-auto flex items-center gap-1 text-[9px] text-[var(--term-ok)]">
                            <StatusDot tone="ok" />
                            current
                          </span>
                        ) : (
                          <span className="ml-auto text-[9px] text-muted-foreground">
                            {formatRelative(item.createdAt)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onToggle(document.id)}
              >
                {expandedId === document.id ? (
                  <ChevronsDownUp className="size-3.5" />
                ) : (
                  <ChevronsUpDown className="size-3.5" />
                )}
                {expandedId === document.id ? "Collapse chunks" : "Expand chunks"}
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-[11px]" asChild>
                <Link
                  to={`/documents?q=${encodeURIComponent(document.filename)}`}
                >
                  Open in Documents
                </Link>
              </Button>
            </div>
          </>
        ) : null}

        {document && version && selection.kind === "version" ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => onSelect({ kind: "document", documentId: document.id })}
                className="block break-words text-left text-[13px] font-semibold leading-snug tracking-tight hover:underline"
              >
                {document.filename}
              </button>
              <p className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                <span className="font-mono text-foreground">v{version.version}</span>
                {version.current ? (
                  <span className="flex items-center gap-1 text-[var(--term-ok)]">
                    <StatusDot tone="ok" />
                    current version
                  </span>
                ) : (
                  <span>historical version</span>
                )}
              </p>
            </div>

            <div className="rounded-md border border-border bg-background px-2.5 py-1">
              <KeyValue label="Chunks" value={formatCount(version.chunks)} />
              <KeyValue label="Created" value={formatDateTime(version.createdAt)} />
              <KeyValue label="Reused embeddings" value={formatCount(version.reused)} />
              <KeyValue
                label="Newly embedded"
                value={formatCount(version.newlyEmbedded)}
              />
              {version.note ? <KeyValue label="Note" value={version.note} /> : null}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onToggle(document.id)}
              >
                {expandedId === document.id ? (
                  <ChevronsDownUp className="size-3.5" />
                ) : (
                  <ChevronsUpDown className="size-3.5" />
                )}
                {expandedId === document.id ? "Collapse chunks" : "Show chunks"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onSelect({ kind: "document", documentId: document.id })}
              >
                Inspect document
              </Button>
            </div>
          </>
        ) : null}

        {document && selection.kind === "chunk" ? (
          <>
            <div>
              <button
                type="button"
                onClick={() => onSelect({ kind: "document", documentId: document.id })}
                className="block break-words text-left text-[13px] font-semibold leading-snug tracking-tight hover:underline"
              >
                {document.filename}
              </button>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                v{chunk?.version ?? "?"} · chunk{" "}
                {String((chunk?.ordinal ?? 0) + 1).padStart(2, "0")}
              </p>
            </div>

            {chunk ? (
              <>
                <div className="rounded-md border border-border bg-background px-2.5 py-1">
                  <KeyValue
                    label="Location"
                    value={
                      chunk.page !== undefined
                        ? `Page ${chunk.page}`
                        : chunk.lineStart !== undefined
                          ? `Lines ${chunk.lineStart}–${chunk.lineEnd ?? chunk.lineStart}`
                          : "—"
                    }
                  />
                  <KeyValue label="Section" value={chunk.section ?? "—"} />
                  <KeyValue label="Symbol" value={chunk.symbol ?? "—"} />
                  <KeyValue label="Type" value={chunk.chunkType} />
                  <KeyValue label="Tokens" value={formatCount(chunk.tokens)} />
                </div>
                <Section title="Excerpt">
                  <ChunkExcerpt chunk={chunk} />
                </Section>
              </>
            ) : (
              <p className="text-[11px] leading-5 text-muted-foreground">
                Loading this chunk…
              </p>
            )}

            <div className="flex flex-wrap gap-1.5">
              {chunk ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() =>
                    onSelect({
                      kind: "version",
                      documentId: document.id,
                      version: chunk.version,
                    })
                  }
                >
                  Inspect version v{chunk.version}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onSelect({ kind: "document", documentId: document.id })}
              >
                Inspect document
              </Button>
            </div>
          </>
        ) : null}

        {selection.kind !== "workspace" && !document ? (
          <p className="text-[11px] leading-5 text-muted-foreground">
            This node is no longer part of the workspace. Refresh the graph to
            update it.
          </p>
        ) : null}
      </div>
    </section>
  );
}
