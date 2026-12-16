/**
 * P6.3.1, live: replenishment on Odoo's Replenishment list as NOVI runs it. A reordering rule
 * added as a new row (min 5, max 12) for a product bought from a vendor proposes 12 to order;
 * its row's Order makes Odoo's request for quotation for 12 from that vendor, after which nothing
 * is left to order. Raising the rule (min 20, max 30) proposes the rest, and Automate turns the
 * rule automatic and orders it (Odoo adds it to the same draft RFQ). The test's own product,
 * rule and RFQs are removed afterwards.
 */
import { ActionManager, baseEvalContext, loadListView, type RecordList, type Rpc } from "@novi/engine";
import type { ButtonNode, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.3.1 replenishment, live", () => {
  it("orders what a reordering rule asks, then automates it", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);

    const [vendor] = await t.call<{ id: number }[]>("res.partner", "search_read", {
      kwargs: { domain: [["is_company", "=", true]], fields: ["id"], limit: 1 },
    });
    // a product of the test's own, bought from the vendor, kept archived between runs
    const code = "NOVI-REPL-TEST";
    let [product] = await t.call<{ id: number; display_name: string }[]>("product.product", "search_read", {
      kwargs: {
        domain: [
          ["default_code", "=", code],
          ["active", "in", [true, false]],
        ],
        fields: ["display_name"],
      },
    });
    if (!product) {
      const [{ id }] = await t.call<[{ id: number }]>("product.product", "web_save", {
        ids: [],
        kwargs: {
          vals: {
            name: "NOVI replenishment test",
            default_code: code,
            is_storable: true,
            seller_ids: [[0, 0, { partner_id: vendor!.id, price: 3 }]],
          },
          specification: {},
        },
      });
      product = { id, display_name: `[${code}] NOVI replenishment test` };
    }
    await t.call("product.product", "action_unarchive", { ids: [product.id] });

    const cleanup = async () => {
      const lines = await t.call<{ order_id: [number, string] }[]>("purchase.order.line", "search_read", {
        kwargs: { domain: [["product_id", "=", product!.id]], fields: ["order_id"] },
      });
      const orders = [...new Set(lines.map((l) => l.order_id[0]))];
      if (orders.length) {
        await t.call("purchase.order", "button_cancel", { ids: orders });
        await t.call("purchase.order", "unlink", { ids: orders });
      }
      const rules = await t.call<number[]>("stock.warehouse.orderpoint", "search", {
        kwargs: {
          domain: [
            ["product_id", "=", product!.id],
            ["active", "in", [true, false]],
          ],
        },
      });
      if (rules.length) await t.call("stock.warehouse.orderpoint", "unlink", { ids: rules });
    };
    const rfq = async () =>
      t.call<{ product_qty: number; order_id: [number, string]; partner_id: [number, string] }[]>(
        "purchase.order.line",
        "search_read",
        {
          kwargs: {
            domain: [
              ["product_id", "=", product!.id],
              ["order_id.state", "=", "draft"],
            ],
            fields: ["product_qty", "order_id", "partner_id"],
          },
        },
      );

    try {
      await cleanup();

      // Inventory › Replenishment: Odoo's server action opens the reordering rules list
      const d = await am.resolve("stock.action_replenishment");
      if (d.kind !== "window") throw new Error(d.kind);
      expect(d.action.model).toBe("stock.warehouse.orderpoint");
      const load = async () => (await loadListView(rpc, d.action, base))!;
      const data = await load();
      const schema = data.schema as ListSchema;
      expect(schema.editable).toBeTruthy();
      const rowButton = (name: string) =>
        schema.columns.find((c) => c.type === "button" && (c as ButtonNode).name === name) as ButtonNode;
      const list = data.list as RecordList;

      // a new rule: min 5, max 12, nothing in stock → 12 to order
      const rule = (await list.addNew("bottom"))!;
      rule.update({ product_id: product });
      await rule.idle();
      rule.update({ product_min_qty: 5, product_max_qty: 12 });
      await rule.idle();
      expect(await list.saveEditing()).toBe(true);
      await rule.reload();
      expect(rule.values.trigger).toBe("manual");
      expect(rule.values.qty_to_order).toBe(12);

      // Order: Odoo's RFQ from the vendor, for 12; nothing left to order
      const order = rowButton("action_replenish");
      expect(rule.isInvisible(order)).toBe(false);
      const done = await am.executeButton(rule, order);
      expect(["notification", "none", "reload"]).toContain(done.kind);
      let lines = await rfq();
      expect(lines.map((l) => l.product_qty)).toEqual([12]);
      expect(lines[0]!.partner_id[0]).toBe(vendor!.id);
      await rule.reload();
      expect(rule.values.qty_to_order).toBe(0);
      expect(rule.isInvisible(order)).toBe(true);

      // raised to min 20, max 30: 18 more; Automate makes the rule automatic and orders them
      // (still on the list as loaded: Odoo's default filter hides rules with nothing to order)
      const row = rule;
      await list.edit(row);
      row.update({ product_min_qty: 20, product_max_qty: 30 });
      await row.idle();
      expect(await list.saveEditing()).toBe(true);
      await row.reload();
      expect(row.values.qty_to_order).toBe(18);
      await am.executeButton(row, rowButton("action_replenish_auto"));
      await row.reload();
      expect(row.values.trigger).toBe("auto");
      lines = await rfq();
      expect(lines.reduce((n, l) => n + l.product_qty, 0)).toBe(30);
    } finally {
      await cleanup();
      await t.call("product.product", "action_archive", { ids: [product.id] });
    }
  });
});
