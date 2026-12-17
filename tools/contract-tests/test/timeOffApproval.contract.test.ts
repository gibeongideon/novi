/**
 * P6.6.2, live: the managers' time-off inbox ("All Time Off", waiting for me) as NOVI loads it.
 * An employee's request shows there; the list's Approve (on the selected rows, Odoo's header
 * button) validates it, and the employee's balance drops by its days, as Odoo reports it; a row's
 * Refuse (shown only where Odoo's `can_refuse` holds) refuses another, which leaves the balance as
 * it was. The test's requests are deleted afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  loadListView,
  loadTimeOffSummary,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import { safeEvaluate } from "@novi/odoo-expr";
import type { ButtonNode, FieldNode, ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.6.2 time-off approvals, live", () => {
  it("approve takes the days off the employee's balance; refuse doesn't", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);
    const d = await am.resolve("hr_holidays.hr_leave_action_action_approve_department");
    if (d.kind !== "window") throw new Error(d.kind);

    // an employee with an allocation of a type that needs approval (not the manager themselves)
    const [alloc] = await rpc<{ employee_id: [number, string]; work_entry_type_id: [number, string] }[]>(
      "hr.leave.allocation",
      "search_read",
      {
        kwargs: {
          domain: [
            ["state", "=", "validate"],
            ["employee_id.user_id", "!=", info.uid],
            ["work_entry_type_id.requires_allocation", "=", true],
            ["work_entry_type_id.leave_validation_type", "!=", "no_validation"],
            ["date_to", ">=", "2026-12-31"],
          ],
          fields: ["employee_id", "work_entry_type_id"],
          limit: 1,
        },
      },
    );
    expect(alloc).toBeDefined();
    const employee = alloc!.employee_id[0];
    const type = alloc!.work_entry_type_id[0];
    const balance = async () =>
      (await loadTimeOffSummary(rpc, "2026-12-16", { employee_id: employee })).balances.find(
        (b) => b.typeId === type,
      )!.value;
    const request = async (from: string, to: string) => {
      const [row] = await rpc<{ id: number; number_of_days: number }[]>("hr.leave", "web_save", {
        ids: [],
        kwargs: {
          vals: {
            employee_id: employee,
            work_entry_type_id: type,
            request_date_from: from,
            request_date_to: to,
          },
          specification: { number_of_days: {} },
        },
      });
      // a request an officer files for someone is approved at once: Odoo's "back to approval"
      // puts it where the employee's own request would be, waiting for the manager
      await rpc("hr.leave", "action_back_to_approval", { ids: [row!.id] });
      const [{ state }] = await rpc<[{ state: string }]>("hr.leave", "read", {
        ids: [row!.id],
        kwargs: { fields: ["state"] },
      });
      expect(state).toBe("confirm");
      return row!;
    };

    const before = await balance();
    const made: number[] = [];
    try {
      const approved = await request("2026-12-21", "2026-12-22");
      const refused = await request("2026-12-28", "2026-12-28");
      made.push(approved.id, refused.id);
      expect(await balance()).toBe(before - approved.number_of_days - refused.number_of_days); // asked for

      // the inbox shows both, waiting for this manager
      const data = (await loadListView(rpc, d.action, base))!;
      const list = data.list as RecordList;
      const ids = list.records.map((r) => r.id);
      expect(ids).toEqual(expect.arrayContaining(made));
      const schema = data.schema as ListSchema;

      // Approve on the selected row: Odoo's header button
      const approve = schema.headerButtons.find((b) => b.name === "action_approve")!;
      expect(approve.string).toBe("Approve");
      await am.executeSelectionButton(d.action.model, [approved.id], approve, d.action.context);
      const [state] = await rpc<{ state: string }[]>("hr.leave", "read", {
        ids: [approved.id],
        kwargs: { fields: ["state"] },
      });
      expect(state!.state).toBe("validate");

      // Refuse on the other's row: shown where Odoo says it may be refused
      const row = list.records.find((r) => r.id === refused.id)!;
      const refuse = schema.columns.find(
        (c): c is ButtonNode =>
          c.type === "button" &&
          c.name === "action_refuse" &&
          !safeEvaluate(String(c.invisible), row.evalContext(), true),
      )!;
      expect(refuse).toBeDefined();
      expect(schema.columns.some((c) => (c as FieldNode).name === "can_refuse")).toBe(true);
      await am.executeButton(row, refuse);
      const [other] = await rpc<{ state: string }[]>("hr.leave", "read", {
        ids: [refused.id],
        kwargs: { fields: ["state"] },
      });
      expect(other!.state).toBe("refuse");

      // approved days are taken, refused ones are given back
      expect(await balance()).toBe(before - approved.number_of_days);
    } finally {
      if (made.length) await rpc("hr.leave", "unlink", { ids: made });
    }
    expect(await balance()).toBe(before);
  });
});
