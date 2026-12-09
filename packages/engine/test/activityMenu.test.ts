/**
 * "My activities" (P3.4.3): Odoo's systray counts read from `/mail/store`, a group opened as Odoo's
 * menu opens it, and an action without an id kept for the URL (it survives a reload of the tab).
 */
import { describe, expect, it } from "vitest";

import {
  ActionManager,
  type ActionTransport,
  activityGroupAction,
  isStashed,
  loadMyActivities,
  type RawAction,
} from "../src/index.js";

const base = () => ({ uid: 2, context: { lang: "en_US" } as never });

const store = {
  Store: {
    activityCounter: 3,
    activity_groups: [
      {
        type: "activity",
        name: "Task",
        model: "project.task",
        domain: [["project_id", "!=", false]],
        view_type: "list",
        overdue_count: 1,
        today_count: 0,
        planned_count: 2,
        activity_ids: [5],
      },
      {
        type: "activity",
        name: "Other Activities",
        model: "mail.activity",
        domain: [],
        view_type: "list",
        overdue_count: 2,
        activity_ids: [8, 9],
      },
    ],
  },
};

const other: RawAction = {
  type: "ir.actions.act_window",
  id: 77,
  name: "Other activities",
  res_model: "mail.activity",
  views: [[false, "list"]],
  domain: "[('id', 'in', context.get('active_ids'))]",
  context: "{}",
};

const transport: ActionTransport = {
  loadAction: async () => other as never,
  runAction: async () => false as never,
  callButton: async () => false as never,
};

describe("my activities (P3.4.3)", () => {
  it("reads Odoo's counts and opens a group with Odoo's filters, stashed for the URL", async () => {
    const mine = await loadMyActivities(async (path, params) => {
      expect([path, params]).toEqual(["/mail/store", { fetch_params: ["systray_get_activities"] }]);
      return store as never;
    });
    expect(mine.counter).toBe(3);
    const [task, rest] = mine.groups;
    expect(task).toMatchObject({ model: "project.task", overdue: 1, planned: 2, viewType: "list" });

    const am = new ActionManager(transport, base);
    const { action, context } = await activityGroupAction(task!, "all", async () => other);
    const d = await am.resolve(action, { context });
    if (d.kind !== "window") throw new Error(d.kind);
    expect(d.action.domain).toEqual([["project_id", "!=", false]]);
    expect(d.action.context).toMatchObject({
      search_default_filter_activities_my: 1,
      search_default_activities_overdue: 1,
      search_default_activities_today: 1,
      activity_action: true,
    });
    // no id: kept for the tab, and the same screen comes back from its key
    expect(isStashed(d.action.ref)).toBe(true);
    const again = await am.resolve(d.action.ref);
    if (again.kind !== "window") throw new Error(again.kind);
    expect(again.action).toMatchObject({ model: "project.task", ref: d.action.ref });

    // Odoo's "Other activities": its own action, on the group's activities
    const o = await activityGroupAction(rest!, "all", async () => other);
    const od = await am.resolve(o.action, { context: o.context });
    if (od.kind !== "window") throw new Error(od.kind);
    expect(od.action.id).toBeUndefined();
    expect(od.action.domain).toEqual([["id", "in", [8, 9]]]);
  });

  it("an unknown key is Odoo's missing record, not a crash", async () => {
    const am = new ActionManager(transport, base);
    await expect(am.resolve("~nope")).rejects.toMatchObject({ name: "MissingError" });
  });
});
