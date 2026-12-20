import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  Boxes,
  Database,
  FileStack,
  Gauge,
  Layers,
  Network,
  RefreshCcw,
  Settings,
  SlidersHorizontal,
} from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  /** One-line description shown in the settings sheet. */
  hint?: string;
}

/** Everyday sections, kept in the sidebar under the chat history. */
export const PRIMARY_NAV: NavItem[] = [
  { label: "Documents", icon: FileStack, to: "/documents" },
  { label: "Graph", icon: Network, to: "/graph" },
  { label: "Collections", icon: Layers, to: "/collections" },
  { label: "Sync queue", icon: RefreshCcw, to: "/sync" },
];

/** Measurement surfaces, merged into the settings sheet. */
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

/** Configuration and storage surfaces, merged into the settings sheet. */
export const SYSTEM_NAV: NavItem[] = [
  { label: "Models", icon: SlidersHorizontal, to: "/models", hint: "Providers and embeddings" },
  { label: "Indexes", icon: Boxes, to: "/indexes", hint: "Build, validate, roll back" },
  { label: "Storage", icon: Database, to: "/storage", hint: "Disk, database, exports" },
  { label: "Settings", icon: Settings, to: "/settings", hint: "Runtime configuration" },
];
