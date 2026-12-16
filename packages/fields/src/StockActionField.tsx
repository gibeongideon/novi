/**
 * stock's `stock_action_field` (P6.4.1): a figure of the stock report (on hand, unit cost, total
 * value) that opens what it adds up — the arch names the action (`options.action_name`) and the
 * field's `context` says what to show (this product's quants, its valuation layers). Shown in
 * NOVI's number format; a zero is muted when `mute_empty` asks, and the link is off when the
 * `disabled` condition holds. Without a screen to run actions, it is the figure alone.
 */
import { safeEvaluate, truthy } from "@novi/odoo-expr";
import { cn } from "@novi/ui";

import type { FieldProps } from "./contract.js";
import { FallbackField } from "./FallbackField.js";
import { useRelationalActions } from "./relational.js";

export function StockActionField(props: FieldProps<number | false>) {
  const actions = useRelationalActions();
  const { options, value, values, fieldContext } = props;
  const action = options.action_name as string | undefined;
  const disabled =
    typeof options.disabled === "string" &&
    truthy(safeEvaluate(options.disabled, { ...values } as never, false));
  const figure = (
    <span className={cn(!!options.mute_empty && !value && "text-text-muted")}>
      <FallbackField {...props} />
    </span>
  );
  if (!action || !actions?.runAction || disabled) return figure;
  return (
    <button
      type="button"
      className="tabular-nums text-primary underline-offset-2 hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        actions.runAction!(action, { ...fieldContext });
      }}
    >
      {figure}
    </button>
  );
}
