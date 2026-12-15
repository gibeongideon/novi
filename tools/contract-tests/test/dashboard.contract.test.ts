/**
 * P4.6 "Done when", live: the dashboard's figures equal Odoo's own records for the same period,
 * summed here independently (search_read), for every period; its charts read Odoo's sales analysis.
 */
import { type DashboardPeriod, loadChart, loadKpis, periodRange, type Rpc } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P4.6 dashboard, live", () => {
  it("matches Odoo's records for each period", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const read = <T>(model: string, domain: unknown[], fields: string[]) =>
      t.call<T[]>(model, "search_read", { kwargs: { domain, fields, context: { active_test: false } } });
    for (const period of ["month", "quarter", "year"] as DashboardPeriod[]) {
      const { from, to } = periodRange(period);
      const kpi = Object.fromEntries((await loadKpis(rpc, period)).map((k) => [k.key, k]));

      const lines = await read<{ price_subtotal: number; order_reference: string }>(
        "sale.report",
        [
          ["state", "=", "sale"],
          ["date", ">=", from],
          ["date", "<", to],
        ],
        ["price_subtotal", "order_reference"],
      );
      const revenue = lines.reduce((s, l) => s + l.price_subtotal, 0);
      const orders = new Set(lines.map((l) => l.order_reference)).size;
      expect(kpi.revenue!.value).toBeCloseTo(revenue, 2);
      expect(kpi.orders!.value).toBe(orders);
      expect(kpi.averageOrder!.value ?? 0).toBeCloseTo(orders ? revenue / orders : 0, 2);
      // the tile opens the same orders it counts
      const opened = await t.call<number>("sale.order", "search_count", {
        kwargs: { domain: kpi.orders!.open.domain },
      });
      expect(opened).toBe(orders);

      const quotes = await read<{ id: number }>("sale.order", [["state", "in", ["draft", "sent"]]], ["id"]);
      expect(kpi.quotations!.value).toBe(quotes.length);

      const open = await read<{ expected_revenue: number; active: boolean }>(
        "crm.lead",
        [
          ["type", "=", "opportunity"],
          ["won_status", "=", "pending"],
        ],
        ["expected_revenue", "active"],
      );
      const pipeline = open.filter((l) => l.active).reduce((s, l) => s + l.expected_revenue, 0);
      expect(kpi.pipeline!.value).toBeCloseTo(pipeline, 2);

      const closed = await read<{ won_status: string }>(
        "crm.lead",
        [
          ["type", "=", "opportunity"],
          ["won_status", "in", ["won", "lost"]],
          ["date_closed", ">=", from],
          ["date_closed", "<", to],
        ],
        ["won_status"],
      );
      const won = closed.filter((l) => l.won_status === "won").length;
      expect(kpi.winRate!.value).toBe(closed.length ? won / closed.length : undefined);
    }
  });

  it("charts revenue by month and the top customers and products", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const months = await loadChart(rpc, "revenueByMonth", "year");
    expect(months.categories.length).toBeGreaterThan(0);
    for (const key of ["topCustomers", "topProducts"] as const) {
      const chart = await loadChart(rpc, key, "year");
      const values = chart.series[0]?.points.map((p) => p?.value ?? 0) ?? [];
      expect(values.length).toBeLessThanOrEqual(5);
      expect([...values].sort((a, b) => b - a)).toEqual(values); // largest first
    }
  });
});
