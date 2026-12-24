import { LayoutGrid, Menu, MessageSquare, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export function TopBar({
  onOpenNav,
  onOpenPalette,
  chatOpen,
  onToggleChat,
}: {
  onOpenNav: () => void;
  onOpenPalette: () => void;
  chatOpen: boolean;
  onToggleChat: () => void;
}) {
  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-btn mobile-menu"
        onClick={onOpenNav}
        aria-label="Open navigation"
        title="Open navigation"
      >
        <Menu className="ico" />
      </button>

      <div
        className="searchbar"
        role="button"
        tabIndex={0}
        onClick={onOpenPalette}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpenPalette();
          }
        }}
        aria-label="Search notes, tasks and documents"
      >
        <Search className="ico sm" />
        <input
          readOnly
          placeholder="Search notes, tasks, documents…"
          aria-label="Search notes, tasks and documents"
          tabIndex={-1}
        />
        <kbd>⌘K</kbd>
      </div>

      <button
        type="button"
        className="icon-btn"
        title="Command palette"
        aria-label="Command palette"
        onClick={onOpenPalette}
      >
        <LayoutGrid className="ico" />
      </button>
      <button
        type="button"
        className={cn("icon-btn", chatOpen && "active")}
        title="Toggle chat"
        aria-label="Toggle chat"
        aria-pressed={chatOpen}
        onClick={onToggleChat}
      >
        <MessageSquare className="ico" />
      </button>
    </header>
  );
}
