/**
 * P6.2.2, live: a product's stock as NOVI shows it, from the product form's own buttons. On Hand
 * opens Odoo's quants, In/Out the product's moves history, Forecasted Odoo's forecast screen for
 * that product, whose figures are Odoo's own. Read only: nothing is changed.
 */
import {
  baseEvalContext,
  forecastTotals,
  forecastWarehouses,
  loadForecast,
  loadListView,
  loadRawAction,
  OdooRecord,
  type RecordList,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P6.2.2 stock on hand, forecast, moves history, live", () => {
  it("shows Odoo's on-hand stock, forecast and moves for a product", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const flow = await viewFlow(t);
    // a stored product with stock and variants (the demo's Conference Chair has both)
    const [tmpl] = await t.call<{ id: number; product_variant_ids: number[] }[]>(
      "product.template",
      "search_read",
      {
        kwargs: {
          domain: [
            ["is_storable", "=", true],
            ["qty_available", ">", 0],
            ["attribute_line_ids", "!=", false],
          ],
          fields: ["product_variant_ids"],
          limit: 1,
        },
      },
    );
    expect(tmpl, "the demo has a stored product with variants in stock").toBeTruthy();
    const variants = tmpl!.product_variant_ids;
    const product = await OdooRecord.load(flow.rpc, await flow.form("product.template"), tmpl!.id);

    // On Hand and In/Out open lists, loaded as the screen loads them (with their default filters)
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const listOf = async (button: string, model: string) => {
      const d = await flow.am.executeButton(
        product,
        flow.button(product, (b) => b.name === button),
      );
      if (d.kind !== "window") throw new Error(d.kind);
      expect(d.action.model).toBe(model);
      const list = (await loadListView(flow.rpc, d.action, base))!.list as RecordList;
      expect(list.records.length, button).toBe(list.length); // one page holds them all
      return list.records.map((r) => r.values);
    };
    const productOf = (v: Record<string, unknown>) => (v.product_id as { id: number }).id;
    const sum = (ns: number[]) => Math.round(ns.reduce((a, b) => a + b, 0) * 1000) / 1000;

    // On Hand: Odoo's quants in internal locations (its editable count list: the on-hand column
    // is `inventory_quantity_auto_apply`), adding up to the quantity on hand
    const quants = await listOf("action_open_quants", "stock.quant");
    expect(quants.every((q) => variants.includes(productOf(q)))).toBe(true);
    expect(sum(quants.map((q) => q.inventory_quantity_auto_apply as number))).toBe(
      product.values.qty_available,
    );

    // In/Out: the product's moves history
    const moves = await listOf("action_view_stock_move_lines", "stock.move.line");
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => variants.includes(productOf(m)))).toBe(true);

    // Forecasted: Odoo's client action, carrying the product as its subject
    const fc = await flow.am.executeButton(
      product,
      flow.button(product, (b) => b.name === "action_product_tmpl_forecast_report"),
    );
    if (fc.kind !== "client") throw new Error(fc.kind);
    expect(fc.tag).toBe("stock_forecasted");
    const raw = await loadRawAction(t, fc.ref!);
    expect(raw.context).toMatchObject({ active_id: tmpl!.id, active_model: "product.template" });

    // its figures, in each warehouse, are the product's own quantities there
    for (const w of await forecastWarehouses(flow.rpc)) {
      const forecast = await loadForecast(flow.rpc, "product.template", [tmpl!.id], w.id);
      const [own] = await t.call<{ qty_available: number; virtual_available: number }[]>(
        "product.template",
        "read",
        {
          ids: [tmpl!.id],
          kwargs: { fields: ["qty_available", "virtual_available"], context: { warehouse_id: w.id } },
        },
      );
      const totals = forecastTotals(forecast);
      expect(totals.quantity_on_hand, w.display_name).toBeCloseTo(own!.qty_available, 3);
      expect(totals.virtual_available, w.display_name).toBeCloseTo(own!.virtual_available, 3);
      expect(forecast.lines.every((l) => variants.includes(l.product.id))).toBe(true);
    }
  });
});
