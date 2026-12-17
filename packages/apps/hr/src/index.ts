/** @novi/app-hr: Bespoke HR screens (L5), registered on import. */
import { registerOverride, registerPage } from "@novi/views";

import { CheckInOutPage, CheckInOutStrip } from "./CheckInOut.js";
import { ExpenseActions, ExpenseStrip } from "./ExpenseStrip.js";
import { HrDashboard } from "./HrDashboard.js";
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

// Odoo's expense lists (list and cards, js_class hr_expense_tree / hr_expense_kanban): My Expenses
// with Odoo's figures; every other expense list with the upload and selection buttons only
const EXPENSE_REASON =
  "Odoo's expense lists add a dashboard, receipt upload and Submit/Approve/Refuse on the selection through JavaScript classes (hr_expense_tree / hr_expense_kanban), not the view; NOVI shows them in its own layout over the same methods (D-102, D-103)";
for (const view of ["list", "kanban"] as const) {
  registerOverride({
    model: "hr.expense",
    view,
    action: "hr_expense.hr_expense_actions_my_all",
    slot: "header",
    component: ExpenseStrip,
    reason: EXPENSE_REASON,
    owner: "Product (P6.8)",
  });
  registerOverride({
    model: "hr.expense",
    view,
    slot: "header",
    component: ExpenseActions,
    reason: EXPENSE_REASON,
    owner: "Product (P6.8)",
  });
}

export { ExpenseActions, ExpenseStrip };

registerPage({
  name: "hr-overview",
  label: "hrDashboard.title",
  apps: ["hr.menu_hr_root"],
  component: HrDashboard,
  reason:
    "Odoo has no view for HR figures across employees, time off and expenses (P6.9.1); each figure is Odoo's count for its own screen and opens it (D-104)",
  owner: "Product (P6.9)",
});

export { HrDashboard };
