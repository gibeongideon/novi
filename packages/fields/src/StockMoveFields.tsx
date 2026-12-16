/**
 * Inventory's operation-line widgets (P6.1.2), NOVI's look on Odoo's meaning:
 *  - `forecast_widget`: whether a move's demand will be met — Available, Expected on a date
 *    (late against the deadline or not), or Not available — from the line's own fields.
 *  - `description_picking_text`: the line's description, hidden when it only repeats the product.
 */
import { useFormat } from "@novi/engine";
import { Badge, useT } from "@novi/ui";

import type { FieldProps } from "./contract.js";
import { MultilineField } from "./TextField.js";

export function ForecastField({ value, context, owner }: FieldProps<number | false>) {
  const t = useT();
  const fmt = useFormat();
  const demand = Number(context.product_qty ?? 0);
  if (!owner?.id || demand <= 0) return null;
  const expected = typeof context.forecast_expected_date === "string" ? context.forecast_expected_date : "";
  const deadline = typeof context.date_deadline === "string" ? context.date_deadline : "";
  const met = Number(value || 0) >= demand;
  if (met && !expected) return <Badge tone="success">{t("stock.available")}</Badge>;
  if (!met) return <Badge tone="danger">{t("stock.notAvailable")}</Badge>;
  return (
    <Badge tone={deadline && expected > deadline ? "danger" : "warning"}>
      {t("stock.expected", { date: fmt.date(expected) })}
    </Badge>
  );
}

export function DescriptionPickingField(props: FieldProps<string | false>) {
  const product = props.values?.product_id as { display_name?: string } | false | undefined;
  const repeats = !!product && String(props.value || "").trim() === product.display_name;
  if (props.mode === "read" || props.readonly) {
    const text = repeats ? "" : String(props.value || "").trim();
    return text ? <span className="whitespace-pre-line text-text-muted">{text}</span> : null;
  }
  return <MultilineField {...props} />;
}
