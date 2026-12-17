/**
 * Expenses (P6.8.1, D-102): Odoo's expense dashboard figures and expenses made from receipts, as
 * Odoo's "My Expenses" screen does. Receipts are uploaded unattached (`/web/binary/upload_attachment`,
 * model `hr.expense`, id 0) and `hr.expense.create_expense_from_attachments` makes one draft expense
 * per receipt, with the receipt as its main attachment (Odoo's digitisation fills it in when set up).
 */
import type { ExportTransport } from "./export.js";
import type { Rpc } from "./model/observable.js";

export interface ExpenseFigure {
  state: "draft" | "submitted" | "approved";
  /** Odoo's label: To Submit, Waiting Approval, Waiting Reimbursement. */
  label: string;
  amount: number;
  currencyId: number;
}

type RawDashboard = Record<ExpenseFigure["state"], { description: string; amount: number; currency: number }>;

/** The user's expenses to submit, waiting approval and waiting reimbursement (Odoo's figures). */
export async function loadExpenseSummary(rpc: Rpc): Promise<ExpenseFigure[]> {
  const raw = await rpc<RawDashboard>("hr.expense", "get_expense_dashboard", { kwargs: {} });
  return (["draft", "submitted", "approved"] as const).map((state) => ({
    state,
    label: raw[state].description,
    amount: raw[state].amount,
    currencyId: raw[state].currency,
  }));
}

/** One draft expense per receipt; their ids. */
export async function expensesFromReceipts(
  t: Pick<ExportTransport, "postForm"> & { rpc: Rpc },
  files: readonly File[],
): Promise<number[]> {
  const ids: number[] = [];
  for (const file of files) {
    const res = await t.postForm("/web/binary/upload_attachment", {
      ufile: file,
      model: "hr.expense",
      id: "0",
    });
    const body = (await res.json()) as { id: number }[] | { error: string };
    if (!Array.isArray(body)) throw new Error(body.error);
    ids.push(...body.map((a) => a.id));
  }
  if (!ids.length) return [];
  return t.rpc<number[]>("hr.expense", "create_expense_from_attachments", {
    kwargs: { attachment_ids: ids, view_type: "list" },
  });
}

/** What Odoo's expense lists offer on a selection (P6.8.2): Submit when every one is a draft;
 * Approve and Refuse when every one is submitted and the user may approve it. */
export interface ExpenseSelectionSteps {
  submit: boolean;
  approve: boolean;
}

export async function expenseSelectionSteps(
  rpc: Rpc,
  ids: readonly number[],
): Promise<ExpenseSelectionSteps> {
  if (!ids.length) return { submit: false, approve: false };
  const rows = await rpc<{ state: string; can_approve: boolean }[]>("hr.expense", "read", {
    ids: [...ids],
    kwargs: { fields: ["state", "can_approve"] },
  });
  return {
    submit: rows.every((r) => r.state === "draft"),
    approve: rows.every((r) => r.state === "submitted" && r.can_approve),
  };
}

/** Runs Odoo's step on the selected expenses; the action Odoo returns (the refusal reason, the
 * duplicates check), if any. */
export async function runExpenseStep(
  rpc: Rpc,
  step: "action_submit" | "action_approve" | "action_refuse",
  ids: readonly number[],
): Promise<Record<string, unknown> | undefined> {
  const res = await rpc<Record<string, unknown> | false | null>("hr.expense", step, {
    ids: [...ids],
    kwargs: step === "action_approve" ? { context: { validate_analytic: true } } : {},
  });
  return res && typeof res === "object" && "type" in res ? res : undefined;
}
