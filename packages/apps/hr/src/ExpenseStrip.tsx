/**
 * Above "My Expenses" (P6.8.1, D-102), in NOVI's own layout (D-23): Odoo's three figures (to
 * submit, waiting approval, waiting reimbursement) and "Upload receipts", which makes one draft
 * expense per receipt (photo or PDF; on a phone the picker offers the camera) and reloads the list.
 */
import {
  type ExpenseFigure,
  expensesFromReceipts,
  loadExpenseSummary,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import { Button, Skeleton, StatTile, useT } from "@novi/ui";
import type { HeaderSlotProps } from "@novi/views";
import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function ExpenseStrip({ version, onAction, onError }: HeaderSlotProps) {
  const t = useT();
  const fmt = useFormat();
  const io = useFileTransport();
  const input = useRef<HTMLInputElement>(null);
  const [figures, setFigures] = useState<ExpenseFigure[] | undefined>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadExpenseSummary(io.rpc).then(setFigures, onError);
  }, [io, version, onError]);

  const upload = (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    expensesFromReceipts(io, files)
      .then(() => onAction({ type: "ir.actions.client", tag: "soft_reload" }), onError)
      .finally(() => setBusy(false));
  };

  return (
    <section aria-label={t("expense.summary")} className="flex flex-wrap items-stretch gap-3">
      {figures ? (
        figures.map((f) => (
          <StatTile key={f.state} label={f.label} value={fmt.monetary(f.amount, f.currencyId)} />
        ))
      ) : (
        <Skeleton className="h-16 w-full max-w-xl" />
      )}
      <div className="ms-auto flex items-center">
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
            upload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>
    </section>
  );
}
