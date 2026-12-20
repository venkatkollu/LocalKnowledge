import { AppShell } from "@/components/AppShell";
import { Chat } from "@/components/Chat";
import { useChatSessions } from "@/hooks/use-chat-sessions";

/**
 * A fresh `Chat` instance per conversation: switching sessions (or starting a
 * new chat) resets composer, streaming and error state without effects.
 */
function Conversation() {
  const { activeId, newChatNonce } = useChatSessions();
  return <Chat key={`${activeId ?? "draft"}-${newChatNonce}`} />;
}

export default function KnowledgeOS() {
  return (
    <AppShell>
      {() => (
        <main className="flex min-w-0 flex-1 flex-col">
          <Conversation />
        </main>
      )}
    </AppShell>
  );
}
