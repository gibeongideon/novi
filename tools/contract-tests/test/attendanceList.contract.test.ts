/**
 * P6.7.2, live (D-101): Odoo's attendance list as NOVI loads it. Grouped by employee (the
 * action's default), each group totals its hours with the field's own aggregator; Odoo 20's
 * `optional="hidden"` columns start hidden; a day longer than the schedule is split by Odoo's
 * time rule into worked hours and an overtime attendance, shown in italics (the list's
 * `decoration-it`) with the rule's overtime type. The test's attendances are deleted afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  GroupedList,
  loadListView,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import { safeEvaluate } from "@novi/odoo-expr";
import type { FieldNode, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.7.2 attendance list and overtime, live", () => {
  it("totals hours per employee and shows overtime", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const [me] = await rpc<{ id: number; name: string }[]>("hr.employee", "search_read", {
      kwargs: { domain: [["user_id", "=", info.uid]], fields: ["name"] },
    });
    // the rule's own time type: the demo company records check-ins with another "Work" type
    const [rule] = await rpc<{ condition_work_entry_type_ids: number[] }[]>("hr.time.rule", "search_read", {
      kwargs: {
        domain: [["calendar_source", "=", "employee"]],
        fields: ["condition_work_entry_type_ids"],
        limit: 1,
      },
    });
    // a 13-hour day, a week ago, against a 40 hours/week schedule
    const day = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const [{ id: made }] = await rpc<[{ id: number }]>("hr.attendance", "web_save", {
      ids: [],
      kwargs: {
        vals: {
          employee_id: me!.id,
          check_in: `${day} 06:00:00`,
          check_out: `${day} 19:00:00`,
          work_entry_type_id: rule!.condition_work_entry_type_ids[0],
        },
        specification: {},
      },
    });
    const split = () =>
      rpc<number[]>("hr.attendance", "search", {
        kwargs: { domain: ["|", ["id", "=", made], ["source_attendance_id", "=", made]] },
      });
    try {
      const am = new ActionManager(t, () => base);
      const d = await am.resolve("hr_attendance.hr_attendance_action");
      if (d.kind !== "window") throw new Error(d.kind);
      const data = (await loadListView(rpc, d.action, base))!;
      const schema = data.schema as ListSchema;
      const col = (n: string) => schema.columns.find((c) => (c as FieldNode).name === n) as FieldNode;
      expect(col("in_mode").optional).toBe("hide"); // Odoo 20 writes optional="hidden"
      expect(col("break_duration").optional).toBe("show");

      const groups = data.list as GroupedList;
      expect(groups).toBeInstanceOf(GroupedList);
      const mine = groups.groups.find((g) =>
        Array.isArray(g.value) ? g.value[0] === me!.id : g.value === me!.id,
      )!;
      expect(mine).toBeDefined();
      const rows = await rpc<{ worked_hours: number }[]>("hr.attendance", "search_read", {
        kwargs: { domain: [["employee_id", "=", me!.id]], fields: ["worked_hours"] },
      });
      const hours = rows.reduce((a, r) => a + r.worked_hours, 0);
      expect(mine.aggregates.worked_hours).toBeCloseTo(hours, 2);

      await groups.toggle(mine);
      const records = (mine.list as RecordList).records;
      const ids = await split();
      expect(ids.length).toBeGreaterThan(1); // Odoo split the day
      const shown = records.filter((r) => ids.includes(r.id!));
      expect(shown.map((r) => r.id).sort()).toEqual([...ids].sort());
      const italic = (r: (typeof shown)[number]) =>
        safeEvaluate(schema.decorations!.it!, r.evalContext(), false);
      const overtime = shown.filter(italic);
      expect(overtime.length).toBeGreaterThan(0);
      for (const r of overtime) {
        expect(r.values.time_rule_id).toBeTruthy();
        expect(r.values.work_entry_type_id).not.toEqual(
          shown.find((s) => s.id === made)!.values.work_entry_type_id,
        );
      }
      expect(italic(shown.find((s) => s.id === made)!)).toBe(false);
      const worked = shown.reduce((a, r) => a + Number(r.values.worked_hours), 0);
      expect(worked).toBeCloseTo(13, 1);
    } finally {
      await rpc("hr.attendance", "unlink", { ids: await split() });
    }
  });
});
