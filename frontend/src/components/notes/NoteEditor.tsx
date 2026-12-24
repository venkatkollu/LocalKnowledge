import {
  ArrowLeft,
  Eye,
  Pencil,
  Pin,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { NoteInput } from "@/api/notes";
import type { NoteColor, NoteItem } from "@/api/types";
import { ConfirmModal } from "@/components/system/Modal";
import { NOTE_COLORS, wordCount } from "@/lib/notes";
import { cn } from "@/lib/utils";
import { NotePreview } from "./NotePreview";

export function NoteEditor({
  note,
  onBack,
  onPatch,
  onDelete,
}: {
  note: NoteItem;
  onBack: () => void;
  onPatch: (id: string, patch: NoteInput) => Promise<unknown>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [tags, setTags] = useState<string[]>(note.tags);
  const [color, setColor] = useState<NoteColor>(note.color);
  const [pinned, setPinned] = useState(note.pinned);
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved">("saved");
  const [tagInput, setTagInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const pendingRef = useRef<NoteInput>({});
  const timerRef = useRef<number | null>(null);
  const noteIdRef = useRef(note.id);
  const onPatchRef = useRef(onPatch);

  useEffect(() => {
    onPatchRef.current = onPatch;
  }, [onPatch]);

  useEffect(() => {
    noteIdRef.current = note.id;
  }, [note.id]);

  const flush = useCallback(async () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const patch = pendingRef.current;
    if (Object.keys(patch).length === 0) return;
    pendingRef.current = {};
    try {
      await onPatchRef.current(noteIdRef.current, patch);
      setSaveState("saved");
    } catch (error) {
      pendingRef.current = { ...patch, ...pendingRef.current };
      setSaveState("unsaved");
      toast.error("Could not save note", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }, []);

  const queueSave = useCallback(
    (patch: NoteInput) => {
      pendingRef.current = { ...pendingRef.current, ...patch };
      setSaveState("saving");
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => void flush(), 500);
    },
    [flush],
  );

  // Flush unsaved edits if the user leaves the page without pressing Back.
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        const patch = pendingRef.current;
        if (Object.keys(patch).length) {
          void onPatchRef.current(noteIdRef.current, patch).catch(() => undefined);
        }
      }
    },
    [],
  );

  const changeTitle = (value: string) => {
    setTitle(value);
    queueSave({ title: value });
  };

  const changeBody = (value: string) => {
    setBody(value);
    queueSave({ body: value });
  };

  const addTag = () => {
    const clean = tagInput.trim().replace(/^#/, "").trim().slice(0, 40);
    setTagInput("");
    if (!clean || tags.includes(clean)) return;
    const next = [...tags, clean];
    setTags(next);
    queueSave({ tags: next });
  };

  const removeTag = (tag: string) => {
    const next = tags.filter((item) => item !== tag);
    setTags(next);
    queueSave({ tags: next });
  };

  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    queueSave({ pinned: next });
    toast(next ? "Pinned" : "Unpinned");
  };

  const applyBody = (next: string, start: number, end: number) => {
    changeBody(next);
    window.requestAnimationFrame(() => {
      const element = bodyRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(start, end);
    });
  };

  const format = (kind: "bold" | "italic" | "code" | "heading" | "ul" | "check") => {
    const element = bodyRef.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const selected = body.substring(start, end);
    if (kind === "bold" || kind === "italic" || kind === "code") {
      const marker = kind === "bold" ? "**" : kind === "italic" ? "*" : "`";
      const placeholder = kind === "bold" ? "bold" : kind === "italic" ? "italic" : "code";
      const text = selected || placeholder;
      const next = `${body.slice(0, start)}${marker}${text}${marker}${body.slice(end)}`;
      applyBody(next, start + marker.length, start + marker.length + text.length);
      return;
    }
    const lineStart = body.lastIndexOf("\n", start - 1) + 1;
    const prefix = kind === "heading" ? "## " : kind === "ul" ? "- " : "- [ ] ";
    const next = `${body.slice(0, lineStart)}${prefix}${body.slice(lineStart)}`;
    const shift = prefix.length;
    applyBody(next, start + shift, end + shift);
  };

  const handleBack = async () => {
    await flush();
    onBack();
  };

  return (
    <div className="editor">
      <div className="editor-head">
        <button
          type="button"
          className="back"
          onClick={() => void handleBack()}
          aria-label="Back to notes"
        >
          <ArrowLeft className="ico" />
        </button>
        <div className="editor-save" aria-live="polite">
          <span
            className={cn(
              "dot",
              saveState === "saving" && "saving",
              saveState === "unsaved" && "unsaved",
            )}
          />
          <span>
            {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : "Unsaved"}
          </span>
        </div>
        <div className="editor-actions">
          <button
            type="button"
            className={cn("icon-btn", pinned && "on")}
            onClick={togglePin}
            aria-label={pinned ? "Unpin note" : "Pin note"}
            aria-pressed={pinned}
            title={pinned ? "Unpin" : "Pin"}
          >
            <Pin className="ico" />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setConfirmDelete(true)}
            aria-label="Delete note"
            title="Delete"
          >
            <Trash2 className="ico" />
          </button>
        </div>
      </div>

      <input
        value={title}
        onChange={(event) => changeTitle(event.target.value)}
        placeholder="Untitled note"
        aria-label="Note title"
        className="editor-title"
      />

      <div className="editor-toolbar">
        <button type="button" className="tb-btn" title="Bold (⌘B)" aria-label="Bold" onClick={() => format("bold")}>
          <b>B</b>
        </button>
        <button type="button" className="tb-btn" title="Italic (⌘I)" aria-label="Italic" onClick={() => format("italic")}>
          <i>I</i>
        </button>
        <button type="button" className="tb-btn" title="Heading" aria-label="Heading" onClick={() => format("heading")}>
          H
        </button>
        <span className="tb-btn sep" aria-hidden="true" />
        <button type="button" className="tb-btn" title="Bullet list" aria-label="Bullet list" onClick={() => format("ul")}>
          • List
        </button>
        <button type="button" className="tb-btn" title="Checklist" aria-label="Checklist" onClick={() => format("check")}>
          ☑ Task
        </button>
        <button type="button" className="tb-btn" title="Inline code" aria-label="Inline code" onClick={() => format("code")}>
          `
        </button>
        <span className="tb-btn sep" aria-hidden="true" />
        <button
          type="button"
          className={cn("tb-btn", preview && "on")}
          title="Preview"
          onClick={() => setPreview((value) => !value)}
        >
          {preview ? <Pencil className="ico sm" /> : <Eye className="ico sm" />}
          {preview ? "Edit" : "Preview"}
        </button>
      </div>

      {preview ? (
        <NotePreview content={body} />
      ) : (
        <textarea
          ref={bodyRef}
          value={body}
          onChange={(event) => changeBody(event.target.value)}
          placeholder="Start writing… (markdown supported)"
          aria-label="Note body"
          className="editor-body"
        />
      )}

      <div className="editor-foot">
        <div className="editor-tags">
          {tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
              <button
                type="button"
                onClick={() => removeTag(tag)}
                aria-label={`Remove tag ${tag}`}
              >
                ×
              </button>
            </span>
          ))}
          <input
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addTag();
              }
            }}
            placeholder="+ tag"
            aria-label="Add tag"
          />
        </div>
        <div className="color-row">
          {NOTE_COLORS.map((option) => (
            <button
              key={option.key}
              type="button"
              title={option.label}
              aria-label={`${option.label} color`}
              aria-pressed={color === option.key}
              onClick={() => {
                setColor(option.key);
                queueSave({ color: option.key });
              }}
              className={cn("color-sw", color === option.key && "active")}
              style={{ backgroundColor: option.value }}
            />
          ))}
        </div>
        <div className="editor-count">{wordCount(body)} words</div>
      </div>

      {confirmDelete ? (
        <ConfirmModal
          title="Delete note?"
          text={
            <>
              <strong>{title || "Untitled note"}</strong> will be permanently removed.
            </>
          }
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            try {
              await onDelete(note.id);
            } catch (error) {
              toast.error("Could not delete note", {
                description: error instanceof Error ? error.message : undefined,
              });
            }
          }}
        />
      ) : null}
    </div>
  );
}
