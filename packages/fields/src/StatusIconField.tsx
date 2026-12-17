/**
 * Icon-only status columns Odoo draws without a title (P6.1.1): NOVI's own icons, coloured by
 * meaning, with the reason on hover and for screen readers.
 *  - `activity_exception`: the record's activity needs attention (`warning` / `danger`).
 *  - `stock_rescheduling_popover`: a transfer is late because the documents it waits for are
 *    (Odoo's JSON lists them in `late_elements`).
 *  - `nb_attachment`: the record's files (an expense's receipts), as a paperclip and the count;
 *    nothing without any.
 */
import { cn, Tooltip, useT } from "@novi/ui";
import { Paperclip, TriangleAlert } from "lucide-react";

import type { FieldProps } from "./contract.js";

function StatusIcon({ label, tone }: { label: string; tone: "warning" | "danger" }) {
  return (
    <Tooltip content={label}>
      <span
        role="img"
        aria-label={label}
        className={cn("inline-flex", tone === "danger" ? "text-danger" : "text-warning")}
      >
        <TriangleAlert aria-hidden className="size-4" />
      </span>
    </Tooltip>
  );
}

export function ActivityExceptionField({ value }: FieldProps<string | false>) {
  const t = useT();
  if (value !== "warning" && value !== "danger") return null;
  return <StatusIcon label={t("fields.activityException")} tone={value} />;
}

export function ReschedulingField({ value }: FieldProps<string | false>) {
  const t = useT();
  let late: { name?: string }[] = [];
  try {
    late = (value ? (JSON.parse(value) as { late_elements?: { name?: string }[] }).late_elements : []) ?? [];
  } catch {
    return null; // not Odoo's JSON: nothing to warn about
  }
  if (!late.length) return null;
  const names = late
    .map((e) => e.name)
    .filter(Boolean)
    .join(", ");
  return <StatusIcon label={t("fields.lateBecause", { names })} tone="danger" />;
}

export function AttachmentCountField({ value }: FieldProps<number | false>) {
  const t = useT();
  if (!value) return null;
  return (
    <span
      role="img"
      aria-label={t("fields.attachments", { count: value })}
      className="inline-flex items-center gap-1 text-text-muted tabular-nums"
    >
      <Paperclip aria-hidden className="size-4" />
      {value}
    </span>
  );
}
