import { Pin, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { NoteCard } from "@/components/notes/NoteCard";
import { NoteEditor } from "@/components/notes/NoteEditor";
import { FilterChip } from "@/components/system/FilterChip";
import { useNotes } from "@/hooks/use-notes";
import { collectTags } from "@/lib/notes";
import { cn } from "@/lib/utils";

type NoteSort = "updated" | "created" | "title";
type NoteTab = "all" | "pinned";

function SectionRule({ label, pinned = false }: { label: string; pinned?: boolean }) {
  return (
    <div className="section-bar">
      <span className="section-label">
        {pinned ? <Pin className="ico sm" /> : null}
        {label}
      </span>
      <span className="section-rule" />
    </div>
  );
}

export default function NotesPage() {
  const notes = useNotes();
  const { create, update, remove } = notes;
  const [params, setParams] = useSearchParams();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<NoteTab>("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [sort, setSort] = useState<NoteSort>("updated");
  const creatingRef = useRef(false);

  const startNew = useCallback(async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    try {
      const note = await create({});
      setEditingId(note.id);
    } catch (error) {
      toast.error("Could not create note", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      creatingRef.current = false;
    }
  }, [create]);

  // Deep links from the dashboard and command palette: /notes?new=1, /notes?open=<id>
  useEffect(() => {
    if (params.get("new") === "1") {
      setParams({}, { replace: true });
      // eslint-disable-next-line react-hooks/set-state-in-effect -- URL-driven action, not a render loop
      void startNew();
    } else if (params.get("open")) {
      setEditingId(params.get("open"));
      setParams({}, { replace: true });
    }
  }, [params, setParams, startNew]);

  const active = editingId ? notes.notes.find((note) => note.id === editingId) : undefined;

  const tags = useMemo(() => collectTags(notes.notes), [notes.notes]);
  const effectiveTag = tagFilter === "all" || tags.includes(tagFilter) ? tagFilter : "all";

  const filtered = useMemo(() => {
    let list = notes.notes.slice();
    if (tab === "pinned") list = list.filter((note) => note.pinned);
    if (effectiveTag !== "all") list = list.filter((note) => note.tags.includes(effectiveTag));
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((note) =>
        `${note.title} ${note.body} ${note.tags.join(" ")}`.toLowerCase().includes(needle),
      );
    }
    if (sort === "updated") list.sort((a, b) => b.updatedAt - a.updatedAt);
    else if (sort === "created") list.sort((a, b) => b.createdAt - a.createdAt);
    else list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    return list;
  }, [notes.notes, tab, effectiveTag, query, sort]);

  const pinned = filtered.filter((note) => note.pinned);
  const rest = filtered.filter((note) => !note.pinned);

  if (editingId && active) {
    return (
      <AppShell hideChat>
        {() => (
          <NoteEditor
            key={active.id}
            note={active}
            onBack={() => setEditingId(null)}
            onPatch={update}
            onDelete={async (id) => {
              await remove(id);
              setEditingId(null);
            }}
          />
        )}
      </AppShell>
    );
  }

  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Notes</h1>
              <div className="page-sub">
                {notes.notes.length} notes · {notes.notes.filter((note) => note.pinned).length} pinned
              </div>
            </div>
            <div className="page-actions">
              <div className="tabs" role="tablist" aria-label="Notes filter">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "all"}
                  className={cn("tab", tab === "all" && "active")}
                  onClick={() => setTab("all")}
                >
                  All
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "pinned"}
                  className={cn("tab", tab === "pinned" && "active")}
                  onClick={() => setTab("pinned")}
                >
                  Pinned
                </button>
              </div>
              <button type="button" className="btn primary" onClick={() => void startNew()}>
                <Plus className="ico sm" />
                New note
              </button>
            </div>
          </div>

          {notes.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Notes unavailable: {notes.error}
            </div>
          ) : null}

          <div className="notes-toolbar">
            <div className="searchbar">
              <Search className="ico sm" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search notes…"
                aria-label="Search notes"
              />
            </div>
            <select
              className="ctl"
              value={sort}
              onChange={(event) => setSort(event.target.value as NoteSort)}
              aria-label="Sort notes"
            >
              <option value="updated">Recently updated</option>
              <option value="created">Newest first</option>
              <option value="title">Title A–Z</option>
            </select>
          </div>

          <div className="filters">
            <FilterChip
              active={effectiveTag === "all"}
              onClick={() => setTagFilter("all")}
              count={notes.notes.length}
            >
              All
            </FilterChip>
            {tags.map((tag) => (
              <FilterChip
                key={tag}
                active={effectiveTag === tag}
                onClick={() => setTagFilter(tag)}
                count={notes.notes.filter((note) => note.tags.includes(tag)).length}
              >
                {tag}
              </FilterChip>
            ))}
          </div>

          {notes.loading && notes.notes.length === 0 ? (
            <div className="note-empty">Loading notes…</div>
          ) : filtered.length === 0 ? (
            <div className="note-empty">
              {notes.notes.length === 0
                ? "No notes yet. Create one, or use quick capture on the dashboard."
                : "No notes match this search or filter."}
            </div>
          ) : (
            <>
              {pinned.length > 0 ? (
                <>
                  <SectionRule label="Pinned" pinned />
                  <div className="notes-masonry">
                    {pinned.map((note) => (
                      <NoteCard key={note.id} note={note} onOpen={setEditingId} />
                    ))}
                  </div>
                </>
              ) : null}
              {rest.length > 0 ? (
                <>
                  {!(
                    tab === "pinned" ||
                    (effectiveTag === "all" && pinned.length === 0)
                  ) ? (
                    <SectionRule
                      label={effectiveTag === "all" ? "All notes" : effectiveTag}
                    />
                  ) : effectiveTag === "all" && pinned.length === 0 ? (
                    <SectionRule label="Notes" />
                  ) : null}
                  <div className="notes-masonry">
                    {rest.map((note) => (
                      <NoteCard key={note.id} note={note} onOpen={setEditingId} />
                    ))}
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      )}
    </AppShell>
  );
}
