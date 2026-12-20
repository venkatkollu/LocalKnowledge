import { apiRequest } from "@/api/client";
import { AppShell } from "@/components/AppShell";
import { PageBody, PageHeader, Workspace } from "@/components/system/layout";
import { EmptyNote, KeyValue, KeyValueList, Panel } from "@/components/system/panels";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useChatSessions } from "@/hooks/use-chat-sessions";
import {
  PASSAGE_OPTIONS,
  resetPreferences,
  usePreferences,
} from "@/lib/preferences";
import { cn } from "@/lib/utils";
import { Download, RotateCcw, Trash2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useState, type ReactNode } from "react";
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

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 py-2.5 last:border-0">
      <div className="min-w-0 max-w-[40rem]">
        <p className="text-[12px] font-medium">{title}</p>
        <p className="mt-0.5 text-[11px] leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
      <div className="shrink-0">{children}</div>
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
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex rounded-lg border border-border bg-background p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={cn(
            "rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors duration-[var(--dur-quick)]",
            value === option.value
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function SettingsWorkspace() {
  const { preferences, update } = usePreferences();
  const { theme, setTheme } = useTheme();
  const { sessions, clearSessions } = useChatSessions();

  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const [identity] = useState(() => ({
    workspace: window.localStorage.getItem("knowledgeos.workspace") || "default",
    user: window.localStorage.getItem("knowledgeos.user") || "local",
    token: Boolean(window.localStorage.getItem("knowledgeos.token")),
  }));

  useEffect(() => {
    let disposed = false;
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

  const turnCount = useMemo(
    () => sessions.reduce((total, session) => total + session.turns.length, 0),
    [sessions],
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

  return (
    <Workspace>
      <PageHeader
        title="Settings"
        description="Display preferences, conversation data and the read-only runtime configuration."
      />
      <PageBody maxWidth="max-w-4xl">
        <Panel
          title="Appearance"
          description="Applies to this browser only."
        >
          <SettingRow
            title="Theme"
            description="Light and dark use the same tokens; system follows your operating system."
          >
            <Segmented
              label="Theme"
              value={theme ?? "system"}
              onChange={(value) => setTheme(value)}
              options={[
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
                { value: "system", label: "System" },
              ]}
            />
          </SettingRow>
        </Panel>

        <Panel
          title="Answers"
          description="How much evidence is retrieved and how each answer is presented."
        >
          <SettingRow
            title="Passages per answer"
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
          </SettingRow>
          <SettingRow
            title="Expand the first source"
            description="Open the top passage excerpt automatically when an answer arrives."
          >
            <Switch
              checked={preferences.expandSources}
              onCheckedChange={(checked) =>
                update({ expandSources: checked })
              }
              aria-label="Expand the first source automatically"
            />
          </SettingRow>
          <SettingRow
            title="Show evidence details"
            description="Display the decision badge, latency and source count above each answer."
          >
            <Switch
              checked={preferences.showEvidence}
              onCheckedChange={(checked) => update({ showEvidence: checked })}
              aria-label="Show evidence details on answers"
            />
          </SettingRow>
          <div className="pt-2.5">
            <Button variant="ghost" size="sm" onClick={resetDisplay}>
              <RotateCcw className="size-3.5" />
              Reset to defaults
            </Button>
          </div>
        </Panel>

        <Panel
          title="Conversations"
          description="Chat history is stored in this browser for the current workspace and never sent to the backend."
        >
          <SettingRow
            title={`${sessions.length} conversation${sessions.length === 1 ? "" : "s"} · ${turnCount} answer${turnCount === 1 ? "" : "s"}`}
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
          </SettingRow>
        </Panel>

        <Panel
          title="Workspace & access"
          description="Identity sent with every request to the local backend."
        >
          <KeyValueList
            entries={{
              Workspace: identity.workspace,
              User: identity.user,
              "Bearer token": identity.token
                ? "Configured"
                : "Not set (anonymous)",
            }}
          />
          <p className="mt-2 text-[11px] text-muted-foreground">
            {identity.token
              ? "Requests are authenticated with the stored token."
              : "The backend allows anonymous local use unless KNOWLEDGEOS_ALLOW_ANONYMOUS is disabled."}{" "}
            <Link
              to="/auth"
              className="text-foreground underline underline-offset-2 hover:text-[var(--term-info)]"
            >
              Change identity
            </Link>
          </p>
        </Panel>

        <Panel
          title="Runtime configuration"
          description="Reported by the backend and changed with environment variables, not from the browser."
        >
          {loading ? (
            <p className="text-[11.5px] text-muted-foreground">
              Loading runtime configuration…
            </p>
          ) : config ? (
            <div className="space-y-4">
              <div>
                <p className="mb-1 text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase">
                  Providers
                </p>
                {config.providers && config.providers.length > 0 ? (
                  <div className="rounded-md border border-border bg-background px-3 py-2">
                    {config.providers.map((provider) => (
                      <KeyValue
                        key={provider.id}
                        label={provider.role}
                        value={`${provider.name} · ${provider.model} · ${provider.base_url}`}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyNote>
                    No generation or embedding provider is registered in this
                    workspace.
                  </EmptyNote>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase">
                    Embeddings
                  </p>
                  <KeyValueList entries={stringEntries(config.embedding)} />
                </div>
                <div>
                  <p className="mb-1 text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase">
                    Limits
                  </p>
                  <KeyValueList entries={stringEntries(config.limits)} />
                </div>
              </div>
            </div>
          ) : (
            <EmptyNote>
              Could not load runtime configuration. The backend may be offline.
            </EmptyNote>
          )}
        </Panel>

        {storage ? (
          <Panel
            title="Storage"
            description="Where this workspace's originals and index live on disk."
          >
            <KeyValueList
              entries={{
                Documents: String(storage.documents ?? 0),
                Chunks: String(storage.chunks ?? 0),
                "Original size": formatBytes(storage.original_bytes),
                Backend: storage.storage ?? "local filesystem",
                "Data directory": storage.data_directory ?? "—",
              }}
            />
          </Panel>
        ) : null}
      </PageBody>
    </Workspace>
  );
}

export default function Settings() {
  return <AppShell>{() => <SettingsWorkspace />}</AppShell>;
}
