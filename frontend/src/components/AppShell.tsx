import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { Chat } from "@/components/Chat";
import { CommandPalette } from "@/components/system/CommandPalette";
import { ChatSessionsProvider, useChatSessions } from "@/hooks/use-chat-sessions";
import { useBackendHealth } from "@/hooks/use-backend-health";
import { useGlobalShortcuts } from "@/hooks/use-global-shortcuts";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { useCallback, useEffect, useState, type ReactNode } from "react";

function ChatPanel({ onClose }: { onClose: () => void }) {
  const { activeId, newChatNonce } = useChatSessions();
  return <Chat key={`${activeId ?? "draft"}-${newChatNonce}`} onClose={onClose} />;
}

function Shell({
  children,
  hideChat,
}: {
  children: () => ReactNode;
  hideChat: boolean;
}) {
  const [navOpen, setNavOpen] = useState(false);
  const narrow = useMediaQuery("(max-width: 1220px)");
  const [chatOpen, setChatOpen] = useState(() => {
    if (typeof window === "undefined") return !hideChat;
    if (hideChat) return false;
    if (window.matchMedia("(max-width: 1220px)").matches) return false;
    try {
      const stored = window.localStorage.getItem("knowledgeos.chatOpen");
      return stored === null ? true : stored === "1";
    } catch {
      return true;
    }
  });
  const health = useBackendHealth();
  useGlobalShortcuts();

  useEffect(() => {
    const open = () => setChatOpen(true);
    window.addEventListener("kos:open-chat", open);
    return () => window.removeEventListener("kos:open-chat", open);
  }, []);

  // The note editor asks for space by auto-closing chat, but the toggle can
  // still reopen it while the editor stays open.
  useEffect(() => {
    if (hideChat) setChatOpen(false);
  }, [hideChat]);

  useEffect(() => {
    if (narrow) return;
    try {
      window.localStorage.setItem("knowledgeos.chatOpen", chatOpen ? "1" : "0");
    } catch {
      // Private mode: the choice still stays in memory for this page.
    }
  }, [chatOpen, narrow]);

  const openPalette = useCallback(() => {
    window.dispatchEvent(new Event("kos:open-palette"));
  }, []);

  const effectiveChatOpen = chatOpen;

  return (
    <div className="kos-app">
      <div
        className={cn(
          "app",
          !effectiveChatOpen && "chat-closed",
          narrow && effectiveChatOpen && "chat-mobile-open",
        )}
      >
        <Sidebar health={health} />
        <main className="main scroll" id="main">
          <TopBar
            onOpenNav={() => setNavOpen(true)}
            onOpenPalette={openPalette}
            chatOpen={effectiveChatOpen}
            onToggleChat={() => setChatOpen((value) => !value)}
          />
          {children()}
        </main>
        <button
          type="button"
          className="chat-backdrop"
          aria-label="Close chat"
          onClick={() => setChatOpen(false)}
        />
        <ChatPanel onClose={() => setChatOpen(false)} />
      </div>

      {navOpen ? (
        <div className="kos-mobile-nav">
          <button
            type="button"
            className="kos-mobile-backdrop"
            aria-label="Close navigation"
            onClick={() => setNavOpen(false)}
          />
          <div className="kos-mobile-panel">
            <Sidebar health={health} onNavigate={() => setNavOpen(false)} />
          </div>
        </div>
      ) : null}

      <CommandPalette />
    </div>
  );
}

/**
 * Shared desktop-style shell: navigation rail, main column and the persistent
 * Ask Knowledge panel. Pages render their own main content through children.
 */
export function AppShell({
  children,
  hideChat = false,
}: {
  children: () => ReactNode;
  /** Hide the right chat panel while the note editor is open. */
  hideChat?: boolean;
}) {
  return (
    <ChatSessionsProvider>
      <Shell hideChat={hideChat}>{children}</Shell>
    </ChatSessionsProvider>
  );
}
