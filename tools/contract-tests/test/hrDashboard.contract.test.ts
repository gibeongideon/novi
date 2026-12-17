/**
 * P6.9.1, live (D-104): the HR dashboard's numbers are Odoo's. Each figure equals the length of
 * the list its tile opens (Odoo's action, Odoo's named filters, the absence domain), and follows
 * Odoo's data: an approved day off today adds one absent employee; a request back to approval adds
 * one time-off request waiting for the manager. A user without HR rights gets no figures, and no
 * error. The test's requests are deleted afterwards.
 */
import {
  ActionManager,
  baseEvalContext,
  EMPTY_SEARCH,
  type HrFigure,
  loadHrFigures,
  loadListView,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function figuresOf(login: string) {
  const t = await session(login);
  const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
  const info = await t.getSessionInfo();
  const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
  const am = new ActionManager(t, () => base);
  const resolve = async (xmlId: string) => {
    const d = await am.resolve(xmlId);
    return d.kind === "window" ? d.action : undefined;
  };
  const load = () => loadHrFigures(rpc, resolve, base, (k) => k);
  /** The list the tile opens: the same action, filters and domain facet. */
  const listed = async (f: HrFigure) => {
    const action = (await resolve(f.action))!;
    const custom = f.domain.length ? [{ domain: f.domain, label: f.key }] : [];
    const data = (await loadListView(rpc, action, base, { ...EMPTY_SEARCH, filters: f.filters, custom }))!;
    return (data.list as RecordList).length;
  };
  return { rpc, info, load, listed };
}

describe.runIf(odooUp)("P6.9.1 HR dashboard, live", () => {
  it("counts what each screen lists, and follows Odoo's data", { timeout: 180_000 }, async () => {
    const { rpc, info, load, listed } = await figuresOf("admin");
    const before = await load();
    expect(before.map((f) => f.key)).toEqual(["headcount", "absent", "timeOff", "allocations", "expenses"]);
    for (const f of before) expect(f.count).toBe(await listed(f));
    const count = (k: string, fs: HrFigure[]) => fs.find((f) => f.key === k)!.count;
    expect(count("headcount", before)).toBe(
      await rpc<number>("hr.employee", "search_count", { kwargs: { domain: [] } }),
    );

    // an employee (not the user) with a time type that needs approval and an allocation to take it from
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
    const request = async (from: string, to: string) =>
      (
        await rpc<[{ id: number }]>("hr.leave", "web_save", {
          ids: [],
          kwargs: {
            vals: {
              employee_id: alloc!.employee_id[0],
              work_entry_type_id: alloc!.work_entry_type_id[0],
              request_date_from: from,
              request_date_to: to,
            },
            specification: {},
          },
        })
      )[0].id;
    const made: number[] = [];
    try {
      // filed by an officer, it is approved at once: the employee is absent today
      made.push(await request(today(), today()));
      // put back to approval, it waits for the manager
      const waiting = await request("2026-12-28", "2026-12-28");
      made.push(waiting);
      await rpc("hr.leave", "action_back_to_approval", { ids: [waiting] });

      const after = await load();
      for (const f of after) expect(f.count).toBe(await listed(f));
      expect(count("absent", after)).toBe(count("absent", before) + 1);
      expect(count("absent", after)).toBe(
        await rpc<number>("hr.employee", "search_count", { kwargs: { domain: [["is_absent", "=", true]] } }),
      );
      expect(count("timeOff", after)).toBe(count("timeOff", before) + 1);
    } finally {
      if (made.length) await rpc("hr.leave", "unlink", { ids: made });
    }
    expect((await load()).map((f) => f.count)).toEqual(before.map((f) => f.count));

    // no HR rights: no figures, no error
    const plain = await figuresOf("restricted");
    expect((await plain.load()).map((f) => f.key)).not.toContain("timeOff");
  });
});
