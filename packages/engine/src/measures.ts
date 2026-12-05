/**
 * Measures of the analysis views (pivot P3.2, graph P3.3), read as Odoo 20's client reads them:
 * a field with its own aggregator (a many2one counts its distinct values), and for an amount the
 * currencies of the records plus, for a plain sum, the total converted to the company currency —
 * used only when a group mixes currencies. One source for both views.
 */
import type { FieldMeta } from "@novi/odoo-meta";

type Fields = Record<string, FieldMeta>;
type MeasureMeta = FieldMeta & { aggregator?: string; currency_field?: string };
/** A group as `formatted_read_group(ing_sets)` answers it. */
export type AggregateGroup = Record<string, unknown>;

const meta = (fields: Fields, m: string) => fields[m] as MeasureMeta | undefined;

/** How a measure is read: `field:aggregator`, or `__count`. */
export function measureSpec(fields: Fields, m: string): string {
  if (m === "__count") return m;
  const f = meta(fields, m);
  return `${m}:${f?.type === "many2one" ? "count_distinct" : (f?.aggregator ?? "sum")}`;
}

/** For an amount: its records' currencies and, for a plain sum, its converted total. */
export function currencySpecs(fields: Fields, m: string): string[] {
  const f = meta(fields, m);
  if (!f?.currency_field) return [];
  return [`${f.currency_field}:array_agg_distinct`, ...(f.aggregator === "sum" ? [`${m}:sum_currency`] : [])];
}

/** The currencies of a group's records, for an amount. */
function currencies(fields: Fields, g: AggregateGroup | undefined, m: string): unknown[] {
  const field = meta(fields, m)?.currency_field;
  const ids = field ? g?.[`${field}:array_agg_distinct`] : undefined;
  return Array.isArray(ids) ? ids : [];
}

/** A group's figure for a measure: a sum over several currencies is the converted total. */
export function measureValue(fields: Fields, g: AggregateGroup, m: string): number {
  const mixed = meta(fields, m)?.aggregator === "sum" && currencies(fields, g, m).length > 1;
  return Number(g[mixed ? `${m}:sum_currency` : measureSpec(fields, m)] ?? 0);
}

/**
 * The currency of a group's amount: the company's when Odoo converted it (a `_currency`
 * aggregator, or a sum over several currencies), else the records' one currency.
 */
export function measureCurrency(
  fields: Fields,
  g: AggregateGroup | undefined,
  m: string,
  companyCurrency?: number,
): number | undefined {
  const agg = meta(fields, m)?.aggregator ?? "";
  const ids = currencies(fields, g, m);
  if (agg.endsWith("_currency") || (ids.length > 1 && agg === "sum")) return companyCurrency;
  return ids.length === 1 && typeof ids[0] === "number" ? ids[0] : undefined;
}

/** What can be measured: stored numbers Odoo aggregates, by label (the record count is `__count`). */
export function measureOptions(fields: Fields): { name: string; string: string }[] {
  return Object.entries(fields)
    .filter(
      ([name, f]) =>
        name !== "id" &&
        ["integer", "float", "monetary"].includes(f.type) &&
        f.store !== false &&
        !!(f as MeasureMeta).aggregator,
    )
    .map(([name, f]) => ({ name, string: String(f.string ?? name) }))
    .sort((a, b) => a.string.localeCompare(b.string));
}

/** A group's value as shown: a record's name, a selection's label, a date range's; "" for none. */
export function groupLabel(fields: Fields, groupBy: string, v: unknown): string {
  if (Array.isArray(v)) return String(v[1] ?? v[0]);
  if (v === false || v === null || v === undefined) return "";
  const f = fields[groupBy.split(":")[0]!];
  if (f?.type === "selection") return String(f.selection?.find(([k]) => k === v)?.[1] ?? v);
  return String(v);
}
