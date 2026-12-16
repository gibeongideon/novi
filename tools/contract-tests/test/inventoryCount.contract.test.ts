/**
 * P6.2.3, live: a physical count on Odoo's Physical Inventory list as NOVI runs it. A new row
 * counts a product in stock; its row's Apply makes the count the stock. A recount of that row,
 * applied from the list's Apply (Odoo's wizard with the adjustment's reference), corrects it.
 * The product's quantity follows each count, and the moves history records each adjustment.
 * The test's own product is counted back to zero and archived afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  loadListView,
  type OdooRecord,
  type RecordList,
  type Rpc,
  type WindowAction,
} from "@novi/engine";
import type { ButtonNode, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P6.2.3 inventory adjustments, live", () => {
  it("counts a product, applies the count, recounts with the list's Apply", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);
    const flow = await viewFlow(t);

    // a stored product of the test's own, kept archived between runs
    const code = "NOVI-COUNT-TEST";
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
          vals: { name: "NOVI count test", default_code: code, is_storable: true },
          specification: {},
        },
      });
      product = { id, display_name: `[${code}] NOVI count test` };
    }
    await t.call("product.product", "action_unarchive", { ids: [product.id] });
    const quantsOf = () =>
      t.call<number[]>("stock.quant", "search", {
        kwargs: {
          domain: [
            ["product_id", "=", product!.id],
            ["location_id.usage", "=", "internal"],
          ],
        },
      });
    const zero = async () => {
      const ids = await quantsOf();
      if (!ids.length) return;
      await t.call("stock.quant", "write", { ids, kwargs: { vals: { inventory_quantity: 0 } } });
      await t.call("stock.quant", "action_apply_inventory", { ids });
    };
    const onHand = async () =>
      (
        await t.call<[{ qty_available: number }]>("product.product", "read", {
          ids: [product!.id],
          kwargs: { fields: ["qty_available"] },
        })
      )[0].qty_available;

    try {
      await zero();
      expect(await onHand()).toBe(0);

      // Inventory › Physical Inventory: Odoo's server action opens the count list
      const d = await am.resolve("stock.action_view_inventory_tree");
      if (d.kind !== "window") throw new Error(d.kind);
      const action: WindowAction = d.action;
      expect(action.model).toBe("stock.quant");
      const load = async () => (await loadListView(rpc, action, base))!;
      let data = await load();
      const schema = data.schema as ListSchema;
      expect(schema.editable).toBeTruthy();
      const rowButton = (name: string) =>
        schema.columns.find((c) => c.type === "button" && (c as ButtonNode).name === name) as ButtonNode;

      // a new row: the product, counted 7
      let list = data.list as RecordList;
      const row = (await list.addNew("bottom"))!;
      row.update({ product_id: product });
      await row.idle();
      row.update({ inventory_quantity: 7, inventory_quantity_set: true });
      await row.idle();
      expect(await list.saveEditing()).toBe(true);
      expect(row.isInvisible(rowButton("action_apply_inventory"))).toBe(false);
      await am.executeButton(row, rowButton("action_apply_inventory"));
      expect(await onHand()).toBe(7);

      // a recount of 4 on the same row, applied from the list's Apply (Odoo's wizard)
      data = await load();
      list = data.list as RecordList;
      const again = list.records.find(
        (r) => (r.values.product_id as { id: number }).id === product!.id,
      ) as OdooRecord;
      expect(again, "the counted product is on the list").toBeTruthy();
      expect(again.values.inventory_quantity_set).toBe(false); // applied: no count pending
      await list.edit(again);
      again.update({ inventory_quantity: 4, inventory_quantity_set: true });
      await again.idle();
      expect(await list.saveEditing()).toBe(true);
      const apply = schema.headerButtons.find((b) => b.string === "Apply")!;
      const opened = await am.executeSelectionButton("stock.quant", [again.id!], apply);
      const wizard = await flow.open(opened);
      expect(wizard.config.model).toBe("stock.inventory.adjustment.name");
      await flow.am.executeButton(
        wizard,
        flow.button(wizard, (b) => b.name === "action_apply"),
      );
      expect(await onHand()).toBe(4);

      // the moves history records both adjustments: +7, then -3
      const moves = await t.call<
        { quantity: number; location_dest_id: [number, string]; reference: string }[]
      >("stock.move.line", "search_read", {
        kwargs: {
          domain: [
            ["product_id", "=", product.id],
            ["is_inventory", "=", true],
          ],
          fields: ["quantity", "location_dest_id", "reference"],
          order: "id desc",
          limit: 2,
        },
      });
      expect(moves.map((m) => m.quantity)).toEqual([3, 7]);
    } finally {
      await zero();
      await t.call("product.product", "action_archive", { ids: [product.id] });
    }
  });
});
