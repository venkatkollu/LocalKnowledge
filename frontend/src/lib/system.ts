import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  CalendarDays,
  FileStack,
  FileText,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Network,
  RefreshCcw,
  Repeat,
  Timer,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  /** Short description shown as a tooltip in the sidebar. */
  hint?: string;
  /** Match the path exactly (needed for single-path destinations). */
  end?: boolean;
}

/** Workspace pages shown in the main navigation rail. */
export const WORKSPACE_NAV: NavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard", hint: "Today at a glance" },
  { label: "Ask Knowledge", icon: MessageSquare, to: "/ask", hint: "Scoped chat with citations", end: true },
  { label: "Notes", icon: FileText, to: "/notes", hint: "Markdown notes, tags and colors" },
  { label: "Tasks", icon: ListChecks, to: "/tasks", hint: "To-dos with due dates and priority" },
  { label: "Calendar", icon: CalendarDays, to: "/calendar", hint: "Tasks and focus sessions by week" },
  { label: "Folders", icon: FolderOpen, to: "/collections", hint: "Notebooks, overviews and folder chat" },
  { label: "Documents", icon: FileStack, to: "/documents", hint: "Files and folders" },
  { label: "Graph", icon: Network, to: "/graph", hint: "Entities and relations" },
  { label: "Sync queue", icon: RefreshCcw, to: "/sync", hint: "Pending sync work" },
];

/** Focus and habit tools shown in the sidebar. */
export const FOCUS_NAV: NavItem[] = [
  { label: "Focus timer", icon: Timer, to: "/focus", hint: "Pomodoro timer and session log" },
  { label: "Habits", icon: Repeat, to: "/habits", hint: "Daily check-ins and streaks" },
];

/** Measurement pages shown under Analysis in the main navigation rail. */
export const ANALYSIS_NAV: NavItem[] = [
  {
    label: "Activity",
    icon: Activity,
    to: "/activity",
    hint: "Every sync, index and failure",
  },
  {
    label: "Performance",
    icon: Gauge,
    to: "/performance",
    hint: "Latency and pipeline stages",
  },
  {
    label: "Evaluations",
    icon: BarChart3,
    to: "/evaluations",
    hint: "Answer outcomes per index",
  },
];
