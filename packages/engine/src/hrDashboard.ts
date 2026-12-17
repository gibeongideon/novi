/**
 * The HR dashboard (P6.9.1, D-104), headless: each figure is the number of records Odoo's own
 * screen shows for it: the action's domain, the Odoo search filters named (Odoo's "Waiting For Me"
 * for time off and allocations, "Submitted" for expenses) and, for absences, Odoo's `is_absent`,
 * counted with the same search (`loadSearchedView`) the list then opens with. A figure the user may
 * not read (no HR rights) is left out.
 */
import type { EvalContext, PyValue } from "@novi/odoo-expr";

import type { WindowAction } from "./actions.js";
import { loadSearchedView } from "./listView.js";
import type { Rpc } from "./model/observable.js";
import { EMPTY_SEARCH } from "./search.js";

export type HrFigureKey = "headcount" | "absent" | "timeOff" | "allocations" | "expenses";

export interface HrFigureSpec {
  key: HrFigureKey;
  /** Odoo's action (xml id) whose list shows the records. */
  action: string;
  /** Odoo's search filters (by name) applied. */
  filters: string[];
  /** A domain on top (with a facet), when Odoo has no filter for it. */
  domain: PyValue[];
}

export const HR_FIGURES: readonly HrFigureSpec[] = [
  { key: "headcount", action: "hr.open_view_employee_list_my", filters: [], domain: [] },
  { key: "absent", action: "hr.open_view_employee_list_my", filters: [], domain: [["is_absent", "=", true]] },
  {
    key: "timeOff",
    action: "hr_holidays.hr_leave_action_action_approve_department",
    filters: ["waiting_for_me_manager"],
    domain: [],
  },
  {
    key: "allocations",
    action: "hr_holidays.hr_leave_allocation_action_approve_department",
    filters: ["waiting_for_me_manager"],
    domain: [],
  },
  { key: "expenses", action: "hr_expense.hr_expense_actions_to_process", filters: ["submitted"], domain: [] },
];

export interface HrFigure extends HrFigureSpec {
  count: number;
}

/** Odoo's counts; `resolve` turns an xml id into its window action. */
export async function loadHrFigures(
  rpc: Rpc,
  resolve: (xmlId: string) => Promise<WindowAction | undefined>,
  base: EvalContext,
  label: (key: HrFigureKey) => string,
): Promise<HrFigure[]> {
  const figures = await Promise.all(
    HR_FIGURES.map(async (spec) => {
      try {
        const action = await resolve(spec.action);
        if (!action) return undefined;
        const custom = spec.domain.length ? [{ domain: spec.domain, label: label(spec.key) }] : [];
        const view = await loadSearchedView(rpc, action, base, "list", {
          ...EMPTY_SEARCH,
          filters: spec.filters,
          custom,
        });
        if (!view) return undefined;
        // a filter Odoo's search view doesn't have would silently count everything
        const names = new Set(view.search?.filterGroups.flat().map((f) => f.name));
        const missing = spec.filters.filter((f) => !names.has(f));
        if (missing.length) throw new Error(`${spec.action} has no search filter ${missing.join(", ")}`);
        const count = await rpc<number>(action.model, "search_count", {
          kwargs: { domain: view.domain, context: view.context },
        });
        return { ...spec, count };
      } catch (e) {
        if (e instanceof Error && e.message.includes("has no search filter")) throw e;
        return undefined; // the user may not read these records: the figure is left out
      }
    }),
  );
  return figures.filter((f): f is HrFigure => !!f);
}
