/** @novi/app-inventory: Inventory screens NOVI adds to Odoo's (registered overrides). */
import { registerClientAction, registerOverride } from "@novi/views";

import { Forecast } from "./Forecast.js";
import { OperationsOverview } from "./OperationsOverview.js";
import { ScanBox } from "./ScanBox.js";

export const PACKAGE_NAME = "@novi/app-inventory";

registerOverride({
  model: "stock.picking",
  view: "form",
  slot: "move_ids",
  component: ScanBox,
  reason:
    "Odoo's barcode screen is its own JavaScript app; a scan box above the transfer's operations lets warehouse staff scan on NOVI's form (P6.1.4, D-88)",
  owner: "Inventory pilot (P6.1.4)",
});

registerClientAction({
  tag: "stock_forecasted",
  component: Forecast,
  reason:
    "Odoo's Forecasted report is a JavaScript screen over stock.forecasted_product_*.get_report_values, not a view; NOVI shows the same lines and totals (P6.2.2, D-90)",
  owner: "Inventory pilot (P6.2.2)",
});

export { Forecast };

registerOverride({
  model: "stock.picking.type",
  view: "kanban",
  action: "stock.stock_picking_type_action",
  component: OperationsOverview,
  reason:
    "Odoo's inventory overview is a QWeb card per operation type with labels chosen per kind; NOVI shows the same counts in its own card, each running the operation type's own Odoo method (P6.4.1, D-93)",
  owner: "Inventory pilot (P6.4.1)",
});
