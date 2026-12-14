/**
 * P2.8 "Done when", live: the buttons of the demo sales → accounting flow work through NOVI's
 * ActionManager. Every button is taken from the real form views (as a screen would show it) and
 * run with `executeButton`; wizards open from the returned action with their own form views.
 *   quotation → Confirm → Create Invoice (wizard) → invoice → Confirm (post) → Pay (wizard) → paid
 * The records stay in the demo database as a realistic paid order (named "NOVI flow test").
 */
import { type ActionManager, OdooRecord, type Rpc } from "@novi/engine";
import { type JsonRpcTransport, Orm } from "@novi/odoo-client";
import { beforeAll, describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

type Flow = Awaited<ReturnType<typeof viewFlow>>;

describe.runIf(odooUp)("P2.8 buttons of the sales → accounting flow, live", () => {
  let t: JsonRpcTransport;
  let rpc: Rpc;
  let orm: Orm;
  let am: ActionManager;
  let form: Flow["form"];
  let button: Flow["button"];
  let open: Flow["open"];

  beforeAll(async () => {
    t = await session("admin");
    orm = new Orm(t);
    ({ rpc, am, form, button, open } = await viewFlow(t));
  });

  it("confirms, invoices, posts and pays a quotation through the views' own buttons", async () => {
    const [partner] = await orm.call<{ id: number; display_name: string }[]>(
      "res.partner",
      "search_read",
      undefined,
      {
        domain: [["customer_rank", ">", 0]],
        fields: ["display_name"],
        limit: 1,
      },
    );
    const [product] = await orm.call<{ id: number; display_name: string }[]>(
      "product.product",
      "search_read",
      undefined,
      {
        domain: [
          ["sale_ok", "=", true],
          ["type", "=", "service"],
          ["list_price", ">", 0],
          ["invoice_policy", "=", "order"],
        ],
        fields: ["display_name"],
        limit: 1,
      },
    );
    expect(product, "needs a service product invoiced on order in the demo data").toBeDefined();

    // a quotation, as the Sales screen creates it
    const order = await OdooRecord.createWithDefaults(rpc, await form("sale.order"));
    order.update({ partner_id: partner, client_order_ref: "NOVI flow test" });
    const line = await order.list("order_line").addWithDefaults();
    line.update({ product_id: product });
    await order.idle();
    expect(await order.save()).toBe(true);

    // Confirm
    await am.executeButton(
      order,
      button(order, (b) => b.name === "action_confirm"),
    );
    expect(order.values.state).toBe("sale");

    // Create Invoice → wizard → Create Draft
    const toWizard = await am.executeButton(
      order,
      button(order, (b) => b.kind === "action" && /invoice/i.test(b.string ?? "")),
    );
    const wizard = await open(toWizard);
    expect(wizard.config.model).toBe("sale.advance.payment.inv");
    const created = await am.executeButton(
      wizard,
      button(wizard, (b) => b.name === "create_invoices"),
    );
    await order.reload();
    const invoiceId =
      created.kind === "window" && created.action.resId
        ? created.action.resId
        : (order.list("invoice_ids").ids[0] as number);
    expect(invoiceId).toBeGreaterThan(0);

    // the invoice: Confirm (post)
    const invoice = await OdooRecord.load(rpc, await form("account.move"), invoiceId);
    expect(invoice.values.state).toBe("draft");
    await am.executeButton(
      invoice,
      button(invoice, (b) => b.name === "action_post"),
    );
    expect(invoice.values.state).toBe("posted");

    // Pay → wizard → Create Payment
    const toPayment = await am.executeButton(
      invoice,
      button(invoice, (b) => b.name === "action_register_payment"),
    );
    const pay = await open(toPayment);
    expect(pay.config.model).toBe("account.payment.register");
    await am.executeButton(
      pay,
      button(pay, (b) => b.name === "action_create_payments"),
    );
    await invoice.reload();
    expect(["paid", "in_payment"]).toContain(invoice.values.payment_state);
  });

  it("resolves every kind of action into something the screen can show", async () => {
    const report = await am.resolve("sale.action_report_saleorder", {
      activeModel: "sale.order",
      activeIds: [1],
    });
    expect(report).toMatchObject({ kind: "report", url: "/report/pdf/sale.report_saleorder/1" });
    const pdf = await fetch(
      `${process.env.ODOO_URL ?? "http://localhost:18069"}${(report as { url: string }).url}`,
      {
        headers: { Cookie: `session_id=${t.sessionId}` },
      },
    );
    expect(pdf.headers.get("content-type")).toMatch(/pdf/);

    const windowAction = await am.resolve("sale.action_quotations_with_onboarding");
    expect(windowAction).toMatchObject({
      kind: "window",
      action: { model: "sale.order", target: "current" },
    });

    const client = await am.resolve("mail.action_discuss");
    expect(client).toMatchObject({
      kind: "client",
      tag: "mail.action_discuss",
      fallbackUrl: expect.stringMatching(/^\/odoo\/action-\d+$/),
    });

    expect(
      await am.resolve({ type: "ir.actions.act_url", url: "https://www.example.com", target: "new" }),
    ).toEqual({ kind: "url", url: "https://www.example.com", target: "new" });
    expect(await am.resolve({ type: "ir.actions.act_window_close" })).toEqual({
      kind: "close",
      infos: undefined,
    });
    expect(await am.resolve(false)).toEqual({ kind: "none" });
  });
});
