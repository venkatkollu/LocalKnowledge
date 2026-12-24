import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Safe markdown rendering for note previews (GFM tables, task lists and code). */
export function NotePreview({ content }: { content: string }) {
  if (!content.trim()) {
    return (
      <div className="editor-preview scroll">
        <p style={{ color: "var(--ink-3)", fontSize: 12 }}>Nothing to preview yet.</p>
      </div>
    );
  }
  return (
    <div className="editor-preview scroll">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}
