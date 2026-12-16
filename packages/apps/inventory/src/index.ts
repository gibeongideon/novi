/** @novi/app-inventory: Inventory screens NOVI adds to Odoo's (registered overrides). */
import { registerOverride } from "@novi/views";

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
