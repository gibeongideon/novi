/**
 * P6.1 "Done when", live: receipt → stock → delivery with lots, through Odoo's transfer form as
 * NOVI's screens run it — the operations lines, Mark as To Do, a new lot typed on the line (the
 * tags widget's quick create), Validate; then a delivery reserved by Check Availability, which
 * picks that lot, and validated. Stock moves that are done stay in Odoo (they can't be deleted),
 * so the test uses a product of its own and delivers what it received: its stock ends as it started.
 * P6.1.3: a partial receipt goes through Odoo's backorder wizard, and a return through the
 * receipt's Return (Odoo 20 opens the return transfer itself) and its Return All.
 */
import { OdooRecord } from "@novi/engine";
import type { FieldNode, FormSchema, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

async function setup() {
  const t = await session("admin");
  const flow = await viewFlow(t);
  const company = ((await t.getSessionInfo()).user_companies as { current_company: number }).current_company;
  // a lot-tracked product of the test's own: no other order waits for it (Odoo would hand the
  // received lot to that order), kept archived between runs
  const code = "NOVI-LOT-TEST";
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
        vals: { name: "NOVI lot test", default_code: code, is_storable: true, tracking: "lot" },
        specification: {},
      },
    });
    product = { id, display_name: `[${code}] NOVI lot test` };
  }
  await t.call("product.product", "action_unarchive", { ids: [product.id] });
  // a customer without a phone: Odoo asks once per company about delivery SMS for the others
  const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
    kwargs: {
      domain: [
        ["is_company", "=", true],
        ["phone", "=", false],
      ],
      fields: ["display_name"],
      limit: 1,
    },
  });
  const made: number[] = [];
  const type = async (code: string) =>
    (
      await t.call<{ id: number }[]>("stock.picking.type", "search_read", {
        kwargs: {
          domain: [
            ["code", "=", code],
            ["company_id", "=", company],
          ],
          fields: ["id"],
          limit: 1,
        },
      })
    )[0]!.id;
  const onHand = async (lotId?: number) =>
    (
      await t.call<{ quantity: number }[]>("stock.quant", "search_read", {
        kwargs: {
          domain: [
            ["product_id", "=", product!.id],
            ["location_id.usage", "=", "internal"],
            ...(lotId ? [["lot_id", "=", lotId]] : []),
          ],
          fields: ["quantity"],
        },
      })
    ).reduce((n, q) => n + q.quantity, 0);
  const press = async (rec: OdooRecord, name: string) => {
    const d = await flow.am.executeButton(
      rec,
      flow.button(rec, (b) => b.name === name),
    );
    expect(d.kind, `${name} opened no wizard`).not.toBe("window");
    await rec.reload();
    return d;
  };
  /** A new transfer of `qty` of the product, on the operation type's form. */
  const transfer = async (code: string, qty: number) => {
    const picking = await OdooRecord.createWithDefaults(
      flow.rpc,
      await flow.form("stock.picking", false, {
        restricted_picking_type_code: code,
        default_picking_type_id: await type(code),
      }),
    );
    picking.update({ partner_id: partner });
    await picking.idle();
    const line = await picking.list("move_ids").addWithDefaults();
    line.update({ product_id: product });
    await picking.idle();
    line.update({ product_uom_qty: qty });
    await picking.idle();
    expect(await picking.save()).toBe(true);
    made.push(picking.id!);
    return picking;
  };

  /** A new lot typed on the receipt's line, as the Lots tags create it (the field's context). */
  const newLot = async (receipt: OdooRecord) => {
    const lotName = `NOVI-${Date.now()}`;
    const line = receipt.list("move_ids").records[0]!;
    // the Lots tags on the line create it as the widget does: name_create with the field's context
    const find = (n: unknown): FieldNode | undefined => {
      if (!n || typeof n !== "object") return undefined;
      if (Array.isArray(n)) return n.map(find).find(Boolean);
      const node = n as FieldNode;
      if (node.type === "field" && node.name === "move_ids") return node;
      return Object.entries(n)
        .filter(([k]) => k !== "fields")
        .map(([, v]) => find(v))
        .find(Boolean);
    };
    const moves = find((receipt.config.schema as FormSchema).children)!;
    const lotNode = (moves.views!.list as ListSchema).columns.find(
      (c): c is FieldNode => c.type === "field" && c.name === "lot_ids",
    )!;
    expect(line.fieldContext(lotNode)).toMatchObject({ default_product_id: product.id });
    const [lotId, lotLabel] = await t.call<[number, string]>("stock.lot", "name_create", {
      kwargs: { name: lotName, context: line.fieldContext(lotNode) },
    });
    line.list("lot_ids").replaceWith([{ id: lotId, display_name: lotLabel }]);
    await receipt.idle();
    await receipt.idle();
    return { lotId, line };
  };
  const cleanup = async () => {
    for (const id of made)
      await t.call("stock.picking", "action_cancel", { ids: [id] }).catch(() => undefined);
    await t.call("product.product", "action_archive", { ids: [product.id] });
  };
  return { t, flow, made, onHand, press, transfer, newLot, cleanup };
}

describe.runIf(odooUp)("P6.1 transfers with lots, live", () => {
  it("receives a lot, stocks it and delivers it", { timeout: 120_000 }, async () => {
    const { onHand, press, transfer, newLot, cleanup } = await setup();
    try {
      const start = await onHand();
      // 1. the receipt: Mark as To Do, a new lot on the line, Validate
      const receipt = await transfer("incoming", 3);
      await press(receipt, "action_confirm");
      expect(receipt.values.state).toBe("assigned");
      const { lotId, line } = await newLot(receipt);
      expect(Number(line.values.quantity)).toBe(3);
      expect(await receipt.save()).toBe(true);
      await press(receipt, "button_validate");
      expect(receipt.values.state).toBe("done");
      expect(await onHand(lotId)).toBe(3);

      // 2. the delivery: Check Availability reserves that lot, Validate ships it
      const delivery = await transfer("outgoing", 3);
      await press(delivery, "action_confirm");
      if (delivery.values.state !== "assigned") await press(delivery, "action_assign");
      expect(delivery.values.state).toBe("assigned");
      const out = delivery.list("move_ids").records[0]!;
      expect(out.list("lot_ids").records.map((l) => l.id)).toEqual([lotId]);
      await press(delivery, "button_validate");
      expect(delivery.values.state).toBe("done");
      expect(await onHand(lotId)).toBe(0);
      expect(await onHand()).toBe(start);
    } finally {
      await cleanup();
    }
  });

  it("receives part with a backorder, then returns what came", { timeout: 120_000 }, async () => {
    const { t, flow, made, onHand, press, transfer, newLot, cleanup } = await setup();
    try {
      const start = await onHand();
      // a receipt of 5 where 3 arrive: Validate asks about the rest, Create Backorder keeps it open
      const receipt = await transfer("incoming", 5);
      await press(receipt, "action_confirm");
      const { lotId, line } = await newLot(receipt);
      line.update({ quantity: 3 });
      await receipt.idle();
      expect(await receipt.save()).toBe(true);
      const ask = await flow.am.executeButton(
        receipt,
        flow.button(receipt, (b) => b.name === "button_validate"),
      );
      const wizard = await flow.open(ask); // a dialog in NOVI
      expect(wizard.config.model).toBe("stock.backorder.confirmation");
      await flow.am.executeButton(
        wizard,
        flow.button(wizard, (b) => b.name === "process"),
      );
      await receipt.reload();
      expect(receipt.values.state).toBe("done");
      expect(await onHand(lotId)).toBe(3);
      const [backorder] = await t.call<{ id: number; state: string; move_ids: number[] }[]>(
        "stock.picking",
        "search_read",
        { kwargs: { domain: [["backorder_id", "=", receipt.id!]], fields: ["state", "move_ids"] } },
      );
      expect(backorder).toBeDefined();
      made.push(backorder!.id);
      const [rest] = await t.call<[{ product_uom_qty: number }]>("stock.move", "read", {
        ids: backorder!.move_ids,
        kwargs: { fields: ["product_uom_qty"] },
      });
      expect(rest.product_uom_qty).toBe(2);

      // Return: Odoo opens the return transfer; Return All fills what was received
      const opened = await flow.am.executeButton(
        receipt,
        flow.button(receipt, (b) => b.name === "action_return"),
      );
      const ret = await flow.open(opened);
      made.push(ret.id!);
      expect(ret.values.state).toBe("draft");
      await press(ret, "action_return_all");
      expect(Number(ret.list("move_ids").records[0]!.values.product_uom_qty)).toBe(3);
      await press(ret, "action_confirm");
      if (ret.values.state !== "assigned") await press(ret, "action_assign");
      await press(ret, "button_validate");
      expect(ret.values.state).toBe("done");
      expect(await onHand(lotId)).toBe(0);
      expect(await onHand()).toBe(start);
    } finally {
      await cleanup();
    }
  });
});
