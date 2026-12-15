/**
 * Odoo's `payment` widget (P5.2.2): an invoice's payments ("Paid on …", each with Unreconcile) and,
 * when the partner has some, its outstanding credits or debits (each with Add, which reconciles it
 * with the invoice). Odoo computes the list (a Json field); the actions are Odoo's own record
 * methods, run by the form (`onCall`), which then reloads. NOVI's own layout (D-23).
 */
import { useFormat } from "@novi/engine";
import { Button, useT } from "@novi/ui";
import { Plus, Unlink } from "lucide-react";

import type { FieldProps } from "./contract.js";

interface Line {
  amount: number;
  currency_id: number;
  date?: string;
  journal_name?: string;
  ref?: string;
  move_name?: string;
  /** Outstanding: the journal item to reconcile. */
  id?: number;
  /** A payment: the partial reconciliation to undo. */
  partial_id?: number | false;
  is_exchange?: boolean;
  is_refund?: boolean;
}

interface Info {
  outstanding: boolean;
  title?: string;
  content: Line[];
}

export function PaymentField({ value, readonly, onCall }: FieldProps<Info | false>) {
  const t = useT();
  const fmt = useFormat();
  if (!value || !value.content?.length) return null;
  const lines = value.content.filter((l) => !l.is_exchange);
  return (
    <div className="grid gap-1 text-sm">
      {value.outstanding && value.title ? <p className="font-medium">{value.title}</p> : null}
      <ul className="grid gap-1">
        {lines.map((l, i) => (
          <li key={l.id || l.partial_id || i} className="flex flex-wrap items-center justify-end gap-2">
            <span className="me-auto text-text-muted">
              {value.outstanding
                ? [l.move_name || l.journal_name, l.ref, l.date && fmt.date(l.date)]
                    .filter(Boolean)
                    .join(" · ")
                : t(l.is_refund ? "payment.reversedOn" : "payment.paidOn", {
                    date: l.date ? fmt.date(l.date) : "",
                  })}
            </span>
            <span className="tabular-nums">{fmt.monetary(l.amount, l.currency_id)}</span>
            {onCall && !readonly && value.outstanding && l.id ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onCall("js_assign_outstanding_line", { line_id: l.id })}
              >
                <Plus aria-hidden />
                {t("payment.add")}
              </Button>
            ) : null}
            {onCall && !value.outstanding && l.partial_id ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("payment.unreconcile")}
                title={t("payment.unreconcile")}
                onClick={() => onCall("js_remove_outstanding_partial", { partial_id: l.partial_id })}
              >
                <Unlink aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
