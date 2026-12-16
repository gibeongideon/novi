/**
 * P6.5.1, live: Employees as NOVI loads them. The directory is Odoo's employee kanban (every
 * active employee). The org chart is Odoo's hierarchy view: its top is the employees without a
 * manager, a box unfolds into exactly its direct reports, and opened for an employee (the form's
 * org chart link) the chain from the top down to them is unfolded, then their own reports.
 * Read only.
 */
import {
  ActionManager,
  baseEvalContext,
  type HierarchyViewData,
  loadHierarchyView,
  loadKanbanView,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.5.1 employee directory and org chart, live", () => {
  it("lists employees and draws Odoo's reporting lines", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);
    const window = async (ref: string, context = {}) => {
      const d = await am.resolve(ref, { context });
      if (d.kind !== "window") throw new Error(d.kind);
      return d.action;
    };
    const employees = await t.call<{ id: number; parent_id: [number, string] | false }[]>(
      "hr.employee",
      "search_read",
      { kwargs: { domain: [], fields: ["parent_id"] } },
    );
    const reports = (id: number) =>
      employees.filter((e) => e.parent_id && e.parent_id[0] === id).map((e) => e.id);

    // the directory: Odoo's kanban of every employee
    const directory = (await loadKanbanView(rpc, await window("hr.open_view_employee_list_my"), base))!;
    expect((directory.list as RecordList).length).toBe(employees.length);

    // the org chart: the top is who has no manager; a box unfolds into its direct reports
    const chart = (await loadHierarchyView(
      rpc,
      await window("hr.action_hr_employee_org_chart"),
      base,
    )) as HierarchyViewData;
    expect(chart.schema).toMatchObject({
      viewType: "hierarchy",
      parentField: "parent_id",
      childField: "child_ids",
    });
    const tree = chart.hierarchy;
    const top = tree.levels[0]!.nodes;
    expect(top.map((n) => n.id).sort()).toEqual(
      employees
        .filter((e) => !e.parent_id)
        .map((e) => e.id)
        .sort(),
    );
    const manager = top.find((n) => n.children > 0)!;
    expect(manager, "someone at the top has reports").toBeTruthy();
    await tree.unfold(0, manager.id);
    expect(tree.levels[1]!.nodes.map((n) => n.id).sort()).toEqual(reports(manager.id).sort());
    expect(manager.children).toBe(reports(manager.id).length);
    for (const n of tree.levels[1]!.nodes) expect(n.children).toBe(reports(n.id).length);

    // opened for an employee two levels down: the chain to them is unfolded, then their reports
    const deep = employees.find((e) => {
      const boss = e.parent_id && employees.find((x) => x.id === (e.parent_id as [number, string])[0]);
      return boss && boss.parent_id;
    })!;
    expect(deep, "the demo has two management levels").toBeTruthy();
    const focused = (await loadHierarchyView(
      rpc,
      await window("hr.action_hr_employee_org_chart", { hierarchy_res_id: deep.id }),
      base,
    )) as HierarchyViewData;
    const levels = focused.hierarchy.levels;
    const at = levels.findIndex((l) => l.nodes.some((n) => n.id === deep.id));
    expect(at).toBeGreaterThanOrEqual(2);
    expect(levels[at]!.parentId).toBe((deep.parent_id as [number, string])[0]);
    expect(levels[at + 1]!.parentId).toBe(deep.id);
    expect(levels[at + 1]!.nodes.map((n) => n.id).sort()).toEqual(reports(deep.id).sort());
  });
});
