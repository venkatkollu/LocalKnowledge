import { Pin } from "lucide-react";
import type { NoteItem } from "@/api/types";
import { formatRelative } from "@/lib/format";
import { noteColorValue, noteExcerpt } from "@/lib/notes";

export function NoteCard({ note, onOpen }: { note: NoteItem; onOpen: (id: string) => void }) {
  const excerpt = noteExcerpt(note.body);
  return (
    <button type="button" className="note" onClick={() => onOpen(note.id)}>
      <span
        className="note-tint"
        style={{ backgroundColor: noteColorValue(note.color) }}
        aria-hidden="true"
      />
      <span className="note-title">{note.title || "Untitled note"}</span>
      {excerpt ? <span className="note-body">{excerpt}</span> : null}
      {note.tags.length > 0 ? (
        <span className="chips">
          {note.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="chip">
              {tag}
            </span>
          ))}
          {note.tags.length > 3 ? (
            <span className="chip more">+{note.tags.length - 3}</span>
          ) : null}
        </span>
      ) : null}
      <span className="note-meta">
        <span>{formatRelative(note.updatedAt)}</span>
        {note.pinned ? (
          <span className="pin" aria-label="Pinned">
            <Pin className="ico sm" />
          </span>
        ) : null}
      </span>
    </button>
  );
}
