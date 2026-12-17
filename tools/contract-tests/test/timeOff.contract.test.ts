/**
 * P6.6.1, live: "My Time Off" as NOVI loads it. The calendar reads the user's requests on their
 * days (Odoo's range search on the request's own hours, in the browser's time zone), with Odoo's
 * days off and the time types as filters. A request created on a clicked day starts with that day
 * (Odoo's defaults) and takes its days off the balance Odoo reports; moving it moves its days.
 * The request is deleted afterwards and the balance is back where it was.
 */
import {
  ActionManager,
  baseEvalContext,
  dayKey,
  loadCalendarView,
  loadFormView,
  loadTimeOffSummary,
  type Rpc,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P6.6.1 my time off, live", () => {
  it(
    "shows the requests, and a request on a clicked day takes its days off the balance",
    { timeout: 120_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const info = await t.getSessionInfo();
      const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
      const am = new ActionManager(t, () => base);
      const d = await am.resolve("hr_holidays.hr_leave_action_new_request");
      if (d.kind !== "window") throw new Error(d.kind);

      const data = (await loadCalendarView(rpc, d.action, base))!;
      const cal = data.calendar;
      expect(data.schema).toMatchObject({
        viewType: "calendar",
        dateStart: "request_date_hour_from",
        dateStop: "request_date_hour_to",
        mode: "year",
        color: "color",
        filters: ["work_entry_type_id"],
      });
      expect(cal.scale).toBe("year");

      // November: the user's requests that meet the shown weeks, each on its own days
      await cal.show("month", new Date(2026, 10, 1));
      const { start, end } = cal.range;
      const odoo = await rpc<number[]>("hr.leave", "search", {
        kwargs: {
          domain: [
            ["user_id", "=", info.uid],
            ["request_date_from", "<=", dayKey(end)],
            ["request_date_to", ">=", dayKey(start)],
          ],
        },
      });
      expect(cal.events.map((e) => e.id).sort()).toEqual([...odoo].sort());
      const rows = await rpc<{ id: number; request_date_from: string; request_date_to: string }[]>(
        "hr.leave",
        "read",
        { ids: odoo, kwargs: { fields: ["request_date_from", "request_date_to"] } },
      );
      for (const r of rows) {
        const days = cal.days(cal.events.find((e) => e.id === r.id)!);
        expect([days[0], days.at(-1)]).toEqual([r.request_date_from, r.request_date_to]);
      }
      expect(cal.unusualDays.size).toBeGreaterThan(0); // weekends at least
      expect(cal.filters[0]!.values.length).toBeGreaterThan(0);

      // a request on a clicked working day, of a type with an allocation
      const before = await loadTimeOffSummary(rpc, "2026-12-16");
      const typed = before.balances.find((b) => b.requiresAllocation && b.value >= 2 && b.unit === "day")!;
      expect(typed).toBeDefined();
      const day = new Date(2026, 11, 22); // a Tuesday
      const form = await loadFormView(
        rpc,
        {
          model: "hr.leave",
          viewId: data.schema.formViewId,
          context: cal.createContext(day),
        },
        base,
      );
      expect(form.record.values.request_date_from).toBe("2026-12-22");
      // the user picks the time type in the form
      form.record.update({ work_entry_type_id: { id: typed.typeId, display_name: typed.name } });
      await form.record.idle();
      expect(form.record.values.request_date_from).toBe("2026-12-22");
      expect(await form.record.save()).toBe(true);
      const id = form.record.id!;
      try {
        const after = await loadTimeOffSummary(rpc, "2026-12-16");
        expect(after.balances.find((b) => b.typeId === typed.typeId)!.value).toBe(typed.value - 1);

        // it shows on its day, and dragging it to the next day moves it there
        await cal.show("month", day);
        const event = cal.events.find((e) => e.id === id)!;
        expect(cal.days(event)).toEqual(["2026-12-22"]);
        expect(await cal.move(event, new Date(2026, 11, 23))).toBe(true);
        const [moved] = await rpc<{ request_date_from: string; request_date_to: string }[]>(
          "hr.leave",
          "read",
          {
            ids: [id],
            kwargs: { fields: ["request_date_from", "request_date_to"] },
          },
        );
        expect(moved).toMatchObject({ request_date_from: "2026-12-23", request_date_to: "2026-12-23" });
        expect(cal.days(cal.events.find((e) => e.id === id)!)).toEqual(["2026-12-23"]);
      } finally {
        await rpc("hr.leave", "unlink", { ids: [id] });
      }
      const restored = await loadTimeOffSummary(rpc, "2026-12-16");
      expect(restored.balances.find((b) => b.typeId === typed.typeId)!.value).toBe(typed.value);
    },
  );
});
