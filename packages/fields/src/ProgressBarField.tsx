/**
 * `progressbar` (P2.13.10): a value against its maximum (`options.max_value`: a number or the
 * name of a field holding it; 100 by default, then shown as a percentage), as a bar and figures
 * in the user's number format. Read-only, as Odoo's unless the arch makes it editable.
 */
import { useFormat } from "@novi/engine";

import type { FieldProps } from "./contract.js";

export function ProgressBarField({ value, options, context, label, meta }: FieldProps<number | false>) {
  const fmt = useFormat();
  const raw = options.max_value;
  const max = typeof raw === "number" ? raw : typeof raw === "string" ? Number(context[raw]) || 0 : 100;
  const v = Number(value) || 0;
  const pct = max > 0 ? Math.min(100, Math.max(0, (v / max) * 100)) : 0;
  return (
    <span className="inline-flex w-full min-w-32 items-center gap-2">
      <progress
        className="h-2 flex-1 overflow-hidden rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-primary"
        value={pct}
        max={100}
        aria-label={label ?? meta.string}
      />
      <span className="text-xs tabular-nums text-text-muted">
        {raw === undefined ? `${fmt.float(pct, { digits: 0 })}%` : `${fmt.float(v)} / ${fmt.float(max)}`}
      </span>
    </span>
  );
}
