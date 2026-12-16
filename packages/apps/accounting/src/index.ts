/** @novi/app-accounting: Bespoke Accounting screens (L5), registered on import. */
import { registerClientAction, registerOverride, registerPage } from "@novi/views";

import { AccountReport } from "./AccountReport.js";
import { BankReconciliation } from "./BankReconciliation.js";
import { JournalDashboard } from "./JournalDashboard.js";

export const PACKAGE_NAME = "@novi/app-accounting";

registerPage({
  name: "bank-reconciliation",
  label: "bank.title",
  apps: ["accountant.menu_accounting", "account.menu_finance"],
  component: BankReconciliation,
  reason:
    "Odoo's bank reconciliation is a bespoke JS screen, not a view NOVI can render from metadata; this page drives Odoo's own statement-line methods (D-73)",
  owner: "Product (P5.3)",
});

export { BankReconciliation };

registerClientAction({
  tag: "account_report",
  component: AccountReport,
  reason:
    "Odoo's accounting reports are a JavaScript screen over account.report's methods, not a view; NOVI renders any of them from those methods (D-74)",
  owner: "Product (P5.4)",
});

export { AccountReport };

registerOverride({
  model: "account.journal",
  view: "kanban",
  action: "account.open_account_journal_dashboard_kanban",
  component: JournalDashboard,
  reason:
    "Odoo's accounting dashboard is a kanban of JSON figures drawn by its own templates; NOVI shows the same figures and KPIs in its own layout (D-81)",
  owner: "Product (P5.7)",
});

export { JournalDashboard };
