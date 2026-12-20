import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  FileStack,
  Gauge,
  Layers,
  Network,
  RefreshCcw,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  /** Short description shown as a tooltip in the sidebar. */
  hint?: string;
}

/** Workspace pages shown in the main navigation rail. */
export const WORKSPACE_NAV: NavItem[] = [
  { label: "Documents", icon: FileStack, to: "/documents", hint: "Files and folders" },
  { label: "Graph", icon: Network, to: "/graph", hint: "Entities and relations" },
  { label: "Collections", icon: Layers, to: "/collections", hint: "Grouped sources" },
  { label: "Sync queue", icon: RefreshCcw, to: "/sync", hint: "Pending sync work" },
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
