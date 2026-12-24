import {
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { fetchDocumentDetail } from "@/api/documents";
import {
  addDocumentsToFolder,
  createFolder,
  deleteFolder,
  fetchFolderOverview,
  fetchFolders,
  fetchWorkspaceOverview,
  removeDocumentFromFolder,
  renameFolder,
} from "@/api/folders";
import type { Folder, FolderOverview, KnowledgeDocument } from "@/api/types";
import { MarkdownAnswer } from "@/components/answer/MarkdownAnswer";
import { AppShell } from "@/components/AppShell";
import { DocInspector } from "@/components/folders/DocInspector";
import { ConfirmModal, InputModal } from "@/components/system/Modal";
import { useDocuments } from "@/hooks/use-documents";
import { announceWorkspaceChange, openChatWithScope } from "@/lib/events";
import { SUPPORTED_ACCEPT } from "@/lib/file-kind";
import { formatCount, formatRelative } from "@/lib/format";
import { aggregateQuestions, type ExtractedQuestion } from "@/lib/questions";
import { cn } from "@/lib/utils";

const COVER_CLASSES = ["c1", "c2", "c3", "c4", "c5", "c6"];

function glyphFor(name: string): string {
  const lower = name.toLowerCase();
  const mid = lower.match(/\bmid[\s-]*([12])\b/);
  if (mid) return `M${mid[1]}`;
  if (/\bend[\s-]*sem/.test(lower)) return "END";
  const words = name
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word && !["and", "the", "of", "for"].includes(word.toLowerCase()));
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] || "F").slice(0, 3).toUpperCase();
}

function subjectsIn(docs: KnowledgeDocument[]): string[] {
  const seen: string[] = [];
  for (const doc of docs) {
    const subject = doc.metadata?.subject ?? doc.subject;
    if (subject && !seen.includes(subject)) seen.push(subject);
  }
  return seen;
}

function docYear(doc: KnowledgeDocument): string {
  return String(doc.metadata?.exam_year ?? doc.metadata?.year ?? doc.examYear ?? "");
}

function docSubject(doc: KnowledgeDocument): string {
  return doc.metadata?.subject ?? doc.subject ?? "";
}

function docExamType(doc: KnowledgeDocument): string {
  return doc.metadata?.exam_type ?? doc.examType ?? "";
}

function extensionOf(doc: KnowledgeDocument): string {
  return (doc.extension || doc.filename.split(".").pop() || "FILE").toUpperCase();
}

function folderMeta(folder: Folder, docs: KnowledgeDocument[], subjectCount: number): string {
  const subjects = `${subjectCount} subject${subjectCount === 1 ? "" : "s"}`;
  const synced = folder.updatedAt ? formatRelative(folder.updatedAt) : "just now";
  return `${subjects} · synced ${synced}${docs.length === 0 ? " · empty" : ""}`;
}

function folderDescription(folder: Folder, docs: KnowledgeDocument[], subjects: string[]): string {
  if (folder.description) return folder.description;
  if (docs.length === 0) return "A new folder. Drop files here or add existing documents to start.";
  const subjectText = subjects.length > 0 ? ` across ${subjects.slice(0, 5).join(", ")}` : "";
  return `${docs.length} document${docs.length === 1 ? "" : "s"}${subjectText}. Ask across this folder or open a document to sync its metadata.`;
}

function FolderCard({
  folder,
  docs,
  index,
  onOpen,
  onFiles,
}: {
  folder: Folder;
  docs: KnowledgeDocument[];
  index: number;
  onOpen: (id: string) => void;
  onFiles: (files: File[], folderId: string) => void;
}) {
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);
  const subjects = useMemo(() => subjectsIn(docs), [docs]);
  const tags = subjects.slice(0, 3);
  const more = Math.max(0, subjects.length - 3);

  const onDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDropping(true);
  };
  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropping(false);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDropping(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) onFiles(files, folder.id);
  };

  return (
    <article
      className={cn("folder", dropping && "dropping")}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(folder.id)}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(folder.id);
        }
      }}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      title={`Open ${folder.name}`}
    >
      <div className={cn("cover", COVER_CLASSES[index % COVER_CLASSES.length])}>
        <span className="glyph">{glyphFor(folder.name)}</span>
        <span className="ctag">{folder.documents} docs</span>
      </div>
      <div className="fbody">
        <h3 className="ftitle">{folder.name}</h3>
        <div className="fmeta">{folderMeta(folder, docs, subjects.length)}</div>
        {tags.length > 0 ? (
          <div className="chips">
            {tags.map((tag) => (
              <span key={tag} className="chip">
                {tag}
              </span>
            ))}
            {more > 0 ? <span className="chip more">+{more}</span> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function DocCard({
  doc,
  onOpen,
  onRemove,
}: {
  doc: KnowledgeDocument;
  onOpen: (doc: KnowledgeDocument) => void;
  onRemove: (doc: KnowledgeDocument) => void;
}) {
  const extension = extensionOf(doc);
  const subject = docSubject(doc);
  const year = docYear(doc);
  const examType = docExamType(doc);
  return (
    <article
      className="doc"
      role="button"
      tabIndex={0}
      onClick={() => onOpen(doc)}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(doc);
        }
      }}
    >
      <div className="doc-top">
        <span className={cn("ftype", extension !== "PDF" && "soft")}>{extension}</span>
      </div>
      <h4>{doc.filename}</h4>
      <div className="chips">
        {subject ? <span className="chip accent">{subject}</span> : null}
        {year ? <span className="chip upper">{year}</span> : null}
        {examType ? <span className="chip upper">{examType}</span> : null}
        {!subject && !year && !examType ? (
          <span className="chip">Unfiled metadata</span>
        ) : null}
      </div>
      <div className="doc-foot">
        <span>{formatCount(doc.chunks)} chunks</span>
        <button
          type="button"
          className="doc-remove"
          title="Remove from folder"
          aria-label={`Remove ${doc.filename} from folder`}
          onClick={(event) => {
            event.stopPropagation();
            onRemove(doc);
          }}
        >
          <X className="ico sm" />
        </button>
        <span className="dot-ok" aria-hidden="true" />
      </div>
    </article>
  );
}

type DetailTab = "documents" | "questions" | "insights" | "activity";

function FolderDetail({
  folder,
  index,
  folderDocs,
  allDocs,
  onBack,
  onRename,
  onDelete,
  onAddExisting,
  onRemoveFromFolder,
  onRefresh,
  onUpload,
  onSync,
  onIndex,
}: {
  folder: Folder;
  index: number;
  folderDocs: KnowledgeDocument[];
  allDocs: KnowledgeDocument[];
  onBack: () => void;
  onRename: () => void;
  onDelete: () => void;
  onAddExisting: (folder: Folder, documentId: string) => Promise<void>;
  onRemoveFromFolder: (folder: Folder, doc: KnowledgeDocument) => Promise<void>;
  onRefresh: () => void;
  onUpload: (files: File[], folderId: string) => void;
  onSync: (doc: KnowledgeDocument) => void;
  onIndex: (doc: KnowledgeDocument) => void;
}) {
  const [tab, setTab] = useState<DetailTab>("documents");
  const [subjectFilter, setSubjectFilter] = useState("All");
  const [inspectedDoc, setInspectedDoc] = useState<KnowledgeDocument | null>(null);
  const [questions, setQuestions] = useState<ExtractedQuestion[] | null>(null);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const questionsRequested = useRef(false);
  const questionsFor = useRef<string | null>(null);
  const docSignature = useMemo(
    () => folderDocs.map((doc) => `${doc.id}:${doc.updatedAt ?? 0}:${doc.chunks}`).join("|"),
    [folderDocs],
  );
  const [overview, setOverview] = useState<FolderOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const subjects = useMemo(() => subjectsIn(folderDocs), [folderDocs]);
  const effectiveSubject =
    subjectFilter === "All" || subjects.includes(subjectFilter) ? subjectFilter : "All";

  const filteredDocs = useMemo(
    () =>
      effectiveSubject === "All"
        ? folderDocs
        : folderDocs.filter((doc) => docSubject(doc) === effectiveSubject),
    [folderDocs, effectiveSubject],
  );

  const candidates = allDocs.filter((doc) => doc.folderId !== folder.id);
  const subjectBars = useMemo(() => {
    const total = folderDocs.length || 1;
    return subjects
      .map((subject) => {
        const count = folderDocs.filter((doc) => docSubject(doc) === subject).length;
        return {
          name: subject,
          count,
          val: `${count}/${folderDocs.length}`,
          pct: Math.round((count / total) * 100),
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [subjects, folderDocs]);

  useEffect(() => {
    const wantsQuestions = tab === "questions" || tab === "insights" || questions !== null;
    if (!wantsQuestions || questionsFor.current === docSignature) return;
    if (questionsRequested.current) return;
    questionsRequested.current = true;
    setQuestionsLoading(true);
    let cancelled = false;
    const sample = folderDocs.slice(0, 24);
    const items: { content: string; year: string; subject: string }[] = new Array(sample.length);
    let cursor = 0;
    const worker = async () => {
      while (!cancelled) {
        const index = cursor;
        cursor += 1;
        if (index >= sample.length) return;
        const doc = sample[index];
        try {
          const detail = await fetchDocumentDetail(doc.id);
          if (!cancelled) items[index] = { content: detail.content, year: docYear(doc), subject: docSubject(doc) };
        } catch {
          if (!cancelled) items[index] = { content: "", year: docYear(doc), subject: docSubject(doc) };
        }
      }
    };
    void Promise.all(
      Array.from({ length: Math.min(6, sample.length) }, () => worker()),
    )
      .then(() => {
        if (cancelled) return;
        setQuestions(aggregateQuestions(items.filter(Boolean)));
        questionsFor.current = docSignature;
      })
      .finally(() => {
        questionsRequested.current = false;
        if (!cancelled) setQuestionsLoading(false);
      });
    return () => {
      cancelled = true;
      questionsRequested.current = false;
    };
  }, [tab, docSignature, folderDocs, questions]);

  const loadOverview = async (refresh = false) => {
    if (overviewLoading) return;
    setOverviewLoading(true);
    try {
      setOverview(await fetchFolderOverview(folder.id, refresh));
      onRefresh();
    } catch (error) {
      toast.error("Could not generate overview", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setOverviewLoading(false);
    }
  };

  const startChat = () => {
    openChatWithScope(folder.id);
    toast(`Chat scoped to ${folder.name}`);
  };

  return (
    <div className="page">
      <div className="crumb">
        <button type="button" onClick={onBack}>
          Folders
        </button>
        <span className="sep">/</span>
        <span className="cur">{folder.name}</span>
      </div>

      <div className={cn("fhero", COVER_CLASSES[index % COVER_CLASSES.length])}>
        <div className="fhero-watermark">{glyphFor(folder.name)}</div>
        <div className="fhero-main">
          <h1>{folder.name}</h1>
          <p>{folderDescription(folder, folderDocs, subjects)}</p>
          {subjects.length > 0 ? (
            <div className="chips">
              {subjects.map((subject) => (
                <span key={subject} className="chip">
                  {subject}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="fhero-actions">
          <button type="button" className="btn ghost sm" onClick={startChat}>
            <MessageSquare className="ico sm" />
            Start chat
          </button>
          <button
            type="button"
            className="btn ghost sm"
            onClick={onRename}
            title="Rename folder"
            aria-label="Rename folder"
          >
            <Pencil className="ico sm" />
          </button>
          <button
            type="button"
            className="btn ghost sm"
            onClick={onDelete}
            title="Delete folder"
            aria-label="Delete folder"
          >
            <Trash2 className="ico sm" />
          </button>
        </div>
      </div>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">Documents</div>
          <div className="stat-val">{folderDocs.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Chunks</div>
          <div className="stat-val">{formatCount(folder.chunks)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Questions</div>
          <div className="stat-val">{questions === null ? "—" : questions.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Last synced</div>
          <div className="stat-val" style={{ fontSize: 13 }}>
            {folder.updatedAt ? formatRelative(folder.updatedAt) : "—"}
          </div>
        </div>
      </div>

      <div className="ftabs" role="tablist" aria-label="Folder sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "documents"}
          className={cn("ftab", tab === "documents" && "active")}
          onClick={() => setTab("documents")}
        >
          Documents <span className="n">{folderDocs.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "questions"}
          className={cn("ftab", tab === "questions" && "active")}
          onClick={() => setTab("questions")}
        >
          Questions <span className="n">{questions === null ? "—" : questions.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "insights"}
          className={cn("ftab", tab === "insights" && "active")}
          onClick={() => setTab("insights")}
        >
          Insights
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "activity"}
          className={cn("ftab", tab === "activity" && "active")}
          onClick={() => setTab("activity")}
        >
          Activity
        </button>
      </div>

      <div className={cn("pane", tab === "documents" && "active")}>
        <div className="doc-tools">
          <div className="filters">
            <button
              type="button"
              className={cn("fchip", effectiveSubject === "All" && "active")}
              onClick={() => setSubjectFilter("All")}
            >
              All <span className="c">{folderDocs.length}</span>
            </button>
            {subjects.map((subject) => (
              <button
                key={subject}
                type="button"
                className={cn("fchip", effectiveSubject === subject && "active")}
                onClick={() => setSubjectFilter(subject)}
              >
                {subject}{" "}
                <span className="c">
                  {folderDocs.filter((doc) => docSubject(doc) === subject).length}
                </span>
              </button>
            ))}
          </div>
          <select
            className="ctl"
            value=""
            aria-label="Add an existing document to this folder"
            onChange={(event) => {
              if (event.target.value) void onAddExisting(folder, event.target.value);
            }}
          >
            <option value="">Add existing document…</option>
            {candidates.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.filename}
              </option>
            ))}
          </select>
          <label className="btn ghost sm" style={{ cursor: "pointer" }}>
            <Upload className="ico sm" />
            Add sources
            <input
              type="file"
              multiple
              accept={SUPPORTED_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) onUpload(files, folder.id);
                event.target.value = "";
              }}
            />
          </label>
        </div>
        <div className="doc-grid">
          {filteredDocs.map((doc) => (
            <DocCard
              key={doc.id}
              doc={doc}
              onOpen={setInspectedDoc}
              onRemove={(target) => void onRemoveFromFolder(folder, target)}
            />
          ))}
          {filteredDocs.length === 0 ? (
            <div className="empty-card" style={{ gridColumn: "1 / -1" }}>
              {folderDocs.length === 0
                ? "No documents in this folder yet. Drop files on the folder card or add files above."
                : "No documents match this subject."}
            </div>
          ) : null}
        </div>
      </div>

      <div className={cn("pane", tab === "questions" && "active")}>
        {questions === null || questionsLoading ? (
          <div className="empty-card">Reading folder documents for questions…</div>
        ) : questions.length === 0 ? (
          <div className="empty-card">
            No questions extracted yet. Question-like lines from papers and notes will
            appear here automatically.
          </div>
        ) : (
          <div className="qlist">
            {questions.slice(0, 80).map((item, position) => (
              <div className="qrow" key={`${item.q}-${position}`}>
                <span className="qnum">{position + 1}</span>
                <div className="qbody">
                  <div className="qtext">{item.q}</div>
                  <div className="qmeta">
                    {item.marks ? (
                      <span className="chip upper">{item.marks} marks</span>
                    ) : null}
                    {item.years.length > 0 ? (
                      <span className="chip upper">{item.years.join(", ")}</span>
                    ) : null}
                    {item.subjects.slice(0, 2).map((subject) => (
                      <span key={subject} className="chip">
                        {subject}
                      </span>
                    ))}
                    {item.count > 1 ? (
                      <span className="chip accent">×{item.count} recurring</span>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={cn("pane", tab === "insights" && "active")}>
        <div className="insight-grid">
          <div className="card">
            <div className="card-head">
              <span className="card-title">Recurring topics</span>
              <span className="card-note">across papers</span>
            </div>
            {subjectBars.length > 0 ? (
              <div className="topics">
                {subjectBars.map((bar) => (
                  <div key={bar.name}>
                    <div className="topic-row">
                      <span>{bar.name}</span>
                      <span className="topic-val">{bar.val}</span>
                    </div>
                    <div className="t-bar">
                      <i style={{ width: `${bar.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-card" style={{ padding: "18px 8px" }}>
                Subject bars appear here after documents are processed.
              </div>
            )}

            <div className="is-title" style={{ marginTop: 18 }}>
              Folder overview
              <span className="src">
                {overview
                  ? overview.generatedBy === "llm"
                    ? "model written"
                    : "local overview"
                  : "on demand"}
              </span>
            </div>
            <div style={{ marginBottom: 10 }}>
              <button
                type="button"
                className="btn ghost sm"
                disabled={overviewLoading}
                onClick={() => void loadOverview(Boolean(overview))}
              >
                {overviewLoading ? (
                  <Loader2 className="ico sm animate-spin" />
                ) : overview ? (
                  <RefreshCw className="ico sm" />
                ) : (
                  <Sparkles className="ico sm" />
                )}
                {overview ? "Refresh overview" : "Generate overview"}
              </button>
            </div>
            {overview ? (
              <MarkdownAnswer content={overview.overview} />
            ) : (
              <p className="summary">
                Generate a short overview of the documents in this folder.
              </p>
            )}
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">Top questions by frequency</span>
              <span className="card-note">synthesis</span>
            </div>
            {questions === null || questionsLoading ? (
              <div className="empty-card" style={{ padding: "18px 8px" }}>
                Reading questions…
              </div>
            ) : questions.length > 0 ? (
              <div className="mini-list">
                {questions.slice(0, 5).map((item, position) => (
                  <div key={`${item.q}-${position}`} className="mini-row">
                    <span className="mini-idx">{position + 1}</span>
                    <span className="mini-text" title={item.q}>
                      {item.q}
                    </span>
                    <span className="mini-val">×{item.count}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-card" style={{ padding: "18px 8px" }}>
                No questions extracted yet.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={cn("pane", tab === "activity" && "active")}>
        <div className="card">
          <div className="card-head">
            <span className="card-title">Folder activity</span>
            <span className="card-note">local traces</span>
          </div>
          <div className="timeline">
            <div className="tl">
              <div className="tl-time">
                {folder.updatedAt ? formatRelative(folder.updatedAt) : "just now"}
              </div>
              <div className="tl-text">
                Sync finished · <b>{folderDocs.length} document{folderDocs.length === 1 ? "" : "s"}</b>{" "}
                parsed
              </div>
            </div>
            <div className="tl">
              <div className="tl-time">
                {folder.createdAt ? formatRelative(folder.createdAt) : "earlier"}
              </div>
              <div className="tl-text">
                Folder created · <b>{folder.name}</b>
              </div>
            </div>
            {folderDocs.slice(0, 6).map((doc) => (
              <div key={doc.id} className="tl">
                <div className="tl-time">
                  {doc.updatedAt ? formatRelative(doc.updatedAt) : "—"}
                </div>
                <div className="tl-text">
                  <b>{doc.filename}</b> · {docSubject(doc) || "Unfiled"} ·{" "}
                  {formatCount(doc.chunks)} chunks
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {inspectedDoc ? (
        <DocInspector
          key={inspectedDoc.id}
          doc={inspectedDoc}
          onClose={() => setInspectedDoc(null)}
          onUpdated={onRefresh}
          onSync={onSync}
          onIndex={onIndex}
          onRemove={(doc) => onRemoveFromFolder(folder, doc)}
        />
      ) : null}
    </div>
  );
}

function CollectionsWorkspace() {
  const docs = useDocuments();
  const [params, setParams] = useSearchParams();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [newOpen, setNewOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);
  const [workspaceOverview, setWorkspaceOverview] = useState<FolderOverview | null>(null);
  const [workspaceOverviewLoading, setWorkspaceOverviewLoading] = useState(false);

  const selectedId = params.get("folder");
  const overviewRequested = params.get("overview") === "1";

  const reloadFolders = useCallback(async () => {
    try {
      setFolders(await fetchFolders());
    } catch {
      // The document list still works when folders fail to load.
    } finally {
      setLoadingFolders(false);
    }
  }, []);

  useEffect(() => {
    void reloadFolders();
  }, [reloadFolders, docs.documents, docs.jobs.length]);

  useEffect(() => {
    if (params.get("new") === "1") {
      setNewOpen(true);
      const next = new URLSearchParams(params);
      next.delete("new");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  useEffect(() => {
    if (!selectedId || loadingFolders) return;
    if (!folders.some((folder) => folder.id === selectedId)) {
      const next = new URLSearchParams(params);
      next.delete("folder");
      setParams(next, { replace: true });
    }
  }, [selectedId, loadingFolders, folders, params, setParams]);

  useEffect(() => {
    if (!overviewRequested) return;
    let cancelled = false;
    setWorkspaceOverviewLoading(true);
    void fetchWorkspaceOverview(false)
      .then((result) => {
        if (!cancelled) setWorkspaceOverview(result);
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error("Could not generate overview", {
            description: error instanceof Error ? error.message : undefined,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setWorkspaceOverviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [overviewRequested]);

  const documentsInFolder = useMemo(() => {
    const map: Record<string, KnowledgeDocument[]> = {};
    for (const doc of docs.documents) {
      if (!doc.folderId) continue;
      (map[doc.folderId] ??= []).push(doc);
    }
    return map;
  }, [docs.documents]);

  const totalChunks = docs.documents.reduce((total, doc) => total + doc.chunks, 0);

  const openFolder = useCallback(
    (id: string) => {
      const next = new URLSearchParams(params);
      next.set("folder", id);
      setParams(next);
    },
    [params, setParams],
  );

  const backToGrid = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("folder");
    setParams(next);
  }, [params, setParams]);

  const create = async (name: string) => {
    try {
      await createFolder(name);
      await reloadFolders();
      announceWorkspaceChange();
      toast(`Folder "${name}" created`);
    } catch (error) {
      toast.error("Could not create folder", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const saveRename = async (name: string) => {
    if (!editingFolder) return;
    try {
      await renameFolder(editingFolder.id, name);
      await reloadFolders();
      announceWorkspaceChange();
      toast("Folder renamed");
    } catch (error) {
      toast.error("Could not rename folder", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const removeFolder = async (folder: Folder) => {
    try {
      await deleteFolder(folder.id);
      if (selectedId === folder.id) backToGrid();
      await reloadFolders();
      docs.refresh();
      announceWorkspaceChange();
      toast(`Folder "${folder.name}" deleted`);
    } catch (error) {
      toast.error("Could not delete folder", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const addExisting = async (folder: Folder, documentId: string) => {
    if (!documentId) return;
    try {
      await addDocumentsToFolder(folder.id, [documentId]);
      await reloadFolders();
      docs.refresh();
      announceWorkspaceChange();
      toast("Document added to folder");
    } catch (error) {
      toast.error("Could not add document", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const removeFromFolder = async (folder: Folder, doc: KnowledgeDocument) => {
    try {
      await removeDocumentFromFolder(folder.id, doc.id);
      await reloadFolders();
      docs.refresh();
      announceWorkspaceChange();
      toast(`${doc.filename} moved out of ${folder.name}`);
    } catch (error) {
      toast.error("Could not remove document", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const uploadFiles = useCallback(
    (files: File[], folderId: string) => {
      if (!files.length) return;
      docs.addFiles(files, folderId);
      window.setTimeout(() => {
        void reloadFolders();
        announceWorkspaceChange();
      }, 1200);
    },
    [docs, reloadFolders],
  );

  const selectedIndex = selectedId ? folders.findIndex((folder) => folder.id === selectedId) : -1;
  const selectedFolder = selectedIndex >= 0 ? folders[selectedIndex] : undefined;

  const loadWorkspaceOverview = async (refresh = false) => {
    if (workspaceOverviewLoading) return;
    setWorkspaceOverviewLoading(true);
    try {
      setWorkspaceOverview(await fetchWorkspaceOverview(refresh));
    } catch (error) {
      toast.error("Could not generate overview", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setWorkspaceOverviewLoading(false);
    }
  };

  const modals = (
    <>
      {newOpen ? (
        <InputModal
          title="New folder"
          placeholder="e.g. Unit 5 — Revision"
          actionLabel="Create"
          onClose={() => setNewOpen(false)}
          onSubmit={create}
        />
      ) : null}
      {editingFolder ? (
        <InputModal
          title="Rename folder"
          initialValue={editingFolder.name}
          placeholder="Folder name"
          actionLabel="Save"
          onClose={() => setEditingFolder(null)}
          onSubmit={saveRename}
        />
      ) : null}
      {deletingFolder ? (
        <ConfirmModal
          title="Delete folder?"
          text={
            <>
              <strong>{deletingFolder.name}</strong> will be removed. Its documents stay
              in the workspace and become unfiled.
            </>
          }
          actionLabel="Delete"
          onClose={() => setDeletingFolder(null)}
          onConfirm={() => removeFolder(deletingFolder)}
        />
      ) : null}
    </>
  );

  if (selectedFolder) {
    return (
      <>
        <FolderDetail
          key={selectedFolder.id}
          folder={selectedFolder}
          index={selectedIndex}
          folderDocs={documentsInFolder[selectedFolder.id] ?? []}
          allDocs={docs.documents}
          onBack={backToGrid}
          onRename={() => setEditingFolder(selectedFolder)}
          onDelete={() => setDeletingFolder(selectedFolder)}
          onAddExisting={addExisting}
          onRemoveFromFolder={removeFromFolder}
          onRefresh={() => {
            docs.refresh();
            void reloadFolders();
          }}
          onUpload={uploadFiles}
          onSync={docs.syncOne}
          onIndex={docs.indexOne}
        />
        {modals}
      </>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Folders</h1>
          <div className="page-sub">
            {folders.length} folders · {docs.documents.length} documents ·{" "}
            {formatCount(totalChunks)} chunks
          </div>
        </div>
        <div className="page-actions">
          <button type="button" className="btn primary" onClick={() => setNewOpen(true)}>
            <Plus className="ico sm" />
            New folder
          </button>
        </div>
      </div>

      {docs.error ? (
        <div className="callout warn" style={{ marginBottom: 14 }}>
          {docs.error}
        </div>
      ) : null}

      {overviewRequested ? (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <span className="card-title">Workspace overview</span>
            <span className="card-note">all documents</span>
          </div>
          {workspaceOverview ? (
            <MarkdownAnswer content={workspaceOverview.overview} />
          ) : (
            <p className="summary">
              {workspaceOverviewLoading
                ? "Generating an overview of every document…"
                : "Generate a short overview of the whole workspace."}
            </p>
          )}
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn ghost sm"
              disabled={workspaceOverviewLoading}
              onClick={() => void loadWorkspaceOverview(Boolean(workspaceOverview))}
            >
              {workspaceOverviewLoading ? (
                <Loader2 className="ico sm animate-spin" />
              ) : workspaceOverview ? (
                <RefreshCw className="ico sm" />
              ) : (
                <Sparkles className="ico sm" />
              )}
              {workspaceOverview ? "Refresh overview" : "Generate overview"}
            </button>
          </div>
        </div>
      ) : null}

      {loadingFolders && folders.length === 0 ? (
        <div className="empty-card">Loading folders…</div>
      ) : folders.length === 0 ? (
        <div className="callout" style={{ marginBottom: 16 }}>
          No folders yet. Create one for a semester, subject or previous-year papers.
          Then drop PDFs or slides onto its card to upload them into it.
        </div>
      ) : null}

      <div className="masonry">
        {folders.map((folder, index) => (
          <FolderCard
            key={folder.id}
            folder={folder}
            docs={documentsInFolder[folder.id] ?? []}
            index={index}
            onOpen={openFolder}
            onFiles={uploadFiles}
          />
        ))}
      </div>

      {modals}
    </div>
  );
}

export default function Collections() {
  return <AppShell>{() => <CollectionsWorkspace />}</AppShell>;
}
