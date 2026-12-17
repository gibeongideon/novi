/**
 * Above Odoo's expense lists (P6.8.1–P6.8.2, D-102–D-103), in NOVI's own layout (D-23), what
 * Odoo's JavaScript list classes (`hr_expense_tree`, `hr_expense_kanban`) add to the view:
 *  - on My Expenses, Odoo's three figures (to submit, waiting approval, waiting reimbursement);
 *  - on every expense list, "Upload receipts" (one draft expense per photo or PDF; on a phone the
 *    picker offers the camera) and, for the selected expenses, Submit, or Approve and Refuse,
 *    as Odoo offers them.
 * Posting and paying are the expense's journal entry's own buttons (Odoo's accounting screens).
 */
import {
  type ExpenseFigure,
  type ExpenseSelectionSteps,
  expenseSelectionSteps,
  expensesFromReceipts,
  loadExpenseSummary,
  runExpenseStep,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import { Button, Skeleton, StatTile, useT } from "@novi/ui";
import type { HeaderSlotProps } from "@novi/views";
import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const RELOAD = { type: "ir.actions.client", tag: "soft_reload" };

function ExpenseButtons({ selected, onAction, onError }: Omit<HeaderSlotProps, "action" | "version">) {
  const t = useT();
  const io = useFileTransport();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<ExpenseSelectionSteps>({ submit: false, approve: false });
  const key = selected.join(",");
  useEffect(() => {
    expenseSelectionSteps(io.rpc, key ? key.split(",").map(Number) : []).then(setSteps, onError);
  }, [io, key, onError]);

  const run = (work: () => Promise<Record<string, unknown> | undefined | number[]>) => {
    setBusy(true);
    work()
      .then((res) => onAction(res && !Array.isArray(res) ? res : RELOAD), onError)
      .finally(() => setBusy(false));
  };
  const step = (name: "action_submit" | "action_approve" | "action_refuse") => () =>
    run(() => runExpenseStep(io.rpc, name, selected));

  return (
    <div className="ms-auto flex flex-wrap items-center gap-2">
      {steps.submit ? (
        <Button variant="secondary" disabled={busy} onClick={step("action_submit")}>
          {t("expense.submit")}
        </Button>
      ) : null}
      {steps.approve ? (
        <>
          <Button variant="secondary" disabled={busy} onClick={step("action_approve")}>
            {t("expense.approve")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={step("action_refuse")}>
            {t("expense.refuse")}
          </Button>
        </>
      ) : null}
      <Button variant="primary" loading={busy} onClick={() => input.current?.click()}>
        <Upload className="size-4" aria-hidden />
        {t("expense.upload")}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) run(() => expensesFromReceipts(io, files));
        }}
      />
    </div>
  );
}

/** My Expenses: Odoo's figures, then the buttons. */
export function ExpenseStrip({ version, selected, onAction, onError }: HeaderSlotProps) {
  const t = useT();
  const fmt = useFormat();
  const io = useFileTransport();
  const [figures, setFigures] = useState<ExpenseFigure[] | undefined>();
  useEffect(() => {
    loadExpenseSummary(io.rpc).then(setFigures, onError);
  }, [io, version, onError]);

  return (
    <section aria-label={t("expense.summary")} className="flex flex-wrap items-stretch gap-3">
      {figures ? (
        figures.map((f) => (
          <StatTile key={f.state} label={f.label} value={fmt.monetary(f.amount, f.currencyId)} />
        ))
      ) : (
        <Skeleton className="h-16 w-full max-w-xl" />
      )}
      <ExpenseButtons selected={selected} onAction={onAction} onError={onError} />
    </section>
  );
}

/** Every other expense list (to approve, to pay…): the buttons only. */
export function ExpenseActions({ selected, onAction, onError }: HeaderSlotProps) {
  return (
    <div className="flex">
      <ExpenseButtons selected={selected} onAction={onAction} onError={onError} />
    </div>
  );
}
