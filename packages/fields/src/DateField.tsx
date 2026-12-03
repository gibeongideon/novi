/**
 * date and datetime (P2.13.5): the platform's date pickers. Odoo stores datetimes in UTC
 * ("YYYY-MM-DD HH:MM:SS"); they are edited in the browser's time zone, as Odoo's client does.
 */
import { useFormat } from "@novi/engine";
import { Input, useT } from "@novi/ui";

import type { FieldProps } from "./contract.js";
import { FallbackField } from "./FallbackField.js";

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-11-14 08:30:00" (UTC) → "2026-11-14T11:30" (local, for datetime-local). */
export function utcToLocalInput(v: string): string {
  const d = new Date(`${v.replace(" ", "T")}Z`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The inverse: a local "YYYY-MM-DDTHH:MM" → Odoo's UTC "YYYY-MM-DD HH:MM:SS". */
export function localInputToUtc(v: string): string {
  return new Date(v).toISOString().slice(0, 19).replace("T", " ");
}

export function DateField(props: FieldProps<string | false>) {
  const { name, value, meta, mode, readonly, required, invalid, onChange } = props;
  if (mode === "read" || readonly) return <FallbackField {...props} />;
  const isDatetime = meta.type === "datetime";
  return (
    <Input
      id={name}
      aria-label={props.label}
      type={isDatetime ? "datetime-local" : "date"}
      value={value ? (isDatetime ? utcToLocalInput(value) : value) : ""}
      invalid={invalid}
      aria-required={required || undefined}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v ? (isDatetime ? localInputToUtc(v) : v) : false);
      }}
    />
  );
}

/**
 * `daterange` (P2.13.5): the start (this field) and the end (`options.end_date_field`, another
 * field of the record) as one control. On the end field's own node (`start_date_field`) it shows
 * nothing: the start's control already holds it, as in Odoo.
 */
export function DateRangeField(props: FieldProps<string | false>) {
  const { name, value, meta, mode, readonly, options, context, onChange, onChangeValues, label } = props;
  const fmt = useFormat();
  const t = useT();
  const endField = typeof options.end_date_field === "string" ? options.end_date_field : undefined;
  if (!endField) return options.start_date_field ? null : <DateField {...props} />;
  const end = (context[endField] as string | false | undefined) || false;
  const isDatetime = meta.type === "datetime";
  if (mode === "read" || readonly) {
    const show = (v: string | false) => (v ? (isDatetime ? fmt.datetime(v) : fmt.date(v)) : "");
    return value || end ? <>{`${show(value)} → ${show(end)}`}</> : null;
  }
  const toInput = (v: string | false) => (v ? (isDatetime ? utcToLocalInput(v) : v) : "");
  const fromInput = (v: string) => (v ? (isDatetime ? localInputToUtc(v) : v) : false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        id={name}
        aria-label={`${label ?? meta.string ?? ""} ${t("from")}`.trim()}
        type={isDatetime ? "datetime-local" : "date"}
        className="w-auto"
        value={toInput(value)}
        onChange={(e) => onChange(fromInput(e.target.value))}
      />
      <span aria-hidden className="text-text-muted">
        →
      </span>
      <Input
        aria-label={`${label ?? meta.string ?? ""} ${t("to")}`.trim()}
        type={isDatetime ? "datetime-local" : "date"}
        className="w-auto"
        value={toInput(end)}
        onChange={(e) => onChangeValues?.({ [endField]: fromInput(e.target.value) })}
      />
    </div>
  );
}
