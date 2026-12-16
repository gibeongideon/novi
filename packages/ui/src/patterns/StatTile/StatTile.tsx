import type { ReactNode } from "react";

import { cn } from "../../lib/cn.js";

export interface StatTileProps {
  label: ReactNode;
  /** The figure, already formatted. */
  value: ReactNode;
  /** Shown in the danger colour (a negative balance, a shortage). */
  negative?: boolean;
  /** Opens what the figure adds up; without it the tile is plain text. */
  onClick?: () => void;
  className?: string;
}

/** One headline figure with its label (dashboards, report headers). */
export function StatTile({ label, value, negative, onClick, className }: StatTileProps) {
  const body = (
    <>
      <span className="text-sm text-text-muted">{label}</span>
      <span className={cn("text-2xl font-semibold tabular-nums", negative && "text-danger")}>{value}</span>
    </>
  );
  const box = "grid gap-1 rounded-md border border-border bg-surface p-4 text-start";
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        box,
        "hover:border-primary focus-visible:outline-2 focus-visible:outline-primary",
        className,
      )}
    >
      {body}
    </button>
  ) : (
    <div className={cn(box, className)}>{body}</div>
  );
}
