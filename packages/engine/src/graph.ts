/**
 * The graph view (P3.3), headless: one `formatted_read_group` as Odoo 20's client sends it (the
 * group-bys, `__count`, the measure with its aggregator and, for an amount, its currencies), its
 * groups turned into categories (the first group-by: the x-axis or, for a pie, every group-by) and
 * series (the next group-bys), as Odoo's GraphModel does. Every point keeps Odoo's own domain for
 * its records (`__extra_domain`), so a bar or a slice opens exactly them.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { EvalContext, PyValue } from "@novi/odoo-expr";
import type { FieldMeta, GraphSchema, SearchSchema } from "@novi/odoo-meta";

import type { WindowAction } from "./actions.js";
import { contextGroupBy, loadSearchedView, type ToolbarItem, withGranularity } from "./listView.js";
import {
  type AggregateGroup,
  currencySpecs,
  groupLabel,
  measureCurrency,
  measureOptions,
  measureSpec,
  measureValue,
} from "./measures.js";
import { Observable, type Rpc } from "./model/observable.js";
import type { Favorite, SearchState } from "./search.js";
import type { SearchPanelData } from "./searchPanel.js";

export type GraphMode = "bar" | "line" | "pie";
export type GraphOrder = "ASC" | "DESC" | null;

export interface GraphConfig {
  model: string;
  fields: Record<string, FieldMeta>;
  domain: PyValue[];
  context: OdooContext;
  groupBy: string[];
  measure: string;
  mode: GraphMode;
  stacked: boolean;
  cumulated: boolean;
  order: GraphOrder;
  /** Only the first groups by the measure, largest first (a dashboard's "top five"). */
  limit?: number;
}

/** A bar, a point or a slice: its figure, its records (domain within the search), its currency. */
export interface GraphPoint {
  value: number;
  count: number;
  domain: PyValue[];
  /** An amount's currency: its records' one currency, or `"company"` when Odoo converted it. */
  currency?: number | "company";
}

/** A category (x-axis value or slice) or a series: its group labels, outermost first ("" = none). */
export interface GraphKey {
  key: string;
  parts: string[];
}

export interface GraphSeries extends GraphKey {
  /** One per category; undefined where the series has no records. */
  points: (GraphPoint | undefined)[];
}

/** One group of Odoo's answer, before it is placed. */
interface Raw extends GraphPoint {
  parts: string[];
  values: unknown[];
  /** The sum converted to the company currency, when Odoo gives it. */
  converted?: number;
}

/** Stands for the company currency while it is unknown to the engine (the view knows it). */
const COMPANY = -1;

/** Types Odoo groups a chart by (its client's GROUPABLE_TYPES). */
const GROUPABLE = ["boolean", "char", "date", "datetime", "integer", "many2one", "many2many", "selection"];
const INTERVALS = ["year", "quarter", "month", "week", "day"];

/**
 * The group-bys a chart uses, as Odoo's client keeps them: groupable fields only, each field once,
 * a date at its finest interval (`date:week` over `date:month`), a date without one by month.
 */
export function chartGroupBy(groupBy: string[], fields: Record<string, FieldMeta>): string[] {
  const out: string[] = [];
  for (const gb of groupBy) {
    const [name, interval] = gb.split(":") as [string, string?];
    const f = fields[name] as (FieldMeta & { groupable?: boolean }) | undefined;
    if (!f || name === "id" || f.groupable === false || !GROUPABLE.includes(f.type)) continue;
    const at = out.findIndex((g) => g.split(":")[0] === name);
    const fine = withGranularity(gb, fields);
    if (at < 0) out.push(fine);
    else if (interval && INTERVALS.indexOf(interval) > INTERVALS.indexOf(out[at]!.split(":")[1] ?? ""))
      out[at] = fine;
  }
  return out;
}

export class GraphChart extends Observable {
  groupBy: string[];
  measure: string;
  mode: GraphMode;
  stacked: boolean;
  cumulated: boolean;
  order: GraphOrder;
  categories: GraphKey[] = [];
  series: GraphSeries[] = [];
  loading = false;
  private raws: Raw[] = [];

  constructor(
    readonly rpc: Rpc,
    readonly config: GraphConfig,
  ) {
    super();
    ({
      groupBy: this.groupBy,
      measure: this.measure,
      mode: this.mode,
      stacked: this.stacked,
      cumulated: this.cumulated,
      order: this.order,
    } = config);
    this.groupBy = [...config.groupBy];
  }

  /** What is asked for, in Odoo's client order: the count, an amount's currencies, the measure. */
  aggregates(): string[] {
    const { fields } = this.config;
    if (this.measure === "__count") return ["__count"];
    return ["__count", ...currencySpecs(fields, this.measure), measureSpec(fields, this.measure)];
  }

  /** What can be measured (the record count is `__count`). */
  measureOptions(): { name: string; string: string }[] {
    return measureOptions(this.config.fields);
  }

  async load(): Promise<this> {
    this.loading = true;
    this.notify();
    const { fields } = this.config;
    const groups = await this.rpc<AggregateGroup[]>(this.config.model, "formatted_read_group", {
      kwargs: {
        domain: this.config.domain,
        groupby: this.groupBy,
        aggregates: this.aggregates(),
        ...(this.config.limit
          ? { limit: this.config.limit, order: `${measureSpec(fields, this.measure)} desc` }
          : {}),
        // empty months and weeks are drawn too (Odoo refuses it with a limit)
        context: { ...(this.config.limit ? {} : { fill_temporal: true }), ...this.config.context },
      },
    });
    // many2one values with the same name stay apart: "Azure (2)"
    const numbering = new Map<string, Map<unknown, number>>();
    const m = this.measure;
    this.raws = groups.map((g) => {
      const values = this.groupBy.map((gb) => g[gb]);
      const parts = this.groupBy.map((gb, i) => {
        const v = values[i];
        const f = fields[gb.split(":")[0]!];
        if (f?.type === "integer" && v === false) return "0";
        if (f?.type === "boolean") return String(v);
        const label = groupLabel(fields, gb, v);
        if (!Array.isArray(v) || !["many2one", "many2many"].includes(f?.type ?? "")) return label;
        const byId = numbering.get(`${gb}/${label}`) ?? new Map<unknown, number>();
        numbering.set(`${gb}/${label}`, byId);
        if (!byId.has(v[0])) byId.set(v[0], byId.size + 1);
        const n = byId.get(v[0])!;
        return n === 1 ? label : `${label} (${n})`;
      });
      const count = Number(g.__count ?? 0);
      const currency = m === "__count" ? undefined : measureCurrency(fields, g, m, COMPANY);
      return {
        parts,
        values,
        count,
        value: m === "__count" ? count : measureValue(fields, g, m),
        domain: (g.__extra_domain as PyValue[] | undefined) ?? [],
        currency: currency === COMPANY ? "company" : currency,
        converted: g[`${m}:sum_currency`] as number | undefined,
      };
    });
    // amounts in several currencies across the chart: every converted figure, in the company's
    const currencies = new Set(this.raws.filter((r) => r.count).map((r) => r.currency));
    if (currencies.size > 1)
      for (const r of this.raws)
        if (r.converted !== undefined) {
          r.value = r.converted;
          r.currency = "company";
        }
    this.prepare();
    this.loading = false;
    this.notify();
    return this;
  }

  /** Categories and series from the groups, for the chart type, as Odoo's GraphModel places them. */
  private prepare(): void {
    const first = this.config.fields[this.groupBy[0]?.split(":")[0] ?? ""];
    let raws = this.raws.filter((r) =>
      this.mode === "line"
        ? // a line has no "none" point (a record count of 0 for an integer or boolean is a value)
          !(r.values[0] === false && first?.type !== "integer" && first?.type !== "boolean")
        : this.mode === "pie"
          ? r.value > 0 && r.count !== 0
          : r.count !== 0,
    );
    if (this.order && this.mode !== "pie" && this.groupBy.length) {
      const byX = new Map<string, Raw[]>();
      for (const r of raws)
        byX.set(JSON.stringify(r.parts[0]), [...(byX.get(JSON.stringify(r.parts[0])) ?? []), r]);
      const total = (rs: Raw[]) => rs.reduce((s, r) => s + r.value, 0);
      const sign = this.order === "ASC" ? 1 : -1;
      raws = [...byX.values()].sort((a, b) => sign * (total(a) - total(b))).flat();
    }
    const xDepth = this.mode === "pie" ? undefined : 1;
    const categories: GraphKey[] = [];
    const catIndex = new Map<string, number>();
    const series = new Map<string, GraphSeries>();
    for (const r of raws) {
      const xParts = r.parts.slice(0, xDepth);
      const xKey = JSON.stringify(xParts);
      if (!catIndex.has(xKey)) {
        catIndex.set(xKey, categories.length);
        categories.push({ key: xKey, parts: xParts });
      }
      const sParts = this.mode === "pie" ? [] : r.parts.slice(1);
      const sKey = JSON.stringify(sParts);
      if (!series.has(sKey)) series.set(sKey, { key: sKey, parts: sParts, points: [] });
      series.get(sKey)!.points[catIndex.get(xKey)!] = r;
    }
    this.categories = categories;
    this.series = [...series.values()].map((s) => ({
      ...s,
      points: categories.map((_, i) => s.points[i]),
    }));
  }

  /** A series' figures as drawn: a running total for a cumulative line, 0 where it has none. */
  values(s: GraphSeries): number[] {
    let sum = 0;
    return s.points.map((p) => {
      const v = p?.value ?? 0;
      if (this.mode !== "line" || !this.cumulated) return v;
      sum += v;
      return sum;
    });
  }

  /** Bar, line or pie: no request, the same groups placed again. */
  setMode(mode: GraphMode): void {
    this.mode = mode;
    this.prepare();
    this.notify();
  }

  setOrder(order: GraphOrder): void {
    this.order = order;
    this.prepare();
    this.notify();
  }

  toggleStacked(): void {
    this.stacked = !this.stacked;
    this.notify();
  }

  toggleCumulated(): void {
    this.cumulated = !this.cumulated;
    this.notify();
  }

  async setMeasure(measure: string): Promise<this> {
    this.measure = measure;
    return this.load();
  }
}

export interface GraphViewData {
  action: WindowAction;
  schema: GraphSchema;
  search?: SearchSchema;
  state: SearchState;
  favorites: Favorite[];
  panel?: SearchPanelData;
  evalContext: EvalContext;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  graph: GraphChart;
}

/** Loads an action's graph view (P3.3) with the user's search; null when the action has none. */
export async function loadGraphView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  requested?: SearchState,
): Promise<GraphViewData | null> {
  const loaded = await loadSearchedView<GraphSchema>(rpc, action, base, "graph", requested);
  if (!loaded) return null;
  const { schema, modelFields, query } = loaded;
  const ctx = action.context;
  const fromCtx = ctx.graph_groupbys;
  const initial = Array.isArray(fromCtx) ? (fromCtx as string[]) : schema.groupBy;
  const mode = ctx.graph_mode;
  const measure = typeof ctx.graph_measure === "string" ? ctx.graph_measure : schema.measure;
  // the search's grouping: the user's, or on first open the action's `group_by` and search defaults
  const searched = requested ? query.groupBy : [...contextGroupBy(ctx), ...query.groupBy];
  const graph = new GraphChart(rpc, {
    model: action.model,
    fields: modelFields,
    domain: loaded.domain,
    context: loaded.context,
    // as Odoo's client: the search's grouping, else the action's (`graph_groupbys`), else the view's
    groupBy: chartGroupBy(searched.length ? searched : initial, modelFields),
    measure: measure === "__count__" ? "__count" : measure,
    mode: mode === "bar" || mode === "line" || mode === "pie" ? mode : schema.mode,
    stacked: typeof ctx.graph_stacked === "boolean" ? ctx.graph_stacked : schema.stacked,
    cumulated: typeof ctx.graph_cumulated === "boolean" ? ctx.graph_cumulated : schema.cumulated,
    order:
      ctx.graph_order === "ASC" || ctx.graph_order === "DESC" || ctx.graph_order === null
        ? (ctx.graph_order as GraphOrder)
        : (schema.order ?? null),
  });
  await graph.load();
  return {
    action,
    schema,
    search: loaded.search,
    state: loaded.state,
    favorites: loaded.favorites,
    panel: loaded.panel,
    evalContext: loaded.evalContext,
    toolbar: loaded.toolbar,
    graph,
  };
}
