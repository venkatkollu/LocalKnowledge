import { NavLink, useNavigate } from "react-router";
import { MessageSquarePlus, Settings2, Trash2 } from "lucide-react";

import { GraphLines } from "@/components/GraphLines";
import { StatusDot, type Tone } from "@/components/StatusDot";
import { useChatSessions } from "@/hooks/use-chat-sessions";
import { groupSessionsByDate } from "@/lib/chat-sessions";
import {
  ANALYSIS_NAV,
  WORKSPACE_NAV,
  type NavItem,
} from "@/lib/system";
import { cn } from "@/lib/utils";
import type { BackendHealth } from "@/hooks/use-backend-health";

const ROW =
  "flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[12.5px] transition-colors duration-[var(--dur-quick)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";
const ROW_IDLE =
  "text-muted-foreground hover:bg-sidebar-accent/55 hover:text-foreground";
const ROW_ACTIVE =
  "bg-sidebar-accent font-medium text-sidebar-accent-foreground";

const GROUP_LABEL =
  "px-2 pb-1 text-[9.5px] font-medium tracking-[0.16em] text-muted-foreground/70 uppercase";

/** A labeled group of direct links in the navigation rail. */
function SidebarGroup({
  label,
  items,
  onNavigate,
  className,
}: {
  label: string;
  items: NavItem[];
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <section aria-label={label} className={className}>
      <p className={GROUP_LABEL}>{label}</p>
      <ul className="space-y-0.5">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              onClick={onNavigate}
              title={item.hint}
              className={({ isActive }) =>
                cn(ROW, isActive ? ROW_ACTIVE : ROW_IDLE)
              }
            >
              <item.icon className="size-3.5 shrink-0" />
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Sidebar({
  onNavigate,
  health,
  className,
}: {
  /** Called after a nav link is followed, so the mobile drawer can close. */
  onNavigate?: () => void;
  health: BackendHealth;
  className?: string;
}) {
  const { sessions, activeId, openSession, startNewChat, deleteSession } =
    useChatSessions();
  const navigate = useNavigate();

  const groups = groupSessionsByDate(sessions);
  const online = health.state === "online";
  const tone: Tone = online
    ? "ok"
    : health.state === "offline"
      ? "bad"
      : "idle";
  const documents = online ? (health.data.documents ?? 0) : null;

  const newChat = () => {
    startNewChat();
    navigate("/");
    onNavigate?.();
  };

  const open = (id: string) => {
    openSession(id);
    navigate("/");
    onNavigate?.();
  };

  return (
    <aside
      className={cn(
        "flex w-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground",
        className,
      )}
    >
      <div className="shrink-0 px-3 pt-3">
        <div className="flex items-center gap-2.5 px-1">
          <div className="grid size-7 shrink-0 place-items-center rounded-lg border border-[var(--term-ok)]/35 bg-[var(--term-ok)]/10 text-[12px] font-bold text-[var(--term-ok)]">
            K
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight tracking-tight">
              Local KnowledgeOS
            </p>
            <p className="truncate text-[10.5px] leading-tight text-muted-foreground">
              {online
                ? `${documents} document${documents === 1 ? "" : "s"} indexed`
                : health.state === "offline"
                  ? "Backend unavailable"
                  : "Connecting…"}
            </p>
          </div>
        </div>
        <GraphLines className="mt-1 h-7 w-full opacity-80" />
      </div>

      <div className="shrink-0 px-2 pt-1">
        <button
          type="button"
          onClick={newChat}
          className="flex w-full items-center gap-2 rounded-lg border border-sidebar-border bg-background/60 px-2.5 py-2 text-[12.5px] font-medium transition-colors duration-[var(--dur-quick)] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <MessageSquarePlus className="size-3.5" />
          New chat
        </button>
      </div>

      <nav
        aria-label="Chat history"
        className="kos-scroll min-h-0 flex-1 overflow-y-auto px-2 py-3"
      >
        {groups.length === 0 ? (
          <p className="px-2 py-1 text-[11.5px] leading-5 text-muted-foreground">
            Conversations collect here as you ask questions.
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.label} className="mb-3 last:mb-0">
              <p className={GROUP_LABEL}>{group.label}</p>
              <ul className="kos-stagger space-y-0.5">
                {group.sessions.map((session) => {
                  const active = session.id === activeId;
                  return (
                    <li key={session.id} className="group/chat relative">
                      <button
                        type="button"
                        onClick={() => open(session.id)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex w-full items-center rounded-lg py-1.5 pr-8 pl-2 text-left text-[12.5px] transition-colors duration-[var(--dur-quick)]",
                          active ? ROW_ACTIVE : ROW_IDLE,
                        )}
                      >
                        <span className="truncate">{session.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSession(session.id)}
                        aria-label={`Delete conversation: ${session.title}`}
                        title="Delete conversation"
                        className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity duration-[var(--dur-quick)] group-hover/chat:opacity-100 hover:bg-background hover:text-[var(--term-bad)] focus-visible:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border px-2 py-2">
        <div className="kos-scroll max-h-[46vh] overflow-y-auto pr-0.5">
          <SidebarGroup
            label="Workspace"
            items={WORKSPACE_NAV}
            onNavigate={onNavigate}
          />
          <SidebarGroup
            label="Analysis"
            items={ANALYSIS_NAV}
            onNavigate={onNavigate}
            className="mt-3"
          />
          <div className="my-2 border-t border-sidebar-border" />
          <NavLink
            to="/settings"
            onClick={onNavigate}
            title="Appearance, answers and system settings"
            className={({ isActive }) =>
              cn(ROW, isActive ? ROW_ACTIVE : ROW_IDLE)
            }
          >
            <Settings2 className="size-3.5 shrink-0" />
            Settings
          </NavLink>
        </div>

        <div className="mt-1.5 flex items-center gap-2 px-2 text-[10.5px] text-muted-foreground/80">
          <StatusDot tone={tone} pulse={health.state === "checking"} />
          <span className="truncate">
            {online
              ? "Local backend online"
              : health.state === "offline"
                ? "Backend offline"
                : "Checking backend"}
          </span>
          {online && health.data.version ? (
            <span className="ml-auto font-mono text-[9.5px]">
              v{health.data.version}
            </span>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
