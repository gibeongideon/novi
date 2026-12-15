/**
 * P4.8.1, live end to end: lead → opportunity → quotation → sent → confirmed order → posted
 * invoice, one chain through Odoo's own forms, buttons and wizards exactly as NOVI's screens run
 * them (viewFlow: the screen's view loading, visible buttons, ActionManager, wizards as dialogs).
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P4.8.1 sales cycle end to end, live", () => {
  it("takes a lead to a posted invoice", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button, open } = await viewFlow(t);
    const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
      .current_company;
    const mine = ["company_id", "in", [false, company]];
    const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
      kwargs: {
        domain: [["is_company", "=", true], ["email", "!=", false], mine],
        fields: ["display_name"],
        limit: 1,
      },
    });
    const [product] = await t.call<{ id: number; display_name: string }[]>("product.product", "search_read", {
      kwargs: {
        domain: [["sale_ok", "=", true], ["type", "=", "service"], mine],
        fields: ["display_name"],
        limit: 1,
      },
    });
    const made: { lead?: number; order?: number; moves: number[] } = { moves: [] };
    try {
      // 1. a lead, converted to an opportunity (Odoo 20: at once)
      const lead = await OdooRecord.createWithDefaults(
        rpc,
        await form("crm.lead", false, { default_type: "lead" }),
      );
      lead.update({ name: "NOVI end to end", partner_id: partner });
      await lead.idle();
      expect(await lead.save()).toBe(true);
      made.lead = lead.id!;
      await am.executeButton(
        lead,
        button(lead, (b) => b.name === "action_convert_to_opportunity"),
      );
      const opp = await OdooRecord.load(rpc, await form("crm.lead"), lead.id!);
      expect(opp.values.type).toBe("opportunity");

      // 2. New Quotation from the opportunity, with a line
      const quote = await open(
        await am.executeButton(
          opp,
          button(opp, (b) => /quotation/i.test(b.string ?? "")),
        ),
      );
      const line = await quote.list("order_line").addWithDefaults();
      line.update({ product_id: product });
      await quote.idle();
      line.update({ product_uom_qty: 3 });
      await quote.idle();
      expect(await quote.save()).toBe(true);
      made.order = quote.id!;

      // 3. sent by email (through Odoo's layout wizard the first time)
      let composer = await open(
        await am.executeButton(
          quote,
          button(quote, (b) => b.name === "action_quotation_send"),
        ),
      );
      if (composer.config.model === "base.document.layout")
        composer = await open(
          await am.executeButton(
            composer,
            button(composer, (b) => b.name === "document_layout_save"),
          ),
        );
      await am.executeButton(
        composer,
        button(composer, (b) => b.name === "action_send_mail"),
      );
      await quote.reload();
      expect(quote.values.state).toBe("sent");

      // 4. confirmed
      await am.executeButton(
        quote,
        button(quote, (b) => b.name === "action_confirm"),
      );
      await quote.reload();
      expect(quote.values.state).toBe("sale");

      // 5. invoiced, and the invoice posted from its own form
      const wizard = await open(
        await am.executeButton(
          quote,
          button(quote, (b) => /^create invoice$/i.test(b.string ?? "")),
        ),
      );
      const shown = await am.executeButton(
        wizard,
        button(wizard, (b) => b.name === "create_invoices"),
      );
      const [{ invoice_ids, amount_total }] = await t.call<[{ invoice_ids: number[]; amount_total: number }]>(
        "sale.order",
        "read",
        { ids: [quote.id!], kwargs: { fields: ["invoice_ids", "amount_total"] } },
      );
      made.moves = invoice_ids;
      expect(invoice_ids).toHaveLength(1);
      const invoice =
        shown.kind === "window"
          ? await open(shown)
          : await OdooRecord.load(rpc, await form("account.move"), invoice_ids[0]!);
      expect(invoice.id).toBe(invoice_ids[0]);
      await am.executeButton(
        invoice,
        button(invoice, (b) => b.name === "action_post"),
      );
      await invoice.reload();
      expect(invoice.values.state).toBe("posted");
      const [posted] = await t.call<[{ amount_total: number }]>("account.move", "read", {
        ids: [invoice.id!],
        kwargs: { fields: ["amount_total"] },
      });
      expect(posted.amount_total).toBeCloseTo(amount_total, 2);

      // the opportunity sees its order
      await opp.reload();
      expect(
        Number(opp.values.quotation_count ?? 0) + Number(opp.values.sale_order_count ?? 0),
      ).toBeGreaterThan(0);
    } finally {
      for (const id of made.moves) {
        await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
        await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
      }
      if (made.order) {
        await t.call("sale.order", "action_cancel", { ids: [made.order] }).catch(() => undefined);
        await t.call("sale.order", "unlink", { ids: [made.order] }).catch(() => undefined);
      }
      if (made.lead) await t.call("crm.lead", "unlink", { ids: [made.lead] }).catch(() => undefined);
    }
  });
});
