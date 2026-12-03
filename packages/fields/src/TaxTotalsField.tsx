/**
 * `account-tax-totals-field` (sale, purchase, accounting documents): the totals block Odoo
 * computes (`tax_totals`): each subtotal ("Untaxed Amount"), its tax groups, then the total, in
 * the document's currency through the one formatter. NOVI never recomputes an amount (DRY:
 * Odoo is the source of every figure).
 */
import { useFormat } from "@novi/engine";
import { useT } from "@novi/ui";
import { Fragment } from "react";

import type { FieldProps } from "./contract.js";

interface TaxGroup {
  id: number;
  group_name: string;
  tax_amount_currency: number;
  display_base_amount_currency?: number;
}
interface Subtotal {
  name: string;
  base_amount_currency: number;
  tax_groups: TaxGroup[];
}
interface TaxTotals {
  currency_id: number;
  subtotals: Subtotal[];
  total_amount_currency: number;
  has_tax_groups?: boolean;
  same_tax_base?: boolean;
}

export function TaxTotalsField({ value }: FieldProps<TaxTotals | false>) {
  const fmt = useFormat();
  const t = useT();
  if (!value || typeof value !== "object" || !Array.isArray(value.subtotals)) return null;
  const money = (n: number) => fmt.monetary(n, value.currency_id);
  return (
    <dl className="ms-auto grid w-full max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
      {value.subtotals.map((s) => (
        <Fragment key={s.name}>
          <dt className="text-text-muted">{s.name}</dt>
          <dd className="text-end">{money(s.base_amount_currency)}</dd>
          {value.has_tax_groups !== false
            ? s.tax_groups.map((g) => (
                <Fragment key={g.id}>
                  <dt className="text-text-muted">
                    {g.group_name}
                    {!value.same_tax_base && g.display_base_amount_currency !== undefined
                      ? ` ${t("onAmount", { amount: money(g.display_base_amount_currency) })}`
                      : ""}
                  </dt>
                  <dd className="text-end">{money(g.tax_amount_currency)}</dd>
                </Fragment>
              ))
            : null}
        </Fragment>
      ))}
      <div className="col-span-2 flex justify-between gap-6 border-t border-border pt-2 text-base font-semibold">
        <dt>{t("total")}</dt>
        <dd>{money(value.total_amount_currency)}</dd>
      </div>
    </dl>
  );
}
