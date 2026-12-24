import { AppShell } from "@/components/AppShell";

export default function KnowledgeOS() {
  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Ask Knowledge</h1>
              <div className="page-sub">Scoped · cited · verified</div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">Chat</span>
              <span className="card-note">toggle on the right →</span>
            </div>
            <p style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.6 }}>
              The chat panel is on the right. Use the scope selector to lock it to a
              folder, or leave it on <strong>All folders</strong> to search everything.
              Questions that ask across papers (e.g. “batch all questions from every
              year for mid-1”) trigger synthesis mode with a fair evidence budget per
              document.
            </p>
          </div>
        </div>
      )}
    </AppShell>
  );
}
