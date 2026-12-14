/**
 * P4.4 "Done when", live: on 20 quotations built the way NOVI's form builds them (customer,
 * pricelist, lines with products, quantities, discounts and taxes, a section and a note, all
 * through onchange), the totals NOVI shows before saving are exactly Odoo's after saving.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

type Totals = { amount_untaxed: number; amount_tax: number; amount_total: number };

describe.runIf(odooUp)("P4.4 quotation totals, live", () => {
  it("shows Odoo's exact totals on 20 quotations before and after saving", { timeout: 180_000 }, async () => {
    const t = await session("admin");
    const { rpc, form } = await viewFlow(t);
    const company = (await t.getSessionInfo()).user_companies as { current_company: number };
    const mine = ["company_id", "in", [false, company.current_company]];
    const partners = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
      kwargs: { domain: [["customer_rank", ">", 0], mine], fields: ["display_name"], limit: 5 },
    });
    const products = await t.call<{ id: number; display_name: string }[]>("product.product", "search_read", {
      kwargs: {
        domain: [
          ["sale_ok", "=", true],
          ["list_price", ">", 0],
        ],
        fields: ["display_name"],
        limit: 12,
      },
    });
    const taxes = await t.call<{ id: number; display_name: string }[]>("account.tax", "search_read", {
      kwargs: {
        domain: [
          ["type_tax_use", "=", "sale"],
          ["amount_type", "=", "percent"],
          ["company_id", "=", company.current_company],
        ],
        fields: ["display_name"],
        limit: 3,
      },
    });
    expect(products.length).toBeGreaterThan(4);
    const config = await form("sale.order");
    const made: number[] = [];
    try {
      for (let i = 0; i < 20; i++) {
        const order = await OdooRecord.createWithDefaults(rpc, config);
        order.update({ partner_id: partners[i % partners.length]!, client_order_ref: `NOVI totals ${i}` });
        await order.idle();
        const lines = order.list("order_line");
        if (i % 4 === 0)
          (await lines.addWithDefaults({ display_type: "line_section" })).update({ name: "Hardware" });
        for (let j = 0; j < 1 + (i % 4); j++) {
          const line = await lines.addWithDefaults();
          line.update({ product_id: products[(i * 3 + j) % products.length]! });
          await order.idle();
          line.update({ product_uom_qty: 1 + ((i + j) % 7) * 1.5, discount: (i * 7 + j * 3) % 25 });
          if (taxes.length && (i + j) % 3 === 0)
            line.list("tax_ids").replaceWith([taxes[(i + j) % taxes.length]!]);
          await order.idle();
        }
        if (i % 5 === 0)
          (await lines.addWithDefaults({ display_type: "line_note" })).update({
            name: "Delivery within 2 weeks",
          });
        await order.idle();
        // what the totals panel shows: Odoo's tax_totals, recomputed by onchange as lines change
        const tt = order.values.tax_totals as {
          base_amount_currency: number;
          tax_amount_currency: number;
          total_amount_currency: number;
        };
        // shown as money: to the cent (Odoo's onchange JSON carries float noise, 3732.2999999999997)
        const cents = (x: number) => Math.round(x * 100) / 100;
        const shown = {
          amount_untaxed: cents(tt.base_amount_currency),
          amount_tax: cents(tt.tax_amount_currency),
          amount_total: cents(tt.total_amount_currency),
        };
        expect(await order.save()).toBe(true);
        made.push(order.id!);
        const [stored] = await t.call<Totals[]>("sale.order", "read", {
          ids: [order.id!],
          kwargs: { fields: ["amount_untaxed", "amount_tax", "amount_total"] },
        });
        expect({
          i,
          untaxed: shown.amount_untaxed,
          tax: shown.amount_tax,
          total: shown.amount_total,
        }).toEqual({
          i,
          untaxed: stored!.amount_untaxed,
          tax: stored!.amount_tax,
          total: stored!.amount_total,
        });
      }
    } finally {
      if (made.length) await t.call("sale.order", "unlink", { ids: made });
    }
  });
});
