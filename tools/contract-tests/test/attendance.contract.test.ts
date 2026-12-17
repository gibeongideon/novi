/**
 * P6.7.1, live (D-100): check in and out through Odoo's own routes, as NOVI's strip and page do.
 * The state names the user's employee; checking in opens an attendance in Odoo, checking out
 * closes it, and today's hours and lines follow. The test's attendances are deleted afterwards.
 */
import { checkInOut, loadAttendance } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.7.1 check in/out, live", () => {
  it("checks the user in and out; Odoo holds the attendance", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const route = { route: <T>(p: string, b: Record<string, unknown>) => t.route<T>(p, b) };
    const before = await loadAttendance(route);
    expect(before.employee?.id).toBeGreaterThan(0);
    const known = new Set(
      await t.call<number[]>("hr.attendance", "search", {
        kwargs: { domain: [["employee_id", "=", before.employee!.id]] },
      }),
    );
    const created: number[] = [];
    try {
      // leave the user as found: start from checked out
      let s = before.checkedIn ? await checkInOut(route) : before;
      expect(s.checkedIn).toBe(false);

      s = await checkInOut(route);
      expect(s.checkedIn).toBe(true);
      expect(s.since).toBeTruthy();
      const open = s.today.find((l) => !l.checkOut);
      expect(open).toBeTruthy();
      if (!known.has(open!.id)) created.push(open!.id);
      const [row] = await t.call<{ check_out: string | false; employee_id: [number, string] }[]>(
        "hr.attendance",
        "read",
        { ids: [open!.id], kwargs: { fields: ["check_out", "employee_id"] } },
      );
      expect(row!.employee_id[0]).toBe(before.employee!.id);
      expect(row!.check_out).toBe(false);
      // started an hour ago, so today's hours show it
      const hourAgo = new Date(Date.now() - 3_600_000).toISOString().slice(0, 19).replace("T", " ");
      await t.call("hr.attendance", "write", { ids: [open!.id], kwargs: { vals: { check_in: hourAgo } } });

      s = await checkInOut(route);
      expect(s.checkedIn).toBe(false);
      const [closed] = await t.call<{ check_out: string | false }[]>("hr.attendance", "read", {
        ids: [open!.id],
        kwargs: { fields: ["check_out"] },
      });
      expect(closed!.check_out).toBeTruthy();
      expect(s.hoursToday).toBeGreaterThan(0.9);
      expect(s.today.find((l) => l.id === open!.id)?.checkOut).toBeTruthy();
    } finally {
      if (created.length) await t.call("hr.attendance", "unlink", { ids: created });
      if (before.checkedIn) await checkInOut(route);
    }
  });
});
