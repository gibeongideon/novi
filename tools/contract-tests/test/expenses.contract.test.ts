/**
 * P6.8.1, live (D-102): expense capture as NOVI does it. Above My Expenses, Odoo's figures, and
 * receipts uploaded unattached that Odoo turns into one draft expense each, the receipt as its main
 * attachment. On the expense form, Odoo's `attach_document` widget ("Attach Receipt"): the file is
 * added to the expense and Odoo's `attach_document` makes it the receipt, after which the form
 * offers Submit. The test's expenses (and their receipts) are deleted afterwards.
 */
import {
  baseEvalContext,
  expensesFromReceipts,
  loadExpenseSummary,
  loadFormView,
  type Rpc,
  uploadAttachment,
} from "@novi/engine";
import type { FormNode, WidgetNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

function* walk(nodes: FormNode[]): Generator<FormNode> {
  for (const n of nodes) {
    yield n;
    if (n.type === "notebook") yield* walk(n.pages);
    else if ("children" in n && Array.isArray(n.children)) yield* walk(n.children as FormNode[]);
  }
}

// a 1×1 PNG: a receipt photo as a phone would send it
const png = () =>
  new File(
    [
      Uint8Array.from(
        atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        ),
        (c) => c.charCodeAt(0),
      ),
    ],
    "receipt.png",
    { type: "image/png" },
  );

describe.runIf(odooUp)("P6.8.1 expense capture, live", () => {
  it("makes expenses from receipts and attaches a receipt on the form", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const made: number[] = [];
    try {
      const before = await loadExpenseSummary(rpc);
      expect(before.map((f) => f.state)).toEqual(["draft", "submitted", "approved"]);
      expect(before[0]!.label).toBe("To Submit");

      // My Expenses: two receipts → two draft expenses of the user's employee
      const ids = await expensesFromReceipts({ postForm: (p, f) => t.postForm(p, f), rpc }, [png(), png()]);
      made.push(...ids);
      expect(ids).toHaveLength(2);
      const rows = await rpc<
        {
          state: string;
          employee_id: [number, string];
          nb_attachment: number;
          message_main_attachment_id: [number, string] | false;
        }[]
      >("hr.expense", "read", {
        ids,
        kwargs: { fields: ["state", "employee_id", "nb_attachment", "message_main_attachment_id"] },
      });
      for (const r of rows) {
        expect(r.state).toBe("draft");
        expect(r.employee_id[1]).toBe(info.name);
        expect(r.nb_attachment).toBe(1);
        expect(r.message_main_attachment_id).toBeTruthy();
      }

      // the form: Attach Receipt is Odoo's attach_document widget, shown until there is a receipt
      const [{ id }] = await rpc<[{ id: number }]>("hr.expense", "web_save", {
        ids: [],
        kwargs: { vals: { name: "NOVI receipt test", total_amount_currency: 12.5 }, specification: {} },
      });
      made.push(id);
      const form = await loadFormView(rpc, { model: "hr.expense", resId: id }, base);
      const attach = [...walk(form.schema.children)].find(
        (n): n is WidgetNode => n.type === "widget" && n.name === "attach_document",
      )!;
      expect(attach.attrs).toMatchObject({ action: "attach_document", string: "Attach Receipt" });
      expect(form.record.isInvisible(attach)).toBe(false);

      const file = await uploadAttachment(t, "hr.expense", id, png());
      await rpc("hr.expense", "attach_document", { ids: [id], kwargs: { attachment_ids: [file.id] } });
      await form.record.reload();
      expect(form.record.values.nb_attachment).toBe(1);
      expect(form.record.isInvisible(attach)).toBe(true);
      const [main] = await rpc<{ message_main_attachment_id: [number, string] }[]>("hr.expense", "read", {
        ids: [id],
        kwargs: { fields: ["message_main_attachment_id"] },
      });
      expect(main!.message_main_attachment_id[0]).toBe(file.id);

      const after = await loadExpenseSummary(rpc);
      expect(after[0]!.amount).toBeCloseTo(before[0]!.amount + 12.5, 2);
    } finally {
      if (made.length) await rpc("hr.expense", "unlink", { ids: made });
    }
    const left = await rpc<number>("ir.attachment", "search_count", {
      kwargs: {
        domain: [
          ["res_model", "=", "hr.expense"],
          ["res_id", "in", made],
        ],
      },
    });
    expect(left).toBe(0);
  });
});
