/**
 * P6.8.2, live (D-103): an expense from submission to payment, as NOVI's screens run it. Odoo 20
 * has no expense reports: each expense is submitted and approved (NOVI's list buttons on the
 * selection, or the form's own buttons); approval makes its journal entry (a draft purchase
 * receipt), whose own Confirm posts it and Register Payment pays the employee, after which the
 * expense is in payment. Refusing asks Odoo's reason wizard. The payment, entry and expenses are
 * removed afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  expenseSelectionSteps,
  loadFormView,
  type Rpc,
  runExpenseStep,
} from "@novi/engine";
import type { ButtonNode, FormNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

function* walk(nodes: FormNode[]): Generator<FormNode> {
  for (const n of nodes) {
    yield n;
    if (n.type === "notebook") yield* walk(n.pages);
    else if ("children" in n && Array.isArray(n.children)) yield* walk(n.children as FormNode[]);
  }
}

describe.runIf(odooUp)("P6.8.2 expense flow, live", () => {
  it(
    "submits, approves, posts and pays an expense; refusal asks a reason",
    { timeout: 180_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const info = await t.getSessionInfo();
      const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
      const am = new ActionManager(t, () => base);
      const [hr] = await rpc<number[]>("res.users", "search", { kwargs: { domain: [["login", "=", "hr"]] } });
      const [meals] = await rpc<number[]>("product.product", "search", {
        kwargs: { domain: [["can_be_expensed", "=", true]], limit: 1 },
      });
      // an approver other than the user, so submitting waits for approval instead of approving itself
      const make = async (name: string, amount: number) => {
        const [{ id }] = await rpc<[{ id: number }]>("hr.expense", "web_save", {
          ids: [],
          kwargs: { vals: { name, product_id: meals, total_amount_currency: amount }, specification: {} },
        });
        // the approver is computed from the employee on creation: set after it
        await rpc("hr.expense", "write", { ids: [id], kwargs: { vals: { manager_id: hr } } });
        return id;
      };
      const a = await make("NOVI flow test A", 40);
      // another amount: two alike would make Odoo ask whether they are duplicates
      const b = await make("NOVI flow test B", 25);
      const state = async (id: number) =>
        (
          await rpc<{ state: string }[]>("hr.expense", "read", { ids: [id], kwargs: { fields: ["state"] } })
        )[0]!.state;
      let move: number | undefined;
      let payments: number[] = [];
      try {
        // the list's selection: drafts → Submit
        expect(await expenseSelectionSteps(rpc, [a, b])).toEqual({ submit: true, approve: false });
        expect(await runExpenseStep(rpc, "action_submit", [a, b])).toBeUndefined();
        expect([await state(a), await state(b)]).toEqual(["submitted", "submitted"]);
        // submitted, and the user may approve → Approve / Refuse
        expect(await expenseSelectionSteps(rpc, [a, b])).toEqual({ submit: false, approve: true });
        const refuse = await runExpenseStep(rpc, "action_refuse", [b]);
        expect(refuse).toMatchObject({
          type: "ir.actions.act_window",
          res_model: "hr.expense.refuse.wizard",
        });
        await runExpenseStep(rpc, "action_approve", [a]);
        expect(await state(a)).toBe("approved");

        // the form: the journal entry is the expense's own stat button
        const form = await loadFormView(rpc, { model: "hr.expense", resId: a }, base);
        const buttons = [...walk(form.schema.children)].filter((n): n is ButtonNode => n.type === "button");
        const open = buttons.find((x) => x.name === "action_open_account_move")!;
        expect(form.record.isInvisible(open)).toBe(false);
        const entry = await am.callMethod(form.record, "action_open_account_move");
        if (entry.kind !== "window") throw new Error(entry.kind);
        expect(entry.action.model).toBe("account.move");
        move = entry.action.resId!;

        // the entry's own buttons: Confirm, then Register Payment (Odoo's wizard)
        const moveForm = await loadFormView(rpc, { model: "account.move", resId: move }, base);
        const visible = (name: string) =>
          [...walk(moveForm.schema.children)].some(
            (n) => n.type === "button" && n.name === name && !moveForm.record.isInvisible(n),
          );
        expect(visible("action_post")).toBe(true);
        await am.callMethod(moveForm.record, "action_post");
        await moveForm.record.reload();
        expect(visible("action_register_payment")).toBe(true);
        expect(await state(a)).toBe("approved"); // posted, still to reimburse
        const pay = await am.callMethod(moveForm.record, "action_register_payment");
        if (pay.kind !== "window") throw new Error(pay.kind);
        const ctx = pay.action.context;
        const [{ id: wizard }] = await rpc<[{ id: number }]>("account.payment.register", "web_save", {
          ids: [],
          kwargs: { vals: {}, specification: {}, context: ctx },
        });
        await rpc("account.payment.register", "action_create_payments", {
          ids: [wizard],
          kwargs: { context: { ...ctx, dont_redirect_to_payments: true } },
        });
        expect(["in_payment", "paid"]).toContain(await state(a));
        const [m] = await rpc<{ matched_payment_ids: number[] }[]>("account.move", "read", {
          ids: [move],
          kwargs: { fields: ["matched_payment_ids"] },
        });
        payments = m!.matched_payment_ids;
        expect(payments.length).toBe(1);
      } finally {
        if (payments.length) {
          await rpc("account.payment", "action_draft", { ids: payments });
          await rpc("account.payment", "unlink", { ids: payments });
        }
        if (move) await rpc("account.move", "button_draft", { ids: [move] });
        for (const id of [a, b])
          if ((await state(id)) !== "draft") await rpc("hr.expense", "action_reset", { ids: [id] });
        await rpc("hr.expense", "unlink", { ids: [a, b] });
      }
      if (move)
        expect(
          await rpc<number>("account.move", "search_count", { kwargs: { domain: [["id", "=", move]] } }),
        ).toBe(0);
    },
  );
});
