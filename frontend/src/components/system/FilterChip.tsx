import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Small filter chip used to filter notes, tasks and documents. */
export function FilterChip({
  active,
  onClick,
  count,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count?: number;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn("fchip", active && "active")}
    >
      {children}
      {count !== undefined ? <span className="c">{count}</span> : null}
    </button>
  );
}
