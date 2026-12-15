/**
 * P5.1 "Done when", live: customer invoices, vendor bills and credit notes built through Odoo's
 * own account.move form as NOVI's screens do (onchange), with accounts, taxes and an analytic
 * distribution, then posted: the totals panel equals Odoo's stored totals and the journal items
 * balance and carry them. Then reset to draft, cancel, add a credit note (Odoo's reversal wizard)
 * and Send & Print (Odoo's wizard), through the form's own buttons.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

type Totals = { base_amount_currency: number; tax_amount_currency: number; total_amount_currency: number };
const cents = (n: number) => Math.round(n * 100) / 100;

describe.runIf(odooUp)("P5.1 invoices and bills, live", () => {
  for (const moveType of ["out_invoice", "in_invoice", "out_refund"] as const) {
    it(`builds and posts a ${moveType} equal to Odoo`, { timeout: 90_000 }, async () => {
      const t = await session("admin");
      const { rpc, am, form, button } = await viewFlow(t);
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const mine = ["company_id", "in", [false, company]];
      const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
        kwargs: { domain: [["is_company", "=", true], mine], fields: ["display_name"], limit: 1 },
      });
      const sale = moveType !== "in_invoice";
      const products = await t.call<{ id: number; display_name: string }[]>(
        "product.product",
        "search_read",
        {
          kwargs: {
            domain: [[sale ? "sale_ok" : "purchase_ok", "=", true], ["list_price", ">", 0], mine],
            fields: ["display_name"],
            limit: 2,
          },
        },
      );
      const [tax] = await t.call<{ id: number; display_name: string }[]>("account.tax", "search_read", {
        kwargs: {
          domain: [
            ["type_tax_use", "=", sale ? "sale" : "purchase"],
            ["amount_type", "=", "percent"],
            ["company_id", "=", company],
          ],
          fields: ["display_name"],
          limit: 1,
        },
      });
      const [analytic] = await t.call<{ id: number }[]>("account.analytic.account", "search_read", {
        kwargs: { domain: [mine], fields: ["id"], limit: 1 },
      });

      const move = await OdooRecord.createWithDefaults(
        rpc,
        await form("account.move", false, { default_move_type: moveType }),
      );
      move.update({ partner_id: partner, invoice_date: new Date().toISOString().slice(0, 10) });
      await move.idle();
      const lines = move.list("invoice_line_ids");
      for (const [i, product] of products.entries()) {
        const line = await lines.addWithDefaults();
        line.update({ product_id: product });
        await move.idle();
        line.update({ quantity: 2 + i, price_unit: 100 + i * 37.5, discount: i * 10 });
        if (tax) line.list("tax_ids").replaceWith([tax]);
        if (analytic && i === 0) line.update({ analytic_distribution: { [analytic.id]: 100 } });
        await move.idle();
      }
      expect(Number(lines.records[0]!.values.account_id && 1)).toBe(1); // Odoo chose the account
      const shown = move.values.tax_totals as Totals;
      expect(await move.save()).toBe(true);
      try {
        // the totals panel before saving equals what Odoo stored
        const [stored] = await t.call<[{ amount_untaxed: number; amount_tax: number; amount_total: number }]>(
          "account.move",
          "read",
          { ids: [move.id!], kwargs: { fields: ["amount_untaxed", "amount_tax", "amount_total"] } },
        );
        expect(cents(shown.base_amount_currency)).toBe(cents(stored.amount_untaxed));
        expect(cents(shown.tax_amount_currency)).toBe(cents(stored.amount_tax));
        expect(cents(shown.total_amount_currency)).toBe(cents(stored.amount_total));

        // Confirm (post): the journal items balance and carry the total
        await am.executeButton(
          move,
          button(move, (b) => b.name === "action_post"),
        );
        await move.reload();
        expect(move.values.state).toBe("posted");
        const items = await t.call<
          { debit: number; credit: number; display_type: string; analytic_distribution: unknown }[]
        >("account.move.line", "search_read", {
          kwargs: {
            domain: [["move_id", "=", move.id!]],
            fields: ["debit", "credit", "display_type", "analytic_distribution"],
          },
        });
        const debit = cents(items.reduce((s, l) => s + l.debit, 0));
        const credit = cents(items.reduce((s, l) => s + l.credit, 0));
        expect(debit).toBe(credit);
        expect(debit).toBe(cents(stored.amount_total)); // single currency: the total on one side
        expect(items.some((l) => l.display_type === "payment_term")).toBe(true);
        if (tax) expect(items.some((l) => l.display_type === "tax")).toBe(true);
        if (analytic) expect(items.some((l) => l.analytic_distribution)).toBe(true);

        // Send & Print opens Odoo's wizard
        if (moveType === "out_invoice") {
          const send = await am.executeButton(
            move,
            button(move, (b) => b.name === "action_send_and_print" || b.name === "action_invoice_sent"),
          );
          expect(send.kind).toBe("window");
        }

        // Credit Note → Odoo's reversal wizard → a draft credit note for the same amount
        if (moveType === "out_invoice") {
          const d = await am.executeButton(
            move,
            button(move, (b) => b.name === "action_reverse"),
          );
          expect(d.kind).toBe("window");
          const a = (d as Extract<typeof d, { kind: "window" }>).action;
          const wizard = await OdooRecord.createWithDefaults(rpc, await form(a.model, false, a.context));
          expect(wizard.config.model).toBe("account.move.reversal");
          wizard.update({ reason: "NOVI test" });
          await wizard.idle();
          const r = await am.executeButton(
            wizard,
            button(wizard, (b) => b.name === "refund_moves"),
          );
          expect(r.kind).toBe("window");
          const refunds = await t.call<{ id: number; amount_total: number; state: string }[]>(
            "account.move",
            "search_read",
            {
              kwargs: { domain: [["reversed_entry_id", "=", move.id!]], fields: ["amount_total", "state"] },
            },
          );
          expect(refunds).toHaveLength(1);
          expect(cents(refunds[0]!.amount_total)).toBe(cents(stored.amount_total));
          await t.call("account.move", "unlink", { ids: refunds.map((x) => x.id) });
        }

        // Reset to Draft, then Cancel
        await am.executeButton(
          move,
          button(move, (b) => b.name === "button_draft"),
        );
        await move.reload();
        expect(move.values.state).toBe("draft");
        await am.executeButton(
          move,
          button(move, (b) => b.name === "button_cancel"),
        );
        await move.reload();
        expect(move.values.state).toBe("cancel");
      } finally {
        await t.call("account.move", "button_draft", { ids: [move.id!] }).catch(() => undefined);
        await t.call("account.move", "unlink", { ids: [move.id!] }).catch(() => undefined);
      }
    });
  }
});
