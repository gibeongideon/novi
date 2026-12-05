/** P3.3: the graph's request and how Odoo's groups become categories and series (as Odoo's GraphModel). */
import type { FieldMeta } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { chartGroupBy, GraphChart, type GraphConfig, type Rpc } from "../src/index.js";

const fields = {
  date: { type: "date", string: "Date" },
  stage_id: { type: "many2one", string: "Stage", relation: "crm.stage" },
  state: {
    type: "selection",
    string: "Status",
    selection: [
      ["draft", "Draft"],
      ["done", "Done"],
    ],
  },
  amount: { type: "monetary", string: "Amount", aggregator: "sum", currency_field: "currency_id" },
  qty: { type: "float", string: "Quantity", aggregator: "sum" },
  note: { type: "text", string: "Note" },
} as unknown as Record<string, FieldMeta>;

function chart(groups: Record<string, unknown>[], over: Partial<GraphConfig> = {}) {
  const calls: { method: string; kwargs: Record<string, unknown> }[] = [];
  const rpc = (async (_model: string, method: string, call: { kwargs: Record<string, unknown> }) => {
    calls.push({ method, kwargs: call.kwargs });
    return groups;
  }) as unknown as Rpc;
  const g = new GraphChart(rpc, {
    model: "x",
    fields,
    domain: [["active", "=", true]],
    context: { lang: "en_US" },
    groupBy: ["stage_id", "state"],
    measure: "qty",
    mode: "bar",
    stacked: true,
    cumulated: false,
    order: null,
    ...over,
  });
  return { g, calls };
}

const row = (stage: unknown, state: unknown, qty: number, count = 1) => ({
  stage_id: stage,
  state,
  "qty:sum": qty,
  __count: count,
  __extra_domain: [["stage_id", "=", Array.isArray(stage) ? stage[0] : stage]],
});

describe("GraphChart", () => {
  it("asks once, as Odoo's client: the group-bys, the count, the measure, empty periods filled", async () => {
    const { g, calls } = chart([]);
    await g.load();
    expect(calls).toEqual([
      {
        method: "formatted_read_group",
        kwargs: {
          domain: [["active", "=", true]],
          groupby: ["stage_id", "state"],
          aggregates: ["__count", "qty:sum"],
          context: { fill_temporal: true, lang: "en_US" },
        },
      },
    ]);
    // an amount: its currencies and converted total before the measure itself
    g.measure = "amount";
    expect(g.aggregates()).toEqual([
      "__count",
      "currency_id:array_agg_distinct",
      "amount:sum_currency",
      "amount:sum",
    ]);
  });

  it("first group-by on the x-axis, the next as series; a missing point is undefined", async () => {
    const { g } = chart([
      row([1, "New"], "draft", 3),
      row([1, "New"], "done", 4),
      row([2, "Won"], "done", 5),
      row([3, "New"], "done", 1), // same name, another stage: kept apart
    ]);
    await g.load();
    expect(g.categories.map((c) => c.parts)).toEqual([["New"], ["Won"], ["New (2)"]]);
    expect(g.series.map((s) => s.parts)).toEqual([["Draft"], ["Done"]]);
    expect(g.values(g.series[0]!)).toEqual([3, 0, 0]);
    expect(g.series[0]!.points[1]).toBeUndefined();
    expect(g.series[1]!.points[1]?.domain).toEqual([["stage_id", "=", 2]]);
  });

  it("sorts bars by their total, and a pie takes every group-by as its slices", async () => {
    const { g } = chart(
      [row([1, "New"], "draft", 3), row([1, "New"], "done", 4), row([2, "Won"], "done", 9)],
      {
        order: "DESC",
      },
    );
    await g.load();
    expect(g.categories.map((c) => c.parts[0])).toEqual(["Won", "New"]);
    g.setMode("pie");
    expect(g.categories.map((c) => c.parts)).toEqual([
      ["New", "Draft"],
      ["New", "Done"],
      ["Won", "Done"],
    ]);
    expect(g.series).toHaveLength(1);
  });

  it("a line drops the none point and can run as a total; a pie drops empty slices", async () => {
    const { g } = chart(
      [
        row([1, "New"], false, 2),
        row(false, false, 7),
        row([2, "Won"], false, 3),
        row([3, "Lost"], false, 0, 0),
      ],
      {
        groupBy: ["stage_id"],
        mode: "line",
        cumulated: true,
      },
    );
    await g.load();
    expect(g.categories.map((c) => c.parts[0])).toEqual(["New", "Won", "Lost"]);
    expect(g.values(g.series[0]!)).toEqual([2, 5, 5]);
    g.setMode("pie");
    expect(g.categories.map((c) => c.parts[0])).toEqual(["New", "", "Won"]);
  });

  it("amounts in several currencies across the chart are all shown converted, in the company's", async () => {
    const amount = (stage: unknown, cur: number[], sum: number, converted: number) => ({
      stage_id: stage,
      __count: 1,
      "currency_id:array_agg_distinct": cur,
      "amount:sum": sum,
      "amount:sum_currency": converted,
    });
    const { g } = chart([amount([1, "A"], [1], 10, 10), amount([2, "B"], [2], 100, 50)], {
      groupBy: ["stage_id"],
      measure: "amount",
    });
    await g.load();
    expect(g.values(g.series[0]!)).toEqual([10, 50]);
    expect(g.series[0]!.points.map((p) => p?.currency)).toEqual(["company", "company"]);
    // one currency: its own figures and currency
    const one = chart([amount([1, "A"], [2], 100, 50)], { groupBy: ["stage_id"], measure: "amount" }).g;
    await one.load();
    expect(one.values(one.series[0]!)).toEqual([100]);
    expect(one.series[0]!.points[0]?.currency).toBe(2);
  });
});

describe("chartGroupBy", () => {
  it("keeps groupable fields once, a date at its finest interval, by month when none", () => {
    expect(chartGroupBy(["date:year", "note", "stage_id", "date:week", "id", "nope"], fields)).toEqual([
      "date:week",
      "stage_id",
    ]);
    expect(chartGroupBy(["date"], fields)).toEqual(["date:month"]);
  });
});
