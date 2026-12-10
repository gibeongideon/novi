/**
 * Odoo's activity widgets (`kanban_activity`, `list_activity`) as NOVI shows them: a clock
 * coloured by the record's activity state (overdue, today, planned), its summary on hover.
 * The state comes from the record (`activity_state`, loaded with the widget: WIDGET_FIELDS).
 * Read-only: activities are planned and done in the activity view and the chatter.
 */
import { cn, Tooltip, useT } from "@novi/ui";
import { AlarmClock, Clock } from "lucide-react";

import type { FieldProps } from "./contract.js";

const TONE = { overdue: "text-danger", today: "text-warning", planned: "text-success" } as const;
type State = keyof typeof TONE;

export function ActivityField({ value, context }: FieldProps<number[] | false>) {
  const t = useT();
  const state = context.activity_state as State | undefined;
  const count = Array.isArray(value) ? value.length : 0;
  if (!count || !state || !(state in TONE)) return null;
  const summary = typeof context.activity_summary === "string" ? context.activity_summary : "";
  const label = t(`activity.${state}` as const);
  const alert = !!context.activity_exception_decoration;
  const Icon = alert ? AlarmClock : Clock;
  return (
    <Tooltip content={summary ? `${label}: ${summary}` : label}>
      <span
        role="img"
        aria-label={summary ? `${label}: ${summary}` : label}
        className={cn("inline-flex", TONE[state])}
      >
        <Icon aria-hidden className="size-4" />
      </span>
    </Tooltip>
  );
}
