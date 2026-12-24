/** Small cross-component events shared by the shell, pages and chat panel. */

export const SCOPE_STORAGE_KEY = "knowledgeos.chatScope";
const WORKSPACE_CHANGED = "kos:workspace-changed";

export function announceWorkspaceChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(WORKSPACE_CHANGED));
}

export function onWorkspaceChange(handler: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(WORKSPACE_CHANGED, handler);
  return () => window.removeEventListener(WORKSPACE_CHANGED, handler);
}

export function readStoredScope(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(SCOPE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function storeScope(folderId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (folderId) window.localStorage.setItem(SCOPE_STORAGE_KEY, folderId);
    else window.localStorage.removeItem(SCOPE_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private mode; the scope still applies.
  }
}

export function openChatWithScope(folderId: string): void {
  storeScope(folderId);
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("kos:chat-scope", { detail: { folderId } }));
  window.dispatchEvent(new Event("kos:open-chat"));
}

export function askInChat(question: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("kos:ask", { detail: { question } }));
  window.dispatchEvent(new Event("kos:open-chat"));
}
