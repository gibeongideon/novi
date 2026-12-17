/** @novi/app-hr: Bespoke HR screens (L5), registered on import. */
import { registerOverride } from "@novi/views";

import { TimeOffBalances } from "./TimeOffBalances.js";

export const PACKAGE_NAME = "@novi/app-hr";

registerOverride({
  model: "hr.leave",
  view: "calendar",
  action: "hr_holidays.hr_leave_action_new_request",
  slot: "header",
  component: TimeOffBalances,
  reason:
    "Odoo's time-off dashboard above My Time Off is a JavaScript class (time_off_calendar_dashboard) over hr.employee.get_time_off_dashboard_data, not a view; NOVI shows the same balances in its own layout (D-97)",
  owner: "Product (P6.6)",
});

export { TimeOffBalances };
