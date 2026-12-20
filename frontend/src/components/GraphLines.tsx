import { cn } from "@/lib/utils";
import { useId } from "react";

/**
 * Decorative line-graph motif used as a quiet backdrop. Two hand-shaped
 * polylines: one drawn on load, one a faint dashed baseline. Purely visual —
 * it is hidden from assistive tech and never animates when motion is reduced.
 */
export function GraphLines({ className }: { className?: string }) {
  const id = useId();
  const stroke = `kos-line-${id.replace(/:/g, "")}`;

  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="0 0 320 96"
      preserveAspectRatio="none"
      fill="none"
      className={cn("graph-lines pointer-events-none select-none", className)}
    >
      <defs>
        <linearGradient id={stroke} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--term-ok)" stopOpacity="0" />
          <stop offset="35%" stopColor="var(--term-ok)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--term-info)" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <path
        d="M0 78 C 34 78, 44 46, 76 45 C 108 44, 116 66, 144 58 C 172 50, 186 14, 216 22 C 244 29, 258 52, 320 18"
        stroke={`url(#${stroke})`}
        strokeWidth="1.5"
        className="graph-line"
      />
      <path
        d="M0 88 C 40 84, 62 70, 96 72 C 132 74, 154 58, 190 60 C 226 62, 250 34, 320 36"
        stroke="var(--border)"
        strokeWidth="1"
        strokeDasharray="3 6"
      />
    </svg>
  );
}
