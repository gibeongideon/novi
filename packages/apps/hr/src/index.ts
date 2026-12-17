/** @novi/app-hr: Bespoke HR screens (L5), registered on import. */
import { registerOverride, registerPage } from "@novi/views";

import { CheckInOutPage, CheckInOutStrip } from "./CheckInOut.js";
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

registerOverride({
  model: "hr.attendance",
  view: "calendar",
  action: "hr_attendance.hr_attendance_my_action",
  slot: "header",
  component: CheckInOutStrip,
  reason:
    "Odoo's check in/out is a JavaScript systray widget over its check-in routes, not a view; NOVI shows it above My Attendances, over the same routes (D-100)",
  owner: "Product (P6.7)",
});

registerPage({
  name: "check-in",
  label: "attendance.title",
  apps: ["hr_attendance.menu_hr_attendance_root"],
  component: CheckInOutPage,
  reason:
    "A kiosk-friendly check in/out (P6.7.1): Odoo's kiosk is a public, token and PIN screen outside NOVI's endpoints; this is the signed-in user's own check-in with a large button (D-100)",
  owner: "Product (P6.7)",
});

export { CheckInOutPage, CheckInOutStrip };
