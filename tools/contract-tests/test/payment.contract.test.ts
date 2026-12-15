/**
 * P5.2 "Done when", live: payments through Odoo's own Register Payment wizard as NOVI's screens run
 * it (the invoice's Pay button, the list's batch) — partial then full, a batch of two invoices, a
 * write-off — and an outstanding credit added to an invoice and removed again with the payment
 * widget's own record methods (what the form runs for it). In Odoo 20 a payment from a journal
 * without an outstanding-payments account makes no entry: the invoice is "in payment" (its residual
 * stays until the bank line is reconciled, P5.3) and the wizard counts it, proposing what is left.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

type Flow = Awaited<ReturnType<typeof viewFlow>>;
const cents = (n: number) => Math.round(n * 100) / 100;

async function setup() {
  const t = await session("admin");
  const flow = await viewFlow(t);
  const company = ((await t.getSessionInfo()).user_companies as { current_company: number }).current_company;
  const mine = ["company_id", "in", [false, company]];
  const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
    kwargs: { domain: [["is_company", "=", true], mine], fields: ["display_name"], limit: 1 },
  });
  const [product] = await t.call<{ id: number; display_name: string }[]>("product.product", "search_read", {
    kwargs: { domain: [["sale_ok", "=", true], mine], fields: ["display_name"], limit: 1 },
  });
  const made: number[] = [];
  /** A posted customer invoice (or credit note) of `amount`, untaxed, through the form. */
  const post = async (amount: number, moveType = "out_invoice") => {
    const move = await OdooRecord.createWithDefaults(
      flow.rpc,
      await flow.form("account.move", false, { default_move_type: moveType }),
    );
    move.update({ partner_id: partner, invoice_date: new Date().toISOString().slice(0, 10) });
    await move.idle();
    const line = await move.list("invoice_line_ids").addWithDefaults();
    line.update({ product_id: product });
    await move.idle();
    line.update({ quantity: 1, price_unit: amount });
    line.list("tax_ids").replaceWith([]);
    await move.idle();
    expect(await move.save()).toBe(true);
    made.push(move.id!);
    await flow.am.executeButton(
      move,
      flow.button(move, (b) => b.name === "action_post"),
    );
    await move.reload();
    return move;
  };
  const state = async (id: number) =>
    (
      await t.call<[{ amount_residual: number; payment_state: string; amount_total: number }]>(
        "account.move",
        "read",
        {
          ids: [id],
          kwargs: { fields: ["amount_residual", "payment_state", "amount_total"] },
        },
      )
    )[0];
  /** What was paid on an invoice: its payments' amounts. */
  const paid = async (id: number) =>
    cents(
      (
        await t.call<{ amount: number }[]>("account.payment", "search_read", {
          kwargs: {
            domain: [
              ["invoice_ids", "in", [id]],
              ["state", "!=", "canceled"],
            ],
            fields: ["amount"],
          },
        })
      ).reduce((n, p) => n + p.amount, 0),
    );
  const cleanup = async () => {
    const payments = await t.call<number[]>("account.payment", "search", {
      kwargs: { domain: ["|", ["invoice_ids", "in", made], ["reconciled_invoice_ids", "in", made]] },
    });
    for (const p of payments) {
      await t.call("account.payment", "action_draft", { ids: [p] }).catch(() => undefined);
      await t.call("account.payment", "unlink", { ids: [p] }).catch(() => undefined);
    }
    for (const id of made) {
      await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
      await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
    }
  };
  return { t, flow, post, state, paid, cleanup };
}

/** Pay → Odoo's wizard (one invoice from its form, or several from the list), filled and confirmed. */
async function pay(
  flow: Flow,
  t: Awaited<ReturnType<typeof session>>,
  ids: number[],
  values: Record<string, unknown>,
  from?: OdooRecord,
) {
  const d = from
    ? await flow.am.executeButton(
        from,
        flow.button(from, (b) => b.name === "action_register_payment"),
      )
    : // the list's Pay on the selected invoices: the same method, on all of them
      await flow.am.resolve(await t.callButton("account.move", "action_register_payment", ids), {
        activeModel: "account.move",
        activeIds: ids,
      });
  const wizard = await flow.open(d);
  expect(wizard.config.model).toBe("account.payment.register");
  wizard.update(values);
  await wizard.idle();
  await flow.am.executeButton(
    wizard,
    flow.button(wizard, (b) => b.name === "action_create_payments"),
  );
  return wizard;
}

describe.runIf(odooUp)("P5.2 payments, live", () => {
  it("pays an invoice partly, then fully", { timeout: 90_000 }, async () => {
    const { t, flow, post, state, paid, cleanup } = await setup();
    try {
      const inv = await post(1000);
      await pay(flow, t, [inv.id!], { amount: 400 }, inv);
      expect((await state(inv.id!)).payment_state).toBe("in_payment");
      expect(await paid(inv.id!)).toBe(400);
      await inv.reload();
      const rest = await pay(flow, t, [inv.id!], {}, inv); // Odoo proposes what is left
      expect(cents(Number(rest.values.amount))).toBe(600);
      expect(await paid(inv.id!)).toBe(1000);
      expect((await state(inv.id!)).payment_state).toBe("in_payment");
    } finally {
      await cleanup();
    }
  });

  it(
    "pays two invoices in one batch, and closes a difference with a write-off",
    { timeout: 90_000 },
    async () => {
      const { t, flow, post, state, paid, cleanup } = await setup();
      try {
        const a = await post(300);
        const b = await post(200);
        await pay(flow, t, [a.id!, b.id!], { group_payment: true });
        expect(await paid(a.id!)).toBe(500); // one payment for both
        expect(await paid(b.id!)).toBe(500);
        for (const id of [a.id!, b.id!]) expect((await state(id)).payment_state).toBe("in_payment");

        const c = await post(500);
        const [writeoff] = await t.call<{ id: number; display_name: string }[]>(
          "account.account",
          "search_read",
          {
            kwargs: { domain: [["account_type", "=", "expense"]], fields: ["display_name"], limit: 1 },
          },
        );
        const w = await pay(
          flow,
          t,
          [c.id!],
          {
            amount: 490,
            payment_difference_handling: "reconcile",
            writeoff_account_id: writeoff,
            writeoff_label: "NOVI discount",
          },
          c,
        );
        expect(cents(Number(w.values.payment_difference))).toBe(10);
        expect(await paid(c.id!)).toBe(490);
        expect((await state(c.id!)).payment_state).toBe("in_payment");
      } finally {
        await cleanup();
      }
    },
  );

  it(
    "adds an outstanding credit to an invoice and removes it (payment widget)",
    { timeout: 90_000 },
    async () => {
      const { flow, post, state, cleanup } = await setup();
      try {
        await post(150, "out_refund"); // an open credit note: the partner's outstanding credit
        const inv = await post(400);
        type Info = { outstanding: boolean; content: { id: number; amount: number }[] };
        const credits = inv.values.invoice_outstanding_credits_debits_widget as Info;
        expect(credits.outstanding).toBe(true);
        const credit = credits.content.find((l) => cents(l.amount) === 150);
        expect(credit).toBeTruthy();
        await flow.am.callMethod(inv, "js_assign_outstanding_line", { line_id: credit!.id });
        expect(cents((await state(inv.id!)).amount_residual)).toBe(250);

        await inv.reload();
        const paid = inv.values.invoice_payments_widget as {
          content: { partial_id: number; amount: number }[];
        };
        const partial = paid.content.find((l) => cents(l.amount) === 150);
        await flow.am.callMethod(inv, "js_remove_outstanding_partial", { partial_id: partial!.partial_id });
        expect(cents((await state(inv.id!)).amount_residual)).toBe(400);
      } finally {
        await cleanup();
      }
    },
  );
});
