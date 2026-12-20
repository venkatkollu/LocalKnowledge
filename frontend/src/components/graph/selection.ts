/** What the graph inspector is currently describing. */
export type GraphSelection =
  | { kind: "workspace" }
  | { kind: "document"; documentId: string }
  | { kind: "version"; documentId: string; version: number }
  | { kind: "chunk"; documentId: string; chunkId: string };
