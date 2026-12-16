/**
 * P6.4.1, live: Inventory's overview and stock report as NOVI runs them. Each operation type's
 * card counts (ready, waiting, late, backorders) are Odoo's, and the card's links (the operation
 * type's own methods) open lists of exactly that many transfers. On the Stock report, a
 * product's On Hand and Total Value figures open what they add up (Odoo's `stock_action_field`:
 * the arch's action with the field's context): its quants, summing to the quantity on hand, and
 * its valuation moves. Read only.
 */
import {
  ActionManager,
  baseEvalContext,
  loadKanbanView,
  loadListView,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import type { ButtonNode, FieldNode, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const CARD_LINKS = [
  ["count_picking_ready", "get_action_picking_tree_ready"],
  ["count_picking_waiting", "get_action_picking_tree_waiting"],
  ["count_picking_late", "get_action_picking_tree_late"],
  ["count_picking_backorders", "get_action_picking_tree_backorder"],
] as const;

describe.runIf(odooUp)("P6.4.1 inventory overview and stock report, live", () => {
  it(
    "card counts open that many transfers; stock figures open what they add up",
    { timeout: 90_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const info = await t.getSessionInfo();
      const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
      const am = new ActionManager(t, () => base);
      const window = async (ref: Parameters<typeof am.resolve>[0], context = {}) => {
        const d = await am.resolve(ref, { context });
        if (d.kind !== "window") throw new Error(d.kind);
        return d.action;
      };

      // Inventory Overview: one card per operation type
      const overview = (await loadKanbanView(rpc, await window("stock.stock_picking_type_action"), base))!;
      const types = (overview.list as RecordList).records;
      expect(types.length).toBeGreaterThan(0);
      let checked = 0;
      for (const type of types) {
        for (const [count, method] of CARD_LINKS) {
          const n = Number(type.values[count] ?? 0);
          if (!n) continue;
          const d = await am.executeButton(type, {
            type: "button",
            kind: "object",
            name: method,
          } as ButtonNode);
          if (d.kind !== "window") throw new Error(d.kind);
          const list = (await loadListView(rpc, d.action, base))!.list as RecordList;
          expect(list.length, `${String(type.values.name)} ${count}`).toBe(n);
          checked++;
        }
      }
      expect(checked, "the demo has transfers to count").toBeGreaterThan(0);

      // Stock report: products with stock and value
      const report = (await loadListView(rpc, await window("stock.action_product_stock_view"), base))!;
      const schema = report.schema as ListSchema;
      const column = (name: string) =>
        schema.columns.find((c) => c.type === "field" && c.name === name) as FieldNode;
      expect(column("qty_available").widget).toBe("stock_action_field");
      expect(column("total_value").widget).toBe("stock_action_field");
      const product = (report.list as RecordList).records.find((r) => Number(r.values.qty_available) > 0)!;
      expect(product, "a product in stock").toBeTruthy();

      // On Hand opens the product's quants (in internal locations), summing to its quantity (the
      // quant list's on-hand column is `inventory_quantity_auto_apply`)
      const onHand = column("qty_available");
      const quants = (await loadListView(
        rpc,
        await window(onHand.options!.action_name as string, product.fieldContext(onHand)),
        base,
      ))!.list as RecordList;
      const sum = quants.records.reduce((n, q) => n + Number(q.values.inventory_quantity_auto_apply ?? 0), 0);
      expect(Math.round(sum * 1000) / 1000).toBe(product.values.qty_available);
      expect(quants.records.every((q) => (q.values.product_id as { id: number }).id === product.id)).toBe(
        true,
      );

      // Total Value opens the product's valuation moves
      const value = column("total_value");
      const moves = (await loadListView(
        rpc,
        await window(value.options!.action_name as string, product.fieldContext(value)),
        base,
      ))!.list as RecordList;
      expect(moves.length).toBeGreaterThan(0);
      // (the valuation list doesn't show the product: read the moves it lists)
      const listed = await t.call<{ product_id: [number, string] }[]>("stock.move", "read", {
        ids: moves.records.map((m) => m.id!),
        kwargs: { fields: ["product_id"] },
      });
      expect(listed.every((m) => m.product_id[0] === product.id)).toBe(true);
    },
  );
});
