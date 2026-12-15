/** @novi/app-sales: Bespoke Sales screens (L5), registered on import. */
import { registerPage } from "@novi/views";

import { SalesDashboard } from "./SalesDashboard.js";

export const PACKAGE_NAME = "@novi/app-sales";

registerPage({
  name: "sales-overview",
  label: "dashboard.title",
  apps: ["sale.sale_menu_root", "crm.crm_menu_root"],
  component: SalesDashboard,
  reason:
    "Odoo has no view for KPIs across sales and CRM; its dashboards are spreadsheets in Odoo's look (D-66)",
  owner: "Product (P4.6)",
});

export { SalesDashboard };
