import {
  Activity,
  BarChart3,
  CalendarDays,
  Database,
  FileStack,
  FileText,
  FolderOpen,
  FolderPlus,
  Gauge,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Network,
  Play,
  RefreshCcw,
  Repeat,
  Search,
  Settings,
  Sparkles,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

interface PaletteAction {
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  to: string;
}

const ACTIONS: PaletteAction[] = [
  { group: "Create", label: "New note", hint: "⌘N", icon: FileText, to: "/notes?new=1" },
  { group: "Create", label: "New task", hint: "⌘⇧N", icon: ListChecks, to: "/tasks?new=1" },
  { group: "Create", label: "New folder", icon: FolderPlus, to: "/collections?new=1" },
  { group: "Create", label: "New habit", icon: Repeat, to: "/habits" },
  { group: "Go to", label: "Dashboard", hint: "G D", icon: LayoutDashboard, to: "/dashboard" },
  { group: "Go to", label: "Notes", hint: "G N", icon: FileText, to: "/notes" },
  { group: "Go to", label: "Tasks", hint: "G T", icon: ListChecks, to: "/tasks" },
  { group: "Go to", label: "Calendar", hint: "G C", icon: CalendarDays, to: "/calendar" },
  { group: "Go to", label: "Focus timer", hint: "G F", icon: Timer, to: "/focus" },
  { group: "Go to", label: "Habits", hint: "G H", icon: Repeat, to: "/habits" },
  { group: "Go to", label: "Folders", hint: "G K", icon: FolderOpen, to: "/collections" },
  { group: "Go to", label: "Ask Knowledge", hint: "G A", icon: MessageSquare, to: "/ask" },
  { group: "System", label: "Documents", icon: FileStack, to: "/documents" },
  { group: "System", label: "Graph", icon: Network, to: "/graph" },
  { group: "System", label: "Sync queue", icon: RefreshCcw, to: "/sync" },
  { group: "System", label: "Activity", icon: Activity, to: "/activity" },
  { group: "System", label: "Performance", icon: Gauge, to: "/performance" },
  { group: "System", label: "Evaluations", icon: BarChart3, to: "/evaluations" },
  { group: "System", label: "Storage", icon: Database, to: "/settings?tab=storage" },
  { group: "System", label: "Settings", icon: Settings, to: "/settings" },
  { group: "Action", label: "Start focus", icon: Play, to: "/focus?start=1" },
  { group: "Action", label: "Workspace overview", icon: Sparkles, to: "/collections?overview=1" },
];

/** Global command palette opened by the topbar, ⌘K / Ctrl+K, or an app event. */
export function CommandPalette() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setSelected(0);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        setQuery("");
        setSelected(0);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpenEvent = () => {
      setOpen(true);
      setQuery("");
      setSelected(0);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("kos:open-palette", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("kos:open-palette", onOpenEvent);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return ACTIONS;
    return ACTIONS.filter((action) =>
      `${action.label} ${action.group}`.toLowerCase().includes(needle),
    );
  }, [query]);

  const grouped = useMemo(() => {
    const groups: { name: string; items: PaletteAction[] }[] = [];
    for (const action of filtered) {
      const last = groups[groups.length - 1];
      if (last && last.name === action.group) last.items.push(action);
      else groups.push({ name: action.group, items: [action] });
    }
    return groups;
  }, [filtered]);

  const run = useCallback(
    (action: PaletteAction) => {
      close();
      navigate(action.to);
    },
    [close, navigate],
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((value) => (filtered.length ? (value + 1) % filtered.length : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((value) => (filtered.length ? (value - 1 + filtered.length) % filtered.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const action = filtered[selected];
      if (action) run(action);
    } else if (event.key === "Escape") {
      close();
    }
  };

  let flatIndex = -1;

  return (
    <div
      className={`palette${open ? " open" : ""}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="palette-card" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Search className="ico" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to… or type a command"
            aria-label="Command palette"
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-list scroll">
          {filtered.length === 0 ? (
            <div className="palette-empty">No matches.</div>
          ) : (
            grouped.map((group) => (
              <div key={group.name}>
                <div className="palette-group">{group.name}</div>
                {group.items.map((action) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  const active = index === selected;
                  return (
                    <button
                      key={`${action.group}-${action.label}`}
                      type="button"
                      onMouseEnter={() => setSelected(index)}
                      onClick={() => run(action)}
                      className={`palette-item${active ? " sel" : ""}`}
                    >
                      <action.icon className="ico" />
                      <span>{action.label}</span>
                      {action.hint ? <span className="k">{action.hint}</span> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
