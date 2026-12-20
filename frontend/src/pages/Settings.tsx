import { apiRequest } from "@/api/client";
import { AppShell } from "@/components/AppShell";
import { Workspace } from "@/components/system/layout";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useChatSessions } from "@/hooks/use-chat-sessions";
import {
  PASSAGE_OPTIONS,
  resetPreferences,
  usePreferences,
} from "@/lib/preferences";
import { cn } from "@/lib/utils";
import {
  Cpu,
  Download,
  HardDrive,
  MessagesSquare,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { toast } from "sonner";

interface ProviderRow {
  id: string;
  name: string;
  kind: string;
  model: string;
  role: string;
  base_url: string;
}

interface RuntimeConfig {
  providers?: ProviderRow[];
  embedding?: Record<string, unknown>;
  limits?: Record<string, unknown>;
}

interface StorageInfo {
  documents?: number;
  original_bytes?: number;
  chunks?: number;
  storage?: string;
  data_directory?: string;
}

type SectionId =
  | "appearance"
  | "answers"
  | "conversations"
  | "workspace"
  | "runtime"
  | "storage";

const SECTIONS: {
  id: SectionId;
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    id: "appearance",
    label: "Appearance",
    title: "Appearance",
    description: "Choose how the workspace looks in this browser.",
    icon: Palette,
  },
  {
    id: "answers",
    label: "Answers",
    title: "Answers",
    description: "Control how much evidence is retrieved and how answers are shown.",
    icon: SlidersHorizontal,
  },
  {
    id: "conversations",
    label: "Conversations",
    title: "Conversations",
    description: "Your chat history lives only in this browser for the current workspace.",
    icon: MessagesSquare,
  },
  {
    id: "workspace",
    label: "Workspace & access",
    title: "Workspace & access",
    description: "The identity sent with each request to the local backend.",
    icon: UserRound,
  },
  {
    id: "runtime",
    label: "Runtime",
    title: "Runtime configuration",
    description: "Read-only settings reported by the backend. Change them with environment variables.",
    icon: Cpu,
  },
  {
    id: "storage",
    label: "Storage",
    title: "Storage",
    description: "Where this workspace's originals and index live on disk.",
    icon: HardDrive,
  },
];

function formatBytes(value?: number): string {
  if (!value || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function stringEntries(value?: Record<string, unknown>): Record<string, string> {
  if (!value) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key.replace(/_/g, " "),
      typeof entry === "boolean"
        ? entry
          ? "enabled"
          : "disabled"
        : String(entry ?? "—"),
    ]),
  );
}

function Group({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card/70",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0 max-w-[26rem]">
        <p className="text-[12.5px] font-medium leading-5">{label}</p>
        {description ? (
          <p className="mt-0.5 text-[11.5px] leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 px-4 py-2.5">
      <span className="shrink-0 text-[12px] text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-right font-mono text-[11.5px] text-foreground/90">
        {value}
      </span>
    </div>
  );
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; icon?: LucideIcon }[];
  onChange: (value: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5"
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] font-medium transition-colors duration-[var(--dur-quick)]",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon ? <Icon className="size-3.5" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/70 px-4 py-3.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-[19px] font-semibold tracking-tight tabular-nums">
        {value}
      </p>
    </div>
  );
}

function SettingsWorkspace() {
  const { preferences, update } = usePreferences();
  const { theme, setTheme } = useTheme();
  const { sessions, clearSessions } = useChatSessions();

  const [section, setSection] = useState<SectionId>("appearance");
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const [identity] = useState(() => ({
    workspace: window.localStorage.getItem("knowledgeos.workspace") || "default",
    user: window.localStorage.getItem("knowledgeos.user") || "local",
    token: Boolean(window.localStorage.getItem("knowledgeos.token")),
  }));

  const loadData = useCallback(() => {
    let disposed = false;
    setLoading(true);
    void Promise.all([
      apiRequest<RuntimeConfig>("/config").catch(() => null),
      apiRequest<StorageInfo>("/storage").catch(() => null),
    ]).then(([nextConfig, nextStorage]) => {
      if (disposed) return;
      setConfig(nextConfig);
      setStorage(nextStorage);
      setLoading(false);
    });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => loadData(), [loadData]);

  const activeSection = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];

  const turnCount = useMemo(
    () => sessions.reduce((total, session) => total + session.turns.length, 0),
    [sessions],
  );

  const embeddingEntries = useMemo(
    () => stringEntries(config?.embedding),
    [config?.embedding],
  );
  const limitEntries = useMemo(
    () => stringEntries(config?.limits),
    [config?.limits],
  );

  const exportConversations = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      workspace: identity.workspace,
      sessions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `knowledgeos-conversations-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Conversations exported");
  };

  const clearHistory = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearSessions();
    setConfirmClear(false);
    toast.success("Conversation history cleared");
  };

  const resetDisplay = () => {
    resetPreferences();
    toast.success("Display preferences reset");
  };

  const navButton = (item: (typeof SECTIONS)[number], compact: boolean) => {
    const Icon = item.icon;
    const active = section === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSection(item.id)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex shrink-0 items-center gap-2.5 rounded-lg text-[12px] font-medium transition-colors duration-[var(--dur-quick)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
          compact ? "px-3 py-1.5" : "w-full px-2.5 py-2 text-left",
          active
            ? compact
              ? "bg-accent text-accent-foreground"
              : "bg-accent text-accent-foreground"
            : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        {item.label}
      </button>
    );
  };

  return (
    <Workspace>
      <div className="flex min-h-0 flex-1">
        <aside
          className="hidden w-56 shrink-0 flex-col border-r border-border/70 bg-sidebar/50 p-3 md:flex lg:w-60"
          aria-label="Settings sections"
        >
          <p className="px-2.5 pt-2 pb-2 text-[10.5px] font-medium tracking-[0.16em] text-muted-foreground/70 uppercase">
            Settings
          </p>
          <nav className="flex flex-col gap-0.5">
            {SECTIONS.map((item) => navButton(item, false))}
          </nav>
        </aside>

        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-2xl px-5 py-7 sm:px-8 sm:py-9">
            <div
              className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-2 md:hidden"
              aria-label="Settings sections"
            >
              {SECTIONS.map((item) => navButton(item, true))}
            </div>

            <header className="mb-6">
              <h1 className="text-[19px] font-semibold tracking-tight">
                {activeSection.title}
              </h1>
              <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
                {activeSection.description}
              </p>
            </header>

            {section === "appearance" ? (
              <div className="space-y-4">
                <Group>
                  <Row
                    label="Theme"
                    description="Light and dark use the same tokens. System follows your operating system setting."
                  >
                    <Segmented
                      label="Theme"
                      value={theme ?? "system"}
                      onChange={(value) => setTheme(value)}
                      options={[
                        { value: "light", label: "Light", icon: Sun },
                        { value: "dark", label: "Dark", icon: Moon },
                        { value: "system", label: "System", icon: Monitor },
                      ]}
                    />
                  </Row>
                </Group>
                <p className="text-[11px] text-muted-foreground">
                  Display preferences apply to this browser only.
                </p>
              </div>
            ) : null}

            {section === "answers" ? (
              <div className="space-y-4">
                <Group>
                  <Row
                    label="Passages per answer"
                    description="How many chunks are retrieved before answering. More passages widen the evidence but cost latency and context."
                  >
                    <Segmented
                      label="Passages per answer"
                      value={String(preferences.passages)}
                      onChange={(value) => update({ passages: Number(value) })}
                      options={PASSAGE_OPTIONS.map((count) => ({
                        value: String(count),
                        label: String(count),
                      }))}
                    />
                  </Row>
                  <Row
                    label="Expand the first source"
                    description="Open the top passage excerpt automatically when an answer arrives."
                  >
                    <Switch
                      checked={preferences.expandSources}
                      onCheckedChange={(checked) =>
                        update({ expandSources: checked })
                      }
                      aria-label="Expand the first source automatically"
                    />
                  </Row>
                  <Row
                    label="Show evidence details"
                    description="Display the decision badge, latency and source count above each answer."
                  >
                    <Switch
                      checked={preferences.showEvidence}
                      onCheckedChange={(checked) =>
                        update({ showEvidence: checked })
                      }
                      aria-label="Show evidence details on answers"
                    />
                  </Row>
                </Group>
                <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={resetDisplay}>
                  <RotateCcw className="size-3.5" />
                  Reset to defaults
                </Button>
              </div>
            ) : null}

            {section === "conversations" ? (
              <div className="space-y-4">
                <Group>
                  <Row
                    label={`${sessions.length} conversation${sessions.length === 1 ? "" : "s"} · ${turnCount} answer${turnCount === 1 ? "" : "s"}`}
                    description="Export keeps the full question, answer and citation set for each turn."
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={exportConversations}
                        disabled={sessions.length === 0}
                      >
                        <Download className="size-3.5" />
                        Export JSON
                      </Button>
                      <Button
                        variant={confirmClear ? "destructive" : "outline"}
                        size="sm"
                        onClick={clearHistory}
                        disabled={sessions.length === 0}
                        onBlur={() => setConfirmClear(false)}
                      >
                        <Trash2 className="size-3.5" />
                        {confirmClear ? "Confirm clear" : "Clear history"}
                      </Button>
                    </div>
                  </Row>
                </Group>
                <p className="text-[11px] text-muted-foreground">
                  Conversations are saved in this browser only and are never sent to the backend.
                </p>
              </div>
            ) : null}

            {section === "workspace" ? (
              <div className="space-y-4">
                <Group>
                  <InfoRow label="Workspace" value={identity.workspace} />
                  <InfoRow label="User" value={identity.user} />
                  <InfoRow
                    label="Bearer token"
                    value={identity.token ? "Configured" : "Not set (anonymous)"}
                  />
                </Group>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="max-w-md text-[11px] leading-5 text-muted-foreground">
                    {identity.token
                      ? "Requests are authenticated with the stored token."
                      : "The backend allows anonymous local use unless KNOWLEDGEOS_ALLOW_ANONYMOUS is disabled."}
                  </p>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/auth">Change identity</Link>
                  </Button>
                </div>
              </div>
            ) : null}

            {section === "runtime" ? (
              loading ? (
                <div className="space-y-2" aria-label="Loading runtime configuration">
                  <div className="h-16 animate-pulse rounded-xl bg-muted/60" />
                  <div className="h-28 animate-pulse rounded-xl bg-muted/40" />
                </div>
              ) : config ? (
                <div className="space-y-5">
                  <div>
                    <h2 className="mb-2 px-1 text-[11px] font-medium tracking-[0.1em] text-muted-foreground/80 uppercase">
                      Providers
                    </h2>
                    {config.providers && config.providers.length > 0 ? (
                      <Group>
                        {config.providers.map((provider) => (
                          <InfoRow
                            key={provider.id}
                            label={provider.role}
                            value={`${provider.name} · ${provider.model} · ${provider.base_url}`}
                          />
                        ))}
                      </Group>
                    ) : (
                      <p className="px-1 text-[11.5px] text-muted-foreground">
                        No generation or embedding provider is registered in this workspace.
                      </p>
                    )}
                  </div>
                  <div>
                    <h2 className="mb-2 px-1 text-[11px] font-medium tracking-[0.1em] text-muted-foreground/80 uppercase">
                      Embeddings
                    </h2>
                    <Group>
                      {Object.entries(embeddingEntries).map(([label, value]) => (
                        <InfoRow key={label} label={label} value={value} />
                      ))}
                    </Group>
                  </div>
                  <div>
                    <h2 className="mb-2 px-1 text-[11px] font-medium tracking-[0.1em] text-muted-foreground/80 uppercase">
                      Limits
                    </h2>
                    <Group>
                      {Object.entries(limitEntries).map(([label, value]) => (
                        <InfoRow key={label} label={label} value={value} />
                      ))}
                    </Group>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/70 px-4 py-3">
                  <p className="text-[11.5px] text-muted-foreground">
                    Could not load runtime configuration. The backend may be offline.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => loadData()}>
                    Retry
                  </Button>
                </div>
              )
            ) : null}

            {section === "storage" ? (
              loading && !storage ? (
                <div className="grid gap-3 sm:grid-cols-3" aria-label="Loading storage">
                  <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
                  <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
                  <div className="h-20 animate-pulse rounded-xl bg-muted/60" />
                </div>
              ) : storage ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Metric label="Documents" value={String(storage.documents ?? 0)} />
                    <Metric label="Chunks" value={String(storage.chunks ?? 0)} />
                    <Metric label="Original size" value={formatBytes(storage.original_bytes)} />
                  </div>
                  <Group>
                    <InfoRow label="Backend" value={storage.storage ?? "local filesystem"} />
                    <InfoRow label="Data directory" value={storage.data_directory ?? "—"} />
                  </Group>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/70 px-4 py-3">
                  <p className="text-[11.5px] text-muted-foreground">
                    Could not load storage details. The backend may be offline.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => loadData()}>
                    Retry
                  </Button>
                </div>
              )
            ) : null}
          </div>
        </div>
      </div>
    </Workspace>
  );
}

export default function Settings() {
  return <AppShell>{() => <SettingsWorkspace />}</AppShell>;
}
