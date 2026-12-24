import { RotateCcw, SkipForward } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { FocusMode } from "@/api/types";
import { FOCUS_MODES, modeMinutes } from "@/lib/focus";
import { cn } from "@/lib/utils";

const RADIUS = 96;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function secondsFor(mode: FocusMode): number {
  return FOCUS_MODES.find((item) => item.key === mode)?.seconds ?? 25 * 60;
}

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/**
 * Pomodoro ring. The countdown is computed from a target timestamp instead of
 * decrementing a counter, so it stays accurate when the tab is in the
 * background or the browser throttles timers.
 */
export function FocusTimer({
  onComplete,
  stats,
  autoStart = false,
}: {
  onComplete: (mode: FocusMode, minutes: number) => Promise<void> | void;
  stats?: { todayMinutes: number; todaySessions: number; streak: number };
  autoStart?: boolean;
}) {
  const [mode, setMode] = useState<FocusMode>("focus");
  const [remaining, setRemaining] = useState(() => secondsFor("focus"));
  const [running, setRunning] = useState(autoStart);
  const endsAtRef = useRef(0);
  const modeRef = useRef<FocusMode>("focus");
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const total = secondsFor(mode);

  const switchMode = useCallback((next: FocusMode) => {
    modeRef.current = next;
    setMode(next);
    setRemaining(secondsFor(next));
  }, []);

  const complete = useCallback(async () => {
    const finished = modeRef.current;
    setRunning(false);
    const minutes = modeMinutes(finished);
    try {
      await onCompleteRef.current(finished, minutes);
    } catch (error) {
      toast.error("Could not log session", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
    switchMode(finished === "focus" ? "short" : "focus");
  }, [switchMode]);

  useEffect(() => {
    if (!running) return;
    endsAtRef.current = Date.now() + remaining * 1000;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) {
        window.clearInterval(id);
        void complete();
      }
    }, 250);
    return () => window.clearInterval(id);
    // `remaining` is only read when the timer starts, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, complete]);

  const start = () => setRunning(true);

  const pause = () => {
    const left = Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000));
    setRunning(false);
    setRemaining(left);
  };

  const reset = () => {
    setRunning(false);
    setRemaining(total);
  };

  const skip = () => {
    setRunning(false);
    switchMode(mode === "focus" ? "short" : "focus");
    toast("Skipped — no session logged");
  };

  const progress = total > 0 ? remaining / total : 0;
  const isFocus = mode === "focus";

  return (
    <div className="focus-card">
      <div className="focus-modes" role="tablist" aria-label="Timer mode">
        {FOCUS_MODES.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={mode === item.key}
            disabled={running}
            onClick={() => switchMode(item.key)}
            className={cn("focus-mode", mode === item.key && "active")}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="focus-ring">
        <svg viewBox="0 0 220 220" aria-hidden="true">
          <circle className="track" cx="110" cy="110" r={RADIUS} />
          <circle
            className={cn("prog", !isFocus && "break")}
            cx="110"
            cy="110"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
          />
        </svg>
        <div className="focus-time">
          <span className="focus-clock">{clock(remaining)}</span>
          <span className="focus-state">
            {running ? (isFocus ? "Focusing" : "Break") : "Ready"}
          </span>
        </div>
      </div>

      <div className="focus-controls">
        <button
          type="button"
          className="icon-btn"
          onClick={reset}
          aria-label="Reset timer"
          title="Reset"
        >
          <RotateCcw className="ico" />
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={running ? pause : start}
        >
          {running
            ? "Pause"
            : remaining < total
              ? "Resume"
              : isFocus
                ? "Start focus"
                : "Start break"}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={skip}
          aria-label="Skip session"
          title="Skip"
        >
          <SkipForward className="ico" />
        </button>
      </div>

      <div className="focus-stats">
        <div className="fstat">
          <div className="fstat-l">Today</div>
          <div className="fstat-v">
            {stats?.todayMinutes ?? 0}
            <small>m</small>
          </div>
        </div>
        <div className="fstat">
          <div className="fstat-l">Sessions</div>
          <div className="fstat-v">{stats?.todaySessions ?? 0}</div>
        </div>
        <div className="fstat">
          <div className="fstat-l">Streak</div>
          <div className="fstat-v">
            {stats?.streak ?? 0}
            <small>d</small>
          </div>
        </div>
      </div>
    </div>
  );
}
