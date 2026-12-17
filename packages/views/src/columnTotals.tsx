/**
 * Column totals of a list (`sum` / `avg` on a column, as Odoo's arch says): one rule for the list
 * view's page and a form's lines (a journal entry's debit and credit, P5.5.1).
 */
import type { OdooRecord } from "@novi/engine";
import { fieldRegistry } from "@novi/fields";
import type { FieldMeta, FieldNode } from "@novi/odoo-meta";

import { type Column, leadField } from "./ListView.js";

/** Each column's total over the records (undefined for columns without one); none at all → undefined. */
export function columnTotals(
  columns: readonly Column[],
  records: readonly OdooRecord[],
): (number | undefined)[] | undefined {
  if (!columns.some((c) => leadField(c)?.sum || leadField(c)?.avg)) return undefined;
  return columns.map((col) => {
    const c = leadField(col);
    if (!c || !(c.sum || c.avg)) return undefined;
    const values = records.map((r) => Number(r.values[c.name] ?? 0));
    const sum = values.reduce((a, b) => a + b, 0);
    return c.sum ? sum : values.length ? sum / values.length : 0;
  });
}

/** A total, shown as the column shows its values (its widget: `float_time` hours as hours). */
export function TotalCell({
  node,
  meta,
  value,
}: {
  node: FieldNode;
  meta: FieldMeta;
  value: number | undefined;
}) {
  if (value === undefined) return null;
  const Cell = fieldRegistry.resolve(meta.type, node.widget).component;
  return (
    <Cell
      name={node.name}
      value={value}
      meta={meta}
      options={node.options ?? {}}
      mode="read"
      readonly
      required={false}
      context={{}}
      onChange={() => undefined}
    />
  );
}
