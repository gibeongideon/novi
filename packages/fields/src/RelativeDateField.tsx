/**
 * Odoo's `relative_date` (P6.1.1): a date shown as its distance from today ("Tomorrow", "3 days
 * ago"), red when past, amber and bold today, the full date on hover. Editing is the date widget.
 */
import { useFormat } from "@novi/engine";
import { cn } from "@novi/ui";

import type { FieldProps } from "./contract.js";
import { DateField } from "./DateField.js";

export function RelativeDateField(props: FieldProps<string | false>) {
  const fmt = useFormat();
  const { value, meta, mode, readonly } = props;
  if (mode === "edit" && !readonly) return <DateField {...props} />;
  const type = meta.type === "datetime" ? "datetime" : "date";
  const rel = fmt.relativeDate(value, type);
  if (!rel || !value) return null;
  return (
    <time
      dateTime={value}
      title={type === "datetime" ? fmt.datetime(value) : fmt.date(value)}
      className={cn(
        rel.days <= 0 && "font-semibold",
        rel.days < 0 ? "text-danger" : rel.days === 0 && "text-warning",
      )}
    >
      {rel.label}
    </time>
  );
}
