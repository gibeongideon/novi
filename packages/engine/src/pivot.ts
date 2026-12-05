/**
 * The pivot table (P3.2), headless: rows and columns grouped by fields, measures summed per cell,
 * read the way Odoo's own client reads them — ONE `formatted_read_grouping_sets` call with every
 * combination of a row prefix and a column prefix (totals included), the measures with their
 * field's aggregator, and `__count`. Every header and cell keeps Odoo's own domain for the group
 * (`__extra_domain`), so a cell opens exactly its records.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { EvalContext } from "@novi/odoo-expr";
import type { PyValue } from "@novi/odoo-expr";
import type { FieldMeta, PivotSchema, SearchSchema } from "@novi/odoo-meta";

import type { WindowAction } from "./actions.js";
import { loadSearchedView, type ToolbarItem, withGranularity } from "./listView.js";
import { Observable, type Rpc } from "./model/observable.js";
import type { Favorite, SearchState } from "./search.js";
import type { SearchPanelData } from "./searchPanel.js";

export interface PivotConfig {
  model: string;
  fields: Record<string, FieldMeta>;
  domain: PyValue[];
  context: OdooContext;
  rows: string[];
  cols: string[];
  measures: string[];
}

/** A row or column header: the group's values (outermost first), its label, its records' domain. */
export interface PivotHeader {
  /** `JSON.stringify(values)`: identifies the header (and its cells). */
  key: string;
  values: PyValue[];
  label: string;
  /** The labels from the outermost group to this one. */
  path: string[];
  depth: number;
  /** Odoo's domain of the group, relative to the pivot's domain (drill-down). */
  domain: PyValue[];
  children: PivotHeader[];
}

type Group = Record<string, unknown> & { __extra_domain?: PyValue[]; __count?: number };

/** A group's raw value: many2one / dates come as `[key, label]`. */
const raw = (v: unknown): PyValue => (Array.isArray(v) ? (v[0] as PyValue) : ((v as PyValue) ?? false));

export class PivotTable extends Observable {
  rows: string[];
  cols: string[];
  measures: string[];
  rowRoot!: PivotHeader;
  colRoot!: PivotHeader;
  /** Collapsed headers (by key), per axis: their children are hidden, their totals shown. */
  readonly collapsed = { row: new Set<string>(), col: new Set<string>() };
  private cells = new Map<string, Group>();
  private cellDomains = new Map<string, PyValue[]>();
  loading = false;

  constructor(
    readonly rpc: Rpc,
    readonly config: PivotConfig,
  ) {
    super();
    this.rows = [...config.rows];
    this.cols = [...config.cols];
    this.measures = [...config.measures];
  }

  private meta(m: string) {
    return this.config.fields[m] as
      (FieldMeta & { aggregator?: string; currency_field?: string }) | undefined;
  }

  /** How a measure is read: `field:aggregator` (the field's own; a many2one counts its values). */
  measureSpec(m: string): string {
    if (m === "__count") return m;
    const f = this.meta(m);
    return `${m}:${f?.type === "many2one" ? "count_distinct" : (f?.aggregator ?? "sum")}`;
  }

  /**
   * What is asked for, as Odoo 20's client asks: each measure, with an amount's currencies (and,
   * for a plain sum, its total converted to the company currency), and the record count.
   */
  aggregates(): string[] {
    const out: string[] = [];
    for (const m of [...this.measures, "__count"]) {
      out.push(this.measureSpec(m));
      const f = this.meta(m);
      if (f?.currency_field) {
        out.push(`${f.currency_field}:array_agg_distinct`);
        if (f.aggregator === "sum") out.push(`${m}:sum_currency`);
      }
    }
    return [...new Set(out)];
  }

  /** The currencies of a cell's records, for an amount. */
  private currencies(g: Group | undefined, m: string): unknown[] {
    const field = this.meta(m)?.currency_field;
    const ids = field ? g?.[`${field}:array_agg_distinct`] : undefined;
    return Array.isArray(ids) ? ids : [];
  }

  /** What can be measured: stored numbers Odoo aggregates, by label (the record count is `__count`). */
  measureOptions(): { name: string; string: string }[] {
    return Object.entries(this.config.fields)
      .filter(
        ([name, f]) =>
          name !== "id" &&
          ["integer", "float", "monetary"].includes(f.type) &&
          f.store !== false &&
          !!(f as { aggregator?: string }).aggregator,
      )
      .map(([name, f]) => ({ name, string: String(f.string ?? name) }))
      .sort((a, b) => a.string.localeCompare(b.string));
  }

  label(groupBy: string, v: unknown): string {
    if (Array.isArray(v)) return String(v[1] ?? v[0]);
    if (v === false || v === null || v === undefined) return "";
    const meta = this.config.fields[groupBy.split(":")[0]!];
    if (meta?.type === "selection") return String(meta.selection?.find(([k]) => k === v)?.[1] ?? v);
    return String(v);
  }

  async load(): Promise<this> {
    this.loading = true;
    this.notify();
    // every (row prefix × column prefix), as Odoo's client asks: totals are the empty prefixes
    const sets: string[][] = [];
    const index = new Map<string, number>();
    const at = (ri: number, ci: number) => {
      const set = [...this.rows.slice(0, ri), ...this.cols.slice(0, ci)];
      const key = JSON.stringify([...set].sort());
      if (!index.has(key)) {
        index.set(key, sets.length);
        sets.push(set);
      }
      return index.get(key)!;
    };
    const plan: { ri: number; ci: number; set: number }[] = [];
    for (let ri = 0; ri <= this.rows.length; ri++)
      for (let ci = 0; ci <= this.cols.length; ci++) plan.push({ ri, ci, set: at(ri, ci) });
    const result = await this.rpc<Group[][]>(this.config.model, "formatted_read_grouping_sets", {
      kwargs: {
        domain: this.config.domain,
        grouping_sets: sets,
        aggregates: this.aggregates(),
        context: this.config.context,
      },
    });

    this.cells = new Map();
    this.cellDomains = new Map();
    const rowRoot = this.header([], [], []);
    const colRoot = this.header([], [], []);
    const rowIndex = new Map<string, PivotHeader>([[rowRoot.key, rowRoot]]);
    const colIndex = new Map<string, PivotHeader>([[colRoot.key, colRoot]]);
    for (const { ri, ci, set } of plan) {
      for (const g of result[set] ?? []) {
        const rv = this.rows.slice(0, ri).map((gb) => raw(g[gb]));
        const cv = this.cols.slice(0, ci).map((gb) => raw(g[gb]));
        const key = JSON.stringify([rv, cv]);
        this.cells.set(key, g);
        this.cellDomains.set(key, g.__extra_domain ?? []);
        if (ci === 0 && ri > 0)
          this.place(rowIndex, rv, this.label(this.rows[ri - 1]!, g[this.rows[ri - 1]!]), g);
        if (ri === 0 && ci > 0)
          this.place(colIndex, cv, this.label(this.cols[ci - 1]!, g[this.cols[ci - 1]!]), g);
      }
    }
    this.rowRoot = rowRoot;
    this.colRoot = colRoot;
    this.loading = false;
    this.notify();
    return this;
  }

  private header(values: PyValue[], path: string[], domain: PyValue[]): PivotHeader {
    const label = path.at(-1) ?? "";
    return { key: JSON.stringify(values), values, label, path, depth: values.length, domain, children: [] };
  }

  private place(index: Map<string, PivotHeader>, values: PyValue[], label: string, g: Group) {
    const parent = index.get(JSON.stringify(values.slice(0, -1)));
    if (!parent) return;
    const h = this.header(values, [...parent.path, label], g.__extra_domain ?? []);
    parent.children.push(h);
    index.set(h.key, h);
  }

  /**
   * A cell's figure: `measure` for the row and column headers (the totals are the roots). A sum of
   * amounts in several currencies is the converted total (Odoo 20).
   */
  value(row: PivotHeader, col: PivotHeader, measure: string): number | undefined {
    const g = this.cells.get(JSON.stringify([row.values, col.values]));
    if (!g) return undefined;
    const mixed = this.meta(measure)?.aggregator === "sum" && this.currencies(g, measure).length > 1;
    return Number(g[mixed ? `${measure}:sum_currency` : this.measureSpec(measure)] ?? 0);
  }

  /**
   * The currency of an amount in a cell: the company's (`companyCurrency`) when Odoo converted it
   * (a `_currency` aggregate, or a sum over several currencies), else its records' one currency.
   */
  currency(
    row: PivotHeader,
    col: PivotHeader,
    measure: string,
    companyCurrency?: number,
  ): number | undefined {
    const agg = this.meta(measure)?.aggregator ?? "";
    const ids = this.currencies(this.cells.get(JSON.stringify([row.values, col.values])), measure);
    if (agg.endsWith("_currency") || (ids.length > 1 && agg === "sum")) return companyCurrency;
    return ids.length === 1 && typeof ids[0] === "number" ? ids[0] : undefined;
  }

  /** What a cell is, in words: its row and column labels (a drill-down's facet). */
  cellLabel(row: PivotHeader, col: PivotHeader): string {
    return [...row.path, ...col.path].join(" · ");
  }

  /** The records behind a cell, within the pivot's search: Odoo's own domain of the cell. */
  cellDomain(row: PivotHeader, col: PivotHeader): PyValue[] {
    return this.cellDomains.get(JSON.stringify([row.values, col.values])) ?? [];
  }

  /** The headers shown, in order, depth-first; a collapsed header hides its children. */
  visible(axis: "row" | "col"): PivotHeader[] {
    const out: PivotHeader[] = [];
    const walk = (h: PivotHeader) => {
      out.push(h);
      if (!this.collapsed[axis].has(h.key)) h.children.forEach(walk);
    };
    walk(axis === "row" ? this.rowRoot : this.colRoot);
    return out;
  }

  /** The columns of figures: the visible leaves (a collapsed or childless header is a leaf). */
  leaves(axis: "row" | "col"): PivotHeader[] {
    return this.visible(axis).filter((h) => !h.children.length || this.collapsed[axis].has(h.key));
  }

  /** Hides or shows a header's children (no request). */
  toggle(axis: "row" | "col", header: PivotHeader): void {
    const set = this.collapsed[axis];
    if (set.has(header.key)) set.delete(header.key);
    else set.add(header.key);
    this.notify();
  }

  /** Opens a header of the deepest level by one more field (a new level for the whole axis). */
  async expand(axis: "row" | "col", header: PivotHeader, groupBy: string): Promise<this> {
    const groupBys = axis === "row" ? this.rows : this.cols;
    this.collapsed[axis].delete(header.key);
    if (header.depth >= groupBys.length) groupBys.push(withGranularity(groupBy, this.config.fields));
    return this.load();
  }

  /** Rows become columns and columns rows. */
  async swap(): Promise<this> {
    [this.rows, this.cols] = [this.cols, this.rows];
    this.collapsed.row.clear();
    this.collapsed.col.clear();
    return this.load();
  }

  async toggleMeasure(measure: string): Promise<this> {
    const on = this.measures.includes(measure);
    if (on && this.measures.length === 1) return this; // at least one figure
    this.measures = on ? this.measures.filter((m) => m !== measure) : [...this.measures, measure];
    return this.load();
  }
}

export interface PivotViewData {
  action: WindowAction;
  schema: PivotSchema;
  search?: SearchSchema;
  state: SearchState;
  favorites: Favorite[];
  panel?: SearchPanelData;
  evalContext: EvalContext;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  pivot: PivotTable;
}

/** `pivot_row_groupby` & co. in a context: a list of group-bys or nothing. */
const fromContext = (context: OdooContext, key: string): string[] | undefined => {
  const v = context[key];
  return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : undefined;
};

/** Loads an action's pivot view (P3.2) with the user's search; null when the action has none. */
export async function loadPivotView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  requested?: SearchState,
): Promise<PivotViewData | null> {
  const loaded = await loadSearchedView<PivotSchema>(rpc, action, base, "pivot", requested);
  if (!loaded) return null;
  const { schema, modelFields, query } = loaded;
  const ctx = action.context;
  const grain = (gs: string[]) => gs.map((g) => withGranularity(g, modelFields));
  const pivot = new PivotTable(rpc, {
    model: action.model,
    fields: modelFields,
    domain: loaded.domain,
    context: loaded.context,
    // as Odoo's client: first the action's rows, else the search's grouping, else the view's; once the
    // user searches (`requested`), their grouping wins
    rows: grain(
      requested && query.groupBy.length
        ? query.groupBy
        : (fromContext(ctx, "pivot_row_groupby") ?? (query.groupBy.length ? query.groupBy : schema.rows)),
    ),
    cols: grain(fromContext(ctx, "pivot_column_groupby") ?? schema.cols),
    // `__count__` is the count's older name in actions
    measures:
      fromContext(ctx, "pivot_measures")?.map((m) => (m === "__count__" ? "__count" : m)) ?? schema.measures,
  });
  await pivot.load();
  return {
    action,
    schema,
    search: loaded.search,
    state: loaded.state,
    favorites: loaded.favorites,
    panel: loaded.panel,
    evalContext: loaded.evalContext,
    toolbar: loaded.toolbar,
    pivot,
  };
}
