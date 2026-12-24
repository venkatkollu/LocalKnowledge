import { apiRequest } from "./client";
import type { Folder, FolderOverview } from "./types";

function normaliseFolder(value: Record<string, unknown>): Folder {
  return {
    id: String(value.id),
    name: String(value.name ?? "Folder"),
    description: typeof value.description === "string" ? value.description : null,
    overview: typeof value.overview === "string" ? value.overview : null,
    overviewUpdatedAt: Number(value.overview_updated_at ?? 0) || undefined,
    createdAt: Number(value.created_at ?? 0) || undefined,
    updatedAt: Number(value.updated_at ?? 0) || undefined,
    documents: Number(value.documents ?? 0),
    chunks: Number(value.chunks ?? 0),
  };
}

export async function fetchFolders(signal?: AbortSignal): Promise<Folder[]> {
  const payload = await apiRequest<{ folders: Record<string, unknown>[] }>("/folders", { signal });
  return (payload.folders ?? []).map(normaliseFolder);
}

export async function createFolder(name: string, description?: string): Promise<Folder> {
  const payload = await apiRequest<{ folder: Record<string, unknown> }>("/folders", {
    method: "POST",
    body: JSON.stringify({ name, description: description ?? undefined }),
    headers: { "Content-Type": "application/json" },
  });
  return normaliseFolder(payload.folder);
}

export async function renameFolder(id: string, name: string, description?: string | null): Promise<Folder> {
  const body: Record<string, unknown> = {};
  if (name) body.name = name;
  if (description !== undefined) body.description = description;
  const payload = await apiRequest<{ folder: Record<string, unknown> }>(`/folders/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
  return normaliseFolder(payload.folder);
}

export async function deleteFolder(id: string): Promise<void> {
  await apiRequest(`/folders/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function addDocumentsToFolder(id: string, documentIds: string[]): Promise<void> {
  await apiRequest(`/folders/${encodeURIComponent(id)}/documents`, {
    method: "POST",
    body: JSON.stringify({ document_ids: documentIds }),
    headers: { "Content-Type": "application/json" },
  });
}

export async function removeDocumentFromFolder(folderId: string, documentId: string): Promise<void> {
  await apiRequest(`/folders/${encodeURIComponent(folderId)}/documents/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
  });
}

function normaliseOverview(value: Record<string, unknown>): FolderOverview {
  return {
    folder: value.folder ? normaliseFolder(value.folder as Record<string, unknown>) : null,
    overview: String(value.overview ?? ""),
    generatedBy: String(value.generated_by ?? "heuristic"),
    documents: Array.isArray(value.documents)
      ? value.documents.map((entry) => {
          const item = entry as Record<string, unknown>;
          return {
            id: String(item.id ?? ""),
            filename: String(item.filename ?? ""),
            metadata: (item.metadata ?? undefined) as FolderOverview["documents"][number]["metadata"],
            metadataLabel: typeof item.metadata_label === "string" ? item.metadata_label : undefined,
            chunks: Number(item.chunks ?? 0) || undefined,
          };
        })
      : [],
  };
}

export async function fetchFolderOverview(folderId: string, refresh = false): Promise<FolderOverview> {
  const payload = await apiRequest<Record<string, unknown>>(
    `/folders/${encodeURIComponent(folderId)}/overview${refresh ? "?refresh=true" : ""}`,
    { timeoutMs: 90000 },
  );
  return normaliseOverview(payload);
}

export async function fetchWorkspaceOverview(refresh = false): Promise<FolderOverview> {
  const payload = await apiRequest<Record<string, unknown>>(
    `/overview${refresh ? "?refresh=true" : ""}`,
    { timeoutMs: 90000 },
  );
  return normaliseOverview(payload);
}

export async function moveDocumentToFolder(documentId: string, folderId: string | null): Promise<void> {
  await apiRequest(`/documents/${encodeURIComponent(documentId)}`, {
    method: "PATCH",
    body: JSON.stringify({ folder_id: folderId }),
    headers: { "Content-Type": "application/json" },
  });
}
