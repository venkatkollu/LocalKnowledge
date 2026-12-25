import { Link, useLocation } from "react-router";
import {
  Activity,
  CalendarDays,
  CircleCheckBig,
  Database,
  FileText,
  FolderOpen,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Settings,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { fetchFolders } from "@/api/folders";
import { fetchNotes } from "@/api/notes";
import { fetchTasks } from "@/api/tasks";
import type { BackendHealth } from "@/hooks/use-backend-health";
import { onWorkspaceChange } from "@/lib/events";
import { cn } from "@/lib/utils";

interface NavRow {
  label: string;
  to: string;
  icon: LucideIcon;
  count?: number;
  end?: boolean;
}

function NavItem({
  item,
  onNavigate,
}: {
  item: NavRow;
  onNavigate?: () => void;
}) {
  const location = useLocation();
  const [targetPath, targetQuery] = item.to.split("?");
  const currentTab = new URLSearchParams(location.search).get("tab");
  const itemTab = targetQuery ? new URLSearchParams(targetQuery).get("tab") : null;
  let isActive = false;
  if (itemTab) {
    isActive =
      location.pathname === targetPath &&
      (currentTab === itemTab || (itemTab === "appearance" && !currentTab));
  } else if (item.end) {
    isActive = location.pathname === targetPath;
  } else {
    isActive = location.pathname === targetPath || location.pathname.startsWith(`${targetPath}/`);
  }
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className={cn("nav-item", isActive && "active")}
    >
      <item.icon className="ico" />
      {item.label}
      {item.count !== undefined ? <span className="count">{item.count}</span> : null}
    </Link>
  );
}

export function Sidebar({
  onNavigate,
  health,
  className,
}: {
  onNavigate?: () => void;
  health: BackendHealth;
  className?: string;
}) {
  const [counts, setCounts] = useState({ notes: 0, tasks: 0, folders: 0 });

  const reload = useCallback(() => {
    let disposed = false;
    void Promise.all([
      fetchNotes().catch(() => []),
      fetchTasks().catch(() => []),
      fetchFolders().catch(() => []),
    ]).then(([notes, tasks, folders]) => {
      if (disposed) return;
      setCounts({
        notes: notes.length,
        tasks: tasks.filter((task) => !task.done).length,
        folders: folders.length,
      });
    });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let cancel = reload();
    const off = onWorkspaceChange(() => {
      cancel();
      cancel = reload();
    });
    return () => {
      off();
      cancel();
    };
  }, [reload]);

  const online = health.state === "online";
  const embedding = health.data?.embeddingProvider?.toLowerCase() ?? "";
  const embeddingLabel = embedding.includes("ollama")
    ? "Ollama · nomic-embed"
    : online
      ? "Local embeddings"
      : "Ollama · waiting";

  const workspace: NavRow[] = [
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
    { label: "Notes", to: "/notes", icon: FileText, count: counts.notes },
    { label: "Tasks", to: "/tasks", icon: ListChecks, count: counts.tasks },
    { label: "Calendar", to: "/calendar", icon: CalendarDays },
  ];
  const focus: NavRow[] = [
    { label: "Focus timer", to: "/focus", icon: Timer },
    { label: "Habits", to: "/habits", icon: CircleCheckBig },
  ];
  const knowledge: NavRow[] = [
    { label: "Folders", to: "/collections", icon: FolderOpen, count: counts.folders },
    { label: "Ask Knowledge", to: "/ask", icon: MessageSquare },
  ];
  const system: NavRow[] = [
    { label: "Activity", to: "/activity", icon: Activity },
    { label: "Storage", to: "/settings?tab=storage", icon: Database },
  ];
  const settingsItem: NavRow = {
    label: "Settings",
    to: "/settings?tab=appearance",
    icon: Settings,
  };

  return (
    <aside className={cn("sidebar scroll", className)}>
      <Link to="/dashboard" className="brand" onClick={onNavigate}>
        <div className="brand-mark">K</div>
        <div>
          <div className="brand-name">KnowledgeOS</div>
          <div className="brand-sub">local · v1.0</div>
        </div>
      </Link>

      <div className="nav-group">
        <div className="nav-label">Workspace</div>
        {workspace.map((item) => (
          <NavItem key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </div>

      <div className="nav-group">
        <div className="nav-label">Focus</div>
        {focus.map((item) => (
          <NavItem key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </div>

      <div className="nav-group">
        <div className="nav-label">Knowledge</div>
        {knowledge.map((item) => (
          <NavItem key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </div>

      <div className="nav-group">
        <div className="nav-label">System</div>
        {system.map((item) => (
          <NavItem key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </div>

      <div className="side-pin">
        <NavItem item={settingsItem} onNavigate={onNavigate} />
      </div>

      <div className="side-foot">
        <div className="status-row">
          <span
            className={cn(
              "dot",
              health.state === "offline" && "offline",
              health.state === "checking" && "idle",
            )}
          />
          <span className="status-text">
            {online
              ? "All local · SQLite WAL"
              : health.state === "offline"
                ? "Backend offline"
                : "Checking backend"}
          </span>
        </div>
        <div className="status-row">
          <span className="status-text">{embeddingLabel}</span>
        </div>
      </div>
    </aside>
  );
}
