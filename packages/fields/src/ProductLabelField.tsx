/**
 * Odoo 20's order-line label (`sol_label_text`): in a line list the cell is the product. It reads
 * as the label's first line (the product's name) and is edited by searching a saleable product,
 * which sets the line's `product_template_id` (Odoo's onchange fills price, taxes, description).
 * A new product can be created from the typed name, as in Odoo (no create restriction in its arch).
 * The description is the line's own `name` field beside it, as in Odoo.
 */
import { useT } from "@novi/ui";

import type { FieldProps } from "./contract.js";
import { Many2OneField } from "./Many2OneField.js";

const PRODUCT = "product_template_id";

export function ProductLabelField(props: FieldProps<string | false>) {
  const t = useT();
  const { value, context, mode, readonly, onChangeValues, invalid } = props;
  const product = String(value || "").split("\n")[0] ?? "";
  if (mode === "read" || readonly || !onChangeValues) return <span className="font-medium">{product}</span>;
  const id = context[PRODUCT];
  return (
    <Many2OneField
      {...props}
      name={PRODUCT}
      value={typeof id === "number" ? { id, display_name: product } : false}
      meta={{ type: "many2one", relation: "product.template", string: t("product") }}
      domain={[["sale_ok", "=", true]]}
      invalid={invalid}
      label={t("product")}
      onChange={(v) => onChangeValues({ [PRODUCT]: v })}
    />
  );
}
