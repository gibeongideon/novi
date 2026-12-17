/**
 * P6.6.3, live: allocations and accruals as NOVI loads them. Odoo's accrual plan form parses with
 * its milestones as `accrual_levels`, its yes/no questions as `boolean_radio` labelled by the
 * arch's templates (never shown as content), its carry-over choice as radio options and its day
 * as a select. An accrual allocation shows in My Allocations, and Odoo's balance on a later day is
 * larger than today's (what the "Balance on" date shows). The test's plan and allocation are
 * deleted afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  loadFormView,
  loadListView,
  loadTimeOffSummary,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import type { FieldNode, FormNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

function* walk(nodes: FormNode[]): Generator<FormNode> {
  for (const n of nodes) {
    yield n;
    if (n.type === "notebook") yield* walk(n.pages);
    else if ("children" in n && Array.isArray(n.children)) yield* walk(n.children as FormNode[]);
  }
}

describe.runIf(odooUp)("P6.6.3 allocations and accruals, live", () => {
  it("shows a plan's milestones and an accrual's later balance", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);
    const window = async (ref: string) => {
      const d = await am.resolve(ref);
      if (d.kind !== "window") throw new Error(d.kind);
      return d.action;
    };
    const [employee] = await rpc<number[]>("hr.employee", "search", {
      kwargs: { domain: [["user_id", "=", info.uid]], limit: 1 },
    });
    // a type with an allocation, counted in days
    const [type] = await rpc<number[]>("hr.work.entry.type", "search", {
      kwargs: {
        domain: [
          ["requires_allocation", "=", true],
          ["request_unit", "=", "day"],
          ["time_off_selectable", "=", true],
        ],
        limit: 1,
      },
    });

    const [{ id: plan }] = await rpc<[{ id: number }]>("hr.leave.accrual.plan", "web_save", {
      ids: [],
      kwargs: {
        vals: {
          name: "NOVI accrual contract test",
          work_entry_type_id: type,
          level_ids: [[0, 0, { added_value: 1, added_value_type: "day", frequency: "monthly" }]],
        },
        specification: {},
      },
    });
    let allocation: number | undefined;
    try {
      // the plan's form, as NOVI parses it
      const form = await loadFormView(rpc, { model: "hr.leave.accrual.plan", resId: plan }, base);
      const fields = [...walk(form.schema.children)].filter((n): n is FieldNode => n.type === "field");
      const widget = (name: string) => fields.find((f) => f.name === name)?.widget;
      expect(widget("level_ids")).toBe("accrual_levels");
      expect(widget("carryover_date")).toBe("radio_followed_by_element");
      expect(widget("carryover_day")).toBe("day_selection");
      const carry = fields.find((f) => f.name === "can_be_carryover")!;
      expect(carry.widget).toBe("boolean_radio");
      expect(carry.options).toMatchObject({
        yes_label: expect.stringMatching(/carried over/i),
        no_label: expect.stringMatching(/lost/i),
      });
      const texts = [...walk(form.schema.children)]
        .filter((n): n is Extract<FormNode, { type: "text" }> => n.type === "text")
        .map((n) => n.text);
      expect(texts.join(" ")).not.toMatch(/carried over/i); // templates are labels, not content
      expect(form.record.list("level_ids").records).toHaveLength(1);

      // an accrual allocation on the plan, approved
      const [{ id }] = await rpc<[{ id: number }]>("hr.leave.allocation", "web_save", {
        ids: [],
        kwargs: {
          vals: {
            employee_id: employee,
            work_entry_type_id: type,
            accrual_plan_id: plan,
            date_from: "2026-12-01",
          },
          specification: {},
        },
      });
      allocation = id;
      const [{ state }] = await rpc<[{ state: string }]>("hr.leave.allocation", "read", {
        ids: [id],
        kwargs: { fields: ["state"] },
      });
      if (state !== "validate") await rpc("hr.leave.allocation", "action_approve", { ids: [id] });

      // My Allocations lists it
      const mine = (await loadListView(
        rpc,
        await window("hr_holidays.hr_leave_allocation_action_my"),
        base,
      ))!;
      expect((mine.list as RecordList).records.map((r) => r.id)).toContain(id);

      // the balance changes later; on a later day it is larger, as Odoo counts it
      const now = await loadTimeOffSummary(rpc, "2026-12-17");
      expect(now.changesLater).toBe(true);
      const later = await loadTimeOffSummary(rpc, "2027-06-30");
      const value = (s: typeof now) => s.balances.find((b) => b.typeId === type)?.value ?? 0;
      expect(value(later)).toBeGreaterThan(value(now));
    } finally {
      if (allocation) {
        await rpc("hr.leave.allocation", "action_refuse", { ids: [allocation] }).catch(() => undefined);
        await rpc("hr.leave.allocation", "unlink", { ids: [allocation] });
      }
      await rpc("hr.leave.accrual.plan", "unlink", { ids: [plan] });
    }
  });
});
