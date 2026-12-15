/**
 * P4.5 "Done when", live: quote → send → confirm → invoice, plus cancel and set to quotation,
 * through Odoo's own sale form buttons and wizards as NOVI's screens run them (no sales code).
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P4.5 sales flows, live", () => {
  it("quotes, sends, confirms and invoices", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button, open } = await viewFlow(t);
    const info = await t.getSessionInfo();
    const company = (info.user_companies as { current_company: number }).current_company;
    const inCompany = ["company_id", "in", [company, false]];
    const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
      kwargs: { domain: [["email", "!=", false], inCompany], fields: ["display_name"], limit: 1 },
    });
    const [product] = await t.call<{ id: number; display_name: string }[]>("product.product", "search_read", {
      kwargs: {
        domain: [["sale_ok", "=", true], ["type", "=", "service"], inCompany],
        fields: ["display_name"],
        limit: 1,
      },
    });
    const ids: { order?: number; moves: number[] } = { moves: [] };
    try {
      const order = await OdooRecord.createWithDefaults(rpc, await form("sale.order"));
      order.update({ partner_id: partner });
      await order.idle();
      const line = await order.list("order_line").addWithDefaults();
      line.update({ product_id: product });
      await order.idle();
      line.update({ product_uom_qty: 2 });
      await order.idle();
      expect(await order.save()).toBe(true);
      ids.order = order.id!;

      // Send by Email → Odoo's composer with the quotation template; the portal link is the
      // record's access_url
      let composer = await open(
        await am.executeButton(
          order,
          button(order, (b) => b.name === "action_quotation_send"),
        ),
      );
      // first time per company: Odoo's document layout wizard; Continue leads on to the composer
      if (composer.config.model === "base.document.layout")
        composer = await open(
          await am.executeButton(
            composer,
            button(composer, (b) => b.name === "document_layout_save"),
          ),
        );
      expect(composer.config.model).toBe("mail.compose.message");
      expect(String(composer.values.body ?? "")).not.toBe("");
      await am.executeButton(
        composer,
        button(composer, (b) => b.name === "action_send_mail"),
      );
      await order.reload();
      expect(order.values.state).toBe("sent");
      const [{ access_url }] = await t.call<[{ access_url: string }]>("sale.order", "read", {
        ids: [order.id!],
        kwargs: { fields: ["access_url"] },
      });
      expect(access_url).toMatch(/^\/my\/orders\/\d+/);

      // Confirm
      await am.executeButton(
        order,
        button(order, (b) => b.name === "action_confirm"),
      );
      await order.reload();
      expect(order.values.state).toBe("sale");

      // Create Invoice → Odoo's wizard → a draft invoice for the order's total
      const wizard = await open(
        await am.executeButton(
          order,
          button(order, (b) => /^create invoice$/i.test(b.string ?? "")),
        ),
      );
      expect(wizard.config.model).toBe("sale.advance.payment.inv");
      const done = await am.executeButton(
        wizard,
        button(wizard, (b) => b.name === "create_invoices"),
      );
      expect(["window", "close"]).toContain(done.kind);
      const [so] = await t.call<[{ invoice_ids: number[]; amount_total: number }]>("sale.order", "read", {
        ids: [order.id!],
        kwargs: { fields: ["invoice_ids", "amount_total"] },
      });
      ids.moves = so.invoice_ids;
      expect(so.invoice_ids).toHaveLength(1);
      const [inv] = await t.call<[{ amount_total: number; state: string }]>("account.move", "read", {
        ids: so.invoice_ids,
        kwargs: { fields: ["amount_total", "state"] },
      });
      expect(inv.state).toBe("draft");
      expect(inv.amount_total).toBeCloseTo(so.amount_total, 2);
    } finally {
      if (ids.moves.length) await t.call("account.move", "unlink", { ids: ids.moves });
      if (ids.order) {
        await t.call("sale.order", "action_cancel", { ids: [ids.order] }).catch(() => undefined);
        await t.call("sale.order", "unlink", { ids: [ids.order] });
      }
    }
  });

  it("cancels a quotation and sets it back to quotation", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button } = await viewFlow(t);
    const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
      kwargs: { domain: [["is_company", "=", true]], fields: ["display_name"], limit: 1 },
    });
    const order = await OdooRecord.createWithDefaults(rpc, await form("sale.order"));
    order.update({ partner_id: partner });
    await order.idle();
    expect(await order.save()).toBe(true);
    try {
      const r = await am.executeButton(
        order,
        button(order, (b) => b.name === "action_cancel"),
      );
      if (r.kind === "window") {
        // Odoo asks through its cancel wizard when the quotation was sent; plain drafts cancel at once
        throw new Error("unexpected cancel wizard for a draft");
      }
      await order.reload();
      expect(order.values.state).toBe("cancel");
      await am.executeButton(
        order,
        button(order, (b) => b.name === "action_draft"),
      );
      await order.reload();
      expect(order.values.state).toBe("draft");
    } finally {
      await t.call("sale.order", "unlink", { ids: [order.id!] });
    }
  });

  it("quick-creates a customer and a product from the typed name", { timeout: 30_000 }, async () => {
    // what the many2one autocomplete's "Create" runs (name_create), on the sale form's two fields
    const t = await session("admin");
    for (const model of ["res.partner", "product.template"]) {
      const [id, name] = await t.call<[number, string]>(model, "name_create", {
        kwargs: { name: "NOVI quick create" },
      });
      expect(name).toBe("NOVI quick create");
      await t.call(model, "unlink", { ids: [id] });
    }
  });

  it(
    "makes a section optional: its lines offered at 0, then back (P4.4.5)",
    { timeout: 60_000 },
    async () => {
      const t = await session("admin");
      const { rpc, form } = await viewFlow(t);
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const mine = ["company_id", "in", [false, company]];
      const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
        kwargs: { domain: [["is_company", "=", true], mine], fields: ["display_name"], limit: 1 },
      });
      const [product] = await t.call<{ id: number; display_name: string }[]>(
        "product.product",
        "search_read",
        {
          kwargs: {
            domain: [["sale_ok", "=", true], ["list_price", ">", 0], mine],
            fields: ["display_name"],
            limit: 1,
          },
        },
      );
      const order = await OdooRecord.createWithDefaults(rpc, await form("sale.order"));
      order.update({ partner_id: partner });
      await order.idle();
      const lines = order.list("order_line");
      const section = await lines.addWithDefaults({ display_type: "line_section" });
      section.update({ name: "Extras" });
      const line = await lines.addWithDefaults();
      line.update({ product_id: product });
      await order.idle();
      line.update({ product_uom_qty: 2 });
      await order.idle();
      expect(await order.save()).toBe(true);
      try {
        order.list("order_line").toggleOptional(order.list("order_line").records[0]!);
        await order.idle();
        expect(await order.save()).toBe(true);
        const read = () =>
          t.call<{ display_type: string | false; is_optional: boolean; product_uom_qty: number }[]>(
            "sale.order.line",
            "search_read",
            {
              kwargs: {
                domain: [["order_id", "=", order.id!]],
                fields: ["display_type", "is_optional", "product_uom_qty"],
                order: "sequence, id",
              },
            },
          );
        let stored = await read();
        expect(stored[0]).toMatchObject({ display_type: "line_section", is_optional: true });
        expect(stored[1]!.product_uom_qty).toBe(0);
        const [{ amount_untaxed }] = await t.call<[{ amount_untaxed: number }]>("sale.order", "read", {
          ids: [order.id!],
          kwargs: { fields: ["amount_untaxed"] },
        });
        expect(amount_untaxed).toBe(0);

        order.list("order_line").toggleOptional(order.list("order_line").records[0]!);
        await order.idle();
        expect(await order.save()).toBe(true);
        stored = await read();
        expect(stored[0]!.is_optional).toBe(false);
        expect(stored[1]!.product_uom_qty).toBe(1);
      } finally {
        await t.call("sale.order", "unlink", { ids: [order.id!] });
      }
    },
  );
});
