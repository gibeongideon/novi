/**
 * The Sales & CRM dashboard (P4.6), headless: its figures are Odoo's own aggregates
 * (`formatted_read_group`, read as the graph and pivot read them), each kept with the domain of
 * its records, so a tile or a bar opens exactly what it counts. Its charts are graph views
 * (GraphChart) on Odoo's sales analysis. Nothing is computed that Odoo's reporting doesn't
 * compute; the only arithmetic is the two ratios (average order, win rate).
 */
import type { PyValue } from "@novi/odoo-expr";
import type { FieldMeta } from "@novi/odoo-meta";

import { GraphChart, type GraphMode } from "./graph.js";
import {
  type AggregateGroup,
  currencySpecs,
  measureCurrency,
  measureSpec,
  measureValue,
} from "./measures.js";
import type { Rpc } from "./model/observable.js";

export type DashboardPeriod = "month" | "quarter" | "year";

/** Odoo's datetime text (UTC) of a local moment, as Odoo's client sends a period's bounds. */
const odooDatetime = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");

/** The period containing `today`, in the user's time zone: [start, next start). */
export function periodRange(period: DashboardPeriod, today = new Date()): { from: string; to: string } {
  const y = today.getFullYear();
  const m = today.getMonth();
  const first = period === "year" ? 0 : period === "quarter" ? m - (m % 3) : m;
  const months = period === "year" ? 12 : period === "quarter" ? 3 : 1;
  return { from: odooDatetime(new Date(y, first, 1)), to: odooDatetime(new Date(y, first + months, 1)) };
}

const within = (field: string, r: { from: string; to: string }): PyValue[] => [
  [field, ">=", r.from],
  [field, "<", r.to],
];

/** Where each figure's records are opened: Odoo's own actions (xml ids), shown as a list. */
export const DASHBOARD_ACTIONS = {
  orders: "sale.action_orders",
  quotations: "sale.action_quotations_with_onboarding",
  pipeline: "crm.crm_lead_action_pipeline",
} as const;

export type KpiKey = "revenue" | "orders" | "averageOrder" | "quotations" | "pipeline" | "winRate";

export interface Kpi<K extends string = KpiKey> {
  key: K;
  /** A sum or count, or a ratio (win rate: 0–1); undefined when there is nothing to divide by. */
  value: number | undefined;
  kind: "money" | "count" | "percent";
  /** An amount's currency: the records' one currency, or the company's. */
  currency?: number | "company";
  /** Its records: which action shows them, and the domain within it. */
  open: { action: string; domain: PyValue[] };
}

export const KPI_KEYS: readonly KpiKey[] = [
  "revenue",
  "orders",
  "averageOrder",
  "quotations",
  "pipeline",
  "winRate",
];

const fieldsCache = new WeakMap<Rpc, Map<string, Promise<Record<string, FieldMeta>>>>();

/** A model's fields, once per session (what the measures and groupings need to read them). */
export function modelFields(rpc: Rpc, model: string): Promise<Record<string, FieldMeta>> {
  const byModel = fieldsCache.get(rpc) ?? new Map<string, Promise<Record<string, FieldMeta>>>();
  fieldsCache.set(rpc, byModel);
  let fields = byModel.get(model);
  if (!fields) {
    fields = rpc<Record<string, FieldMeta>>(model, "fields_get", {
      kwargs: {
        attributes: ["type", "string", "relation", "selection", "currency_field", "aggregator", "store"],
      },
    });
    fields.catch(() => byModel.delete(model));
    byModel.set(model, fields);
  }
  return fields;
}

const COMPANY = -1;
const companyOr = (c: number | undefined) => (c === COMPANY ? ("company" as const) : c);

/** One total of a measure over a domain, read as the graph reads it (an amount with its currency). */
export async function total(
  rpc: Rpc,
  model: string,
  domain: PyValue[],
  measure: string,
  extra: string[] = [],
) {
  const fields = await modelFields(rpc, model);
  const aggregates = [
    ...new Set(["__count", ...currencySpecs(fields, measure), measureSpec(fields, measure), ...extra]),
  ];
  const [g = {} as AggregateGroup] = await rpc<AggregateGroup[]>(model, "formatted_read_group", {
    kwargs: { domain, groupby: [], aggregates },
  });
  return {
    group: g,
    count: Number(g.__count ?? 0),
    value: measure === "__count" ? Number(g.__count ?? 0) : measureValue(fields, g, measure),
    currency: measure === "__count" ? undefined : companyOr(measureCurrency(fields, g, measure, COMPANY)),
  };
}

/** The dashboard's figures for a period (sales in it, the pipeline and open quotations as of now). */
export async function loadKpis(rpc: Rpc, period: DashboardPeriod, today = new Date()): Promise<Kpi[]> {
  const range = periodRange(period, today);
  const sold: PyValue[] = [["state", "=", "sale"], ...within("date", range)];
  const ordersDomain: PyValue[] = [["state", "=", "sale"], ...within("date_order", range)];
  const quotationsDomain: PyValue[] = [["state", "in", ["draft", "sent"]]];
  const open: PyValue[] = [
    ["type", "=", "opportunity"],
    ["won_status", "=", "pending"],
  ];
  const closed: PyValue[] = [
    ["type", "=", "opportunity"],
    ["won_status", "in", ["won", "lost"]],
    ["active", "in", [true, false]],
    ...within("date_closed", range),
  ];
  const [sales, quotations, pipeline, outcomes] = await Promise.all([
    total(rpc, "sale.report", sold, "price_subtotal", ["order_reference:count_distinct"]),
    total(rpc, "sale.order", quotationsDomain, "__count"),
    total(rpc, "crm.lead", open, "expected_revenue"),
    rpc<AggregateGroup[]>("crm.lead", "formatted_read_group", {
      kwargs: { domain: closed, groupby: ["won_status"], aggregates: ["__count"] },
    }),
  ]);
  const orders = Number(sales.group["order_reference:count_distinct"] ?? 0);
  const won = Number(outcomes.find((g) => g.won_status === "won")?.__count ?? 0);
  const decided = outcomes.reduce((n, g) => n + Number(g.__count ?? 0), 0);
  return [
    {
      key: "revenue",
      value: sales.value,
      kind: "money",
      currency: sales.currency,
      open: { action: DASHBOARD_ACTIONS.orders, domain: ordersDomain },
    },
    {
      key: "orders",
      value: orders,
      kind: "count",
      open: { action: DASHBOARD_ACTIONS.orders, domain: ordersDomain },
    },
    {
      key: "averageOrder",
      value: orders ? sales.value / orders : undefined,
      kind: "money",
      currency: sales.currency,
      open: { action: DASHBOARD_ACTIONS.orders, domain: ordersDomain },
    },
    {
      key: "quotations",
      value: quotations.count,
      kind: "count",
      open: { action: DASHBOARD_ACTIONS.quotations, domain: quotationsDomain },
    },
    {
      key: "pipeline",
      value: pipeline.value,
      kind: "money",
      currency: pipeline.currency,
      open: { action: DASHBOARD_ACTIONS.pipeline, domain: open },
    },
    {
      key: "winRate",
      value: decided ? won / decided : undefined,
      kind: "percent",
      open: { action: DASHBOARD_ACTIONS.pipeline, domain: closed },
    },
  ];
}

export type ChartKey = "revenueByMonth" | "topCustomers" | "topProducts";

export const CHART_KEYS: readonly ChartKey[] = ["revenueByMonth", "topCustomers", "topProducts"];

/**
 * A dashboard chart: a graph of Odoo's sales analysis (`sale.report`), revenue (untaxed) of
 * confirmed sales. By month over the last twelve months; the top five customers and products in
 * the period. Its bars open the orders (on `sale.report`'s own domain, within Sales Analysis).
 */
export async function loadChart(
  rpc: Rpc,
  key: ChartKey,
  period: DashboardPeriod,
  today = new Date(),
): Promise<GraphChart> {
  const fields = await modelFields(rpc, "sale.report");
  const range =
    key === "revenueByMonth"
      ? {
          from: odooDatetime(new Date(today.getFullYear(), today.getMonth() - 11, 1)),
          to: odooDatetime(new Date(today.getFullYear(), today.getMonth() + 1, 1)),
        }
      : periodRange(period, today);
  const groupBy = { revenueByMonth: "date:month", topCustomers: "partner_id", topProducts: "product_id" }[
    key
  ];
  const mode: GraphMode = key === "revenueByMonth" ? "line" : "bar";
  return new GraphChart(rpc, {
    model: "sale.report",
    fields,
    domain: [["state", "=", "sale"], ...within("date", range)],
    context: {},
    groupBy: [groupBy],
    measure: "price_subtotal",
    mode,
    stacked: false,
    cumulated: false,
    order: key === "revenueByMonth" ? null : "DESC",
    limit: key === "revenueByMonth" ? undefined : 5,
  }).load();
}

/** Where a chart's bars open: Odoo's Sales Analysis, as a list. */
export const CHART_ACTION = "sale.action_order_report_all";
