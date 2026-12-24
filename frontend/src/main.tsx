import '@vly-ai/integrations';
import { Toaster } from "@/components/ui/sonner";
import { VlyToolbar } from "./components/vly-toolbar-readonly.tsx";
import React, { StrictMode, useEffect, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ThemeProvider } from "next-themes";
import "./index.css";
import "./kos.css";

// Lazy load route components for better code splitting
const KnowledgeOS = lazy(() => import("./pages/KnowledgeOS.tsx"));
const DocumentsPage = lazy(() => import("./pages/Documents.tsx"));
const GraphPage = lazy(() => import("./pages/Graph.tsx"));
const CollectionsPage = lazy(() => import("./pages/Collections.tsx"));
const SyncQueuePage = lazy(() => import("./pages/SyncQueue.tsx"));
const ActivityPage = lazy(() => import("./pages/Activity.tsx"));
const PerformancePage = lazy(() => import("./pages/Performance.tsx"));
const EvaluationsPage = lazy(() => import("./pages/Evaluations.tsx"));
const SettingsPage = lazy(() => import("./pages/Settings.tsx"));
const AuthPage = lazy(() => import("./pages/Auth.tsx"));
const Dashboard = lazy(() => import("./pages/Dashboard.tsx"));
const NotesPage = lazy(() => import("./pages/Notes.tsx"));
const TasksPage = lazy(() => import("./pages/Tasks.tsx"));
const CalendarPage = lazy(() => import("./pages/Calendar.tsx"));
const FocusPage = lazy(() => import("./pages/Focus.tsx"));
const HabitsPage = lazy(() => import("./pages/Habits.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

// Simple loading fallback for route transitions
function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-muted-foreground">Loading...</div>
    </div>
  );
}

/** Silent error boundary — if VlyToolbar crashes it renders nothing instead of
 *  crashing the whole app (e.g. hook errors in the browser runtime). */
class ToolbarErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err: Error) {
    console.warn("[VlyToolbar] Caught error, toolbar disabled:", err.message);
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

/** Hard guard so runtime errors never leave the preview as a blank page. */
class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; stack: string }
> {
  state = { hasError: false, message: "", stack: "" };
  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error.message || "Unknown runtime error",
      stack: error.stack || "",
    };
  }
  componentDidCatch(err: Error) {
    console.error("[Preview] Root crash:", err);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-lg text-center">
            <p className="text-sm font-semibold">Preview runtime error</p>
            <p className="mt-2 text-xs text-muted-foreground break-words">
              {this.state.message}
            </p>
            {this.state.stack && (
              <pre className="mt-3 text-left text-[10px] leading-4 text-muted-foreground/80 max-h-40 overflow-auto rounded border border-border/60 p-2">
                {this.state.stack}
              </pre>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteSyncer() {
  const location = useLocation();
  useEffect(() => {
    window.parent.postMessage(
      { type: "iframe-route-change", path: location.pathname },
      "*",
    );
  }, [location.pathname]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.data?.type === "navigate") {
        if (event.data.direction === "back") window.history.back();
        if (event.data.direction === "forward") window.history.forward();
      }
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return null;
}


createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <ToolbarErrorBoundary>
        <VlyToolbar />
      </ToolbarErrorBoundary>
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        storageKey="knowledgeos.theme"
        disableTransitionOnChange
      >
        <BrowserRouter>
          <RouteSyncer />
          <Suspense fallback={<RouteLoading />}>
            <Routes>
              <Route path="/" element={<Navigate to="/notes" replace />} />
              <Route path="/ask" element={<KnowledgeOS />} />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/graph" element={<GraphPage />} />
              <Route path="/collections" element={<CollectionsPage />} />
              <Route path="/sync" element={<SyncQueuePage />} />
              <Route path="/activity" element={<ActivityPage />} />
              <Route path="/performance" element={<PerformancePage />} />
              <Route path="/evaluations" element={<EvaluationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/models" element={<Navigate to="/settings?tab=models" replace />} />
              <Route path="/indexes" element={<Navigate to="/settings?tab=indexes" replace />} />
              <Route path="/storage" element={<Navigate to="/settings?tab=storage" replace />} />
              <Route
                path="/auth"
                element={<AuthPage />}
              />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/focus" element={<FocusPage />} />
              <Route path="/habits" element={<HabitsPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>        </BrowserRouter>
      </ThemeProvider>
      <Toaster position="bottom-left" closeButton={false} />
    </RootErrorBoundary>
  </StrictMode>,
);
