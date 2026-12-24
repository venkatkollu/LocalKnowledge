import { FolderMinus, Loader2, MessageSquare, RefreshCw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { fetchDocumentDetail, updateDocumentMetadata } from "@/api/documents";
import type { KnowledgeDocument } from "@/api/types";
import { formatBytes } from "@/lib/format";
import { askInChat } from "@/lib/events";
import { extractQuestionsFromContent } from "@/lib/questions";
import { cn } from "@/lib/utils";

function summarize(content: string): string {
  const cleaned = content
    .replace(/\s+/g, " ")
    .replace(/^[\s#*>.-]+/, "")
    .trim();
  if (!cleaned) return "";
  const window = cleaned.slice(0, 320);
  const boundary = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
  return (boundary > 120 ? window.slice(0, boundary + 1) : `${window}${cleaned.length > 320 ? "…" : ""}`).trim();
}

export function DocInspector({
  doc,
  onClose,
  onUpdated,
  onSync,
  onIndex,
  onRemove,
}: {
  doc: KnowledgeDocument;
  onClose: () => void;
  onUpdated: () => void;
  onSync: (doc: KnowledgeDocument) => void;
  onIndex: (doc: KnowledgeDocument) => void;
  onRemove?: (doc: KnowledgeDocument) => Promise<void> | void;
}) {
  const meta = doc.metadata ?? {};
  const [content, setContent] = useState("");
  const [loadingContent, setLoadingContent] = useState(true);
  const [subject, setSubject] = useState(meta.subject ?? doc.subject ?? "");
  const [semester, setSemester] = useState(meta.semester ?? doc.semester ?? "");
  const [year, setYear] = useState(String(meta.exam_year ?? meta.year ?? doc.examYear ?? ""));
  const [examType, setExamType] = useState(meta.exam_type ?? doc.examType ?? "");
  const [manual, setManual] = useState(doc.metadataSource === "manual");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const savedRef = useRef({
    subject: (meta.subject ?? doc.subject ?? "").trim(),
    semester: (meta.semester ?? doc.semester ?? "").trim(),
    year: String(meta.exam_year ?? meta.year ?? doc.examYear ?? "").trim(),
    examType: (meta.exam_type ?? doc.examType ?? "").trim(),
  });

  useEffect(() => {
    const controller = new AbortController();
    void fetchDocumentDetail(doc.id, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setContent(detail.content ?? "");
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoadingContent(false);
      });
    return () => controller.abort();
  }, [doc.id]);

  const questions = useMemo(
    () => extractQuestionsFromContent(content).slice(0, 8),
    [content],
  );
  const summary = meta.summary || summarize(content);

  const saveFields = async () => {
    if (saving) return;
    const next = {
      subject: subject.trim(),
      semester: semester.trim(),
      year: year.trim(),
      examType: examType.trim(),
    };
    const saved = savedRef.current;
    if (
      next.subject === saved.subject &&
      next.semester === saved.semester &&
      next.year === saved.year &&
      next.examType === saved.examType
    ) {
      return;
    }
    const examYear = next.year ? Number(next.year) : null;
    if (examYear !== null && (!Number.isInteger(examYear) || examYear < 1900 || examYear > 2100)) {
      toast.error("Year must be a four-digit number");
      return;
    }
    setSaving(true);
    try {
      await updateDocumentMetadata(doc.id, {
        subject: next.subject || null,
        semester: next.semester || null,
        examYear,
        examType: next.examType || null,
      });
      savedRef.current = next;
      setManual(true);
      toast("Saved · manual edit preserved");
      onUpdated();
    } catch (error) {
      toast.error("Could not save metadata", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const extension = (doc.extension || doc.filename.split(".").pop() || "FILE").toUpperCase();
  const subParts = [
    subject.trim() || meta.subject || "Unfiled",
    `${doc.chunks} chunks`,
    formatBytes(doc.sizeBytes),
  ];

  const remove = async () => {
    if (!onRemove || removing) return;
    setRemoving(true);
    try {
      await onRemove(doc);
      onClose();
    } catch (error) {
      toast.error("Could not remove document", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <div className="backdrop open" onClick={onClose} />
      <aside className="inspector open" aria-label={`Document details: ${doc.filename}`}>
        <div className="insp-head">
          <span className={cn("ftype", extension !== "PDF" && "soft")}>{extension}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="insp-title">{doc.filename}</div>
            <div className="insp-sub">{subParts.join(" · ")}</div>
          </div>
          <button
            type="button"
            className="icon-btn sm"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X className="ico" />
          </button>
        </div>

        <div className="insp-body scroll">
          <div className="is-title">
            Exam metadata
            <span className={cn("src", manual && "manual")}>
              {manual
                ? "manual edit"
                : doc.metadataSource === "llm"
                  ? "model extracted"
                  : "auto extracted"}
            </span>
          </div>
          <div className="fields">
            <div className="field">
              <label htmlFor="insp-subject">Subject</label>
              <input
                id="insp-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                onBlur={() => void saveFields()}
                placeholder="—"
              />
            </div>
            <div className="field">
              <label htmlFor="insp-semester">Semester</label>
              <input
                id="insp-semester"
                value={semester}
                onChange={(event) => setSemester(event.target.value)}
                onBlur={() => void saveFields()}
                placeholder="—"
              />
            </div>
            <div className="field">
              <label htmlFor="insp-year">Year</label>
              <input
                id="insp-year"
                value={year}
                onChange={(event) => setYear(event.target.value)}
                onBlur={() => void saveFields()}
                placeholder="—"
                inputMode="numeric"
              />
            </div>
            <div className="field">
              <label htmlFor="insp-exam-type">Exam type</label>
              <input
                id="insp-exam-type"
                value={examType}
                onChange={(event) => setExamType(event.target.value)}
                onBlur={() => void saveFields()}
                placeholder="—"
              />
            </div>
          </div>

          <div className="is-title">Summary</div>
          <div className="summary">
            {summary || (
              <span style={{ color: "var(--ink-3)" }}>
                {loadingContent ? "Reading document…" : "No summary yet."}
              </span>
            )}
          </div>

          <div className="is-title">
            Extracted questions
            <span className="src">{questions.length}</span>
          </div>
          {loadingContent ? (
            <div style={{ color: "var(--ink-3)", fontSize: 11.5 }}>Extracting questions…</div>
          ) : questions.length > 0 ? (
            questions.map((item, index) => (
              <div key={`${item.q}-${index}`} className="q-mini">
                <span className="qn">{String(index + 1).padStart(2, "0")}</span>
                <span className="qt">{item.q}</span>
                <span className="qm">{item.marks ? `${item.marks} mk` : ""}</span>
              </div>
            ))
          ) : (
            <div style={{ color: "var(--ink-3)", fontSize: 11.5 }}>
              No questions extracted from this document.
            </div>
          )}
        </div>

        <div className="insp-foot">
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              askInChat(`Summarise "${doc.filename}" and list its key questions.`);
              onClose();
            }}
          >
            <MessageSquare className="ico sm" />
            Ask about this
          </button>
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => (doc.chunks > 0 ? onSync(doc) : onIndex(doc))}
          >
            <RefreshCw className="ico sm" />
            Reindex
          </button>
          {onRemove ? (
            <button
              type="button"
              className="btn ghost sm"
              style={{ marginLeft: "auto" }}
              disabled={removing}
              onClick={() => void remove()}
              title="Remove this document from the folder (the file stays in the workspace)"
            >
              {removing ? (
                <Loader2 className="ico sm animate-spin" />
              ) : (
                <FolderMinus className="ico sm" />
              )}
              Remove
            </button>
          ) : null}
        </div>
      </aside>
    </>
  );
}
