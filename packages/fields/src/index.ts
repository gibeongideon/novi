/** @novi/fields: field widget contract, registry and widgets (L3). */
import { AccrualLevelsField } from "./AccrualLevelsField.js";
import { ActivityField } from "./ActivityField.js";
import { BinaryField } from "./BinaryField.js";
import { BooleanField, ConfirmToggleField, FavoriteField, ToggleField } from "./BooleanField.js";
import { ColorField, ColorIndexField } from "./ColorField.js";
import { DateField, DateRangeField } from "./DateField.js";
import { FallbackField } from "./FallbackField.js";
import { HtmlField } from "./HtmlField.js";
import { ImageField } from "./ImageField.js";
import { ForcedPlaceholderField, Many2OneAvatarField, Many2OneField } from "./Many2OneField.js";
import {
  CountedQuantityField,
  FloatTimeField,
  NumberField,
  PercentageField,
  TrimmedFloatField,
} from "./NumberField.js";
import { PaymentField } from "./PaymentField.js";
import { ProductLabelField } from "./ProductLabelField.js";
import { ProgressBarField } from "./ProgressBarField.js";
import { ReferenceField } from "./ReferenceField.js";
import { fieldRegistry } from "./registry.js";
import { RelativeDateField } from "./RelativeDateField.js";
import {
  BadgeField,
  BooleanRadioField,
  PriorityField,
  RadioField,
  SelectionField,
} from "./SelectionField.js";
import { ActivityExceptionField, AttachmentCountField, ReschedulingField } from "./StatusIconField.js";
import { StockActionField } from "./StockActionField.js";
import { DescriptionPickingField, ForecastField } from "./StockMoveFields.js";
import { CheckboxesField, TagsField } from "./TagsField.js";
import { TaxTotalsField } from "./TaxTotalsField.js";
import { EmailField, MultilineField, PhoneField, TextField, UrlField } from "./TextField.js";

export * from "./ActivityList.js";
export { colorHue } from "./ColorField.js";
export type * from "./contract.js";
export { localInputToUtc, utcToLocalInput } from "./DateField.js";
export { FallbackField } from "./FallbackField.js";
export * from "./files.js";
export { sanitizeHtml } from "./html.js";
export { parseFloatTime } from "./NumberField.js";
export * from "./registry.js";
export * from "./relational.js";

// each type's default widget, read and edit (P2.13.1–6, 9)
fieldRegistry
  .register({ types: ["char", "text"], component: TextField })
  .register({ types: ["integer", "float", "monetary"], component: NumberField })
  .register({ types: ["boolean"], component: BooleanField })
  .register({ types: ["selection"], component: SelectionField })
  .register({ types: ["date", "datetime"], component: DateField })
  .register({ types: ["many2one"], component: Many2OneField })
  .register({ types: ["image"], component: ImageField })
  .register({ types: ["binary"], component: BinaryField })
  .register({ types: ["html"], component: HtmlField })
  .register({ types: ["reference"], component: ReferenceField });

// named widgets: their own behaviour, or Odoo's names for what a type's widget already does
// (registered so the coverage scanner counts them as native)
fieldRegistry
  .register({ widget: "text", types: ["char"], component: MultilineField })
  .register({ widget: "email", types: ["char"], component: EmailField })
  .register({ widget: "phone", types: ["char"], component: PhoneField })
  .register({ widget: "url", types: ["char"], component: UrlField })
  .register({ widget: "percentage", types: ["integer", "float"], component: PercentageField })
  .register({ widget: "float_time", types: ["float"], component: FloatTimeField })
  .register({
    widget: "account_tax_repartition_line_factor_percent",
    types: ["float"],
    component: TrimmedFloatField,
  })
  .register({ widget: "boolean_toggle", types: ["boolean"], component: ToggleField })
  .register({ widget: "radio", types: ["selection"], component: RadioField })
  // the element Odoo moves next to an option (a custom date) is drawn by the form after the options
  .register({ widget: "radio_followed_by_element", types: ["selection"], component: RadioField })
  .register({ widget: "boolean_radio", types: ["boolean"], component: BooleanRadioField })
  // a day of the month: the field's own options (1–31) in a select
  .register({ widget: "day_selection", types: ["selection"], component: SelectionField })
  .register({ widget: "accrual_levels", types: ["one2many"], component: AccrualLevelsField })
  .register({ widget: "nb_attachment", types: ["integer"], component: AttachmentCountField })
  .register({ widget: "badge", types: ["selection", "many2one", "char"], component: BadgeField })
  .register({ widget: "priority", types: ["selection"], component: PriorityField })
  .register({ widget: "many2one_avatar", types: ["many2one"], component: Many2OneAvatarField })
  .register({ widget: "many2one_avatar_user", types: ["many2one"], component: Many2OneAvatarField })
  .register({ widget: "many2one_avatar_employee", types: ["many2one"], component: Many2OneAvatarField })
  .register({ widget: "many2many_tags", types: ["many2many", "one2many"], component: TagsField })
  .register({ widget: "daterange", types: ["date", "datetime"], component: DateRangeField })
  .register({ widget: "many2many_checkboxes", types: ["many2many"], component: CheckboxesField })
  .register({ widget: "image", types: ["binary", "image"], component: ImageField })
  .register({ widget: "contact_image", types: ["binary", "image"], component: ImageField })
  .register({ widget: "background_image", types: ["binary", "image"], component: ImageField })
  .register({ widget: "image_with_media_dialog", types: ["binary", "image"], component: ImageField })
  .register({ widget: "monetary", types: ["float", "monetary", "integer"], component: NumberField })
  .register({ widget: "float", types: ["float"], component: NumberField })
  .register({ widget: "counted_quantity_widget", types: ["float"], component: CountedQuantityField })
  .register({ widget: "stock.max_qty_to_order", types: ["float"], component: NumberField })
  .register({
    widget: "stock_action_field",
    types: ["float", "monetary", "integer"],
    component: StockActionField,
  })
  .register({ widget: "stock.forced_placeholder", types: ["many2one"], component: ForcedPlaceholderField })
  .register({ widget: "upgrade_boolean", types: ["boolean"], component: BooleanField })
  .register({ widget: "res_partner_many2one", types: ["many2one"], component: Many2OneField })
  .register({ widget: "many2one_bank", types: ["many2one"], component: Many2OneField })
  .register({ widget: "many2many_tax_tags", types: ["many2many"], component: TagsField })
  .register({ widget: "many2many_avatar_user", types: ["many2many"], component: TagsField })
  .register({ widget: "account-tax-totals-field", types: ["json"], component: TaxTotalsField })
  .register({ widget: "progressbar", types: ["integer", "float"], component: ProgressBarField })
  .register({ widget: "color", types: ["char"], component: ColorField })
  .register({ widget: "color_picker", types: ["integer"], component: ColorIndexField })
  .register({ widget: "kanban_activity", types: ["one2many"], component: ActivityField })
  .register({ widget: "list_activity", types: ["one2many"], component: ActivityField })
  .register({ widget: "payment", types: ["json", "binary", "char"], component: PaymentField })
  .register({ widget: "sol_label_text", types: ["text"], component: ProductLabelField })
  .register({ widget: "boolean_checkbox", types: ["boolean"], component: BooleanField })
  .register({ widget: "boolean_favorite", types: ["boolean"], component: FavoriteField, noLabel: true })
  .register({ widget: "confirm_boolean", types: ["boolean"], component: ConfirmToggleField })
  .register({ widget: "many2one_uom", types: ["many2one"], component: Many2OneField })
  .register({ widget: "many2many_tags_color_dot", types: ["many2many"], component: TagsField })
  .register({ widget: "relative_date", types: ["date", "datetime"], component: RelativeDateField })
  .register({
    widget: "activity_exception",
    types: ["selection"],
    component: ActivityExceptionField,
    noLabel: true,
  })
  .register({ widget: "forecast_widget", types: ["float"], component: ForecastField, noLabel: true })
  .register({
    widget: "description_picking_text",
    types: ["text", "char"],
    component: DescriptionPickingField,
  })
  .register({
    widget: "stock_rescheduling_popover",
    types: ["char"],
    component: ReschedulingField,
    noLabel: true,
  });

// any field renders, even before its own widget exists (P2.13.11)
fieldRegistry.setFallback(FallbackField);
