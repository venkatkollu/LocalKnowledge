import { PrivacyIndicator } from "@/components/PrivacyIndicator";
import { StatusDot, type Tone } from "@/components/StatusDot";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Menu, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import type { BackendHealth } from "@/hooks/use-backend-health";

export function TopBar({
  onOpenNav,
  health,
  className,
}: {
  onOpenNav: () => void;
  health: BackendHealth;
  className?: string;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const tone: Tone =
    health.state === "online"
      ? "ok"
      : health.state === "offline"
        ? "bad"
        : "idle";
  const label =
    health.state === "online"
      ? "Backend online"
      : health.state === "offline"
        ? "Backend offline"
        : "Checking backend";

  return (
    <header
      className={cn(
        "flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background/80 px-3 backdrop-blur sm:px-4",
        className,
      )}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        onClick={onOpenNav}
        aria-label="Open navigation"
      >
        <Menu className="size-4" />
      </Button>

      <div className="flex min-w-0 items-center gap-2">
        <StatusDot tone={tone} pulse={health.state === "checking"} />
        <span className="truncate text-[12px] font-medium text-muted-foreground">
          {label}
        </span>
        {health.state === "online" && health.data.version ? (
          <span className="hidden font-mono text-[10.5px] text-muted-foreground/60 md:inline">
            v{health.data.version}
          </span>
        ) : null}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setTheme(isDark ? "light" : "dark")}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          title={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
        <PrivacyIndicator health={health} />
      </div>
    </header>
  );
}
