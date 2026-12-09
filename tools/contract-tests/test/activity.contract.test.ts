/**
 * P3.4 activity view, live: every action with an activity view loads through `loadActivityView`,
 * and on the CRM pipeline an activity planned on a lead shows in its cell, then is marked done
 * (it leaves the grid) and another is cancelled — Odoo's own calls, Odoo's own data.
 */
import {
  ActionManager,
  activityGroupAction,
  type ActivityMatrix,
  baseEvalContext,
  loadActivityView,
  loadListView,
  loadMyActivities,
  loadRawAction,
  NeedsRecordError,
  type Rpc,
} from "@novi/engine";
import { OdooError } from "@novi/odoo-client";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

async function setup() {
  const t = await session("admin");
  const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
  const info = await t.getSessionInfo();
  const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
  return { t, rpc, base };
}

describe.runIf(odooUp)("P3.4 activity view, live", () => {
  it("loads every action's activity view without NOVI failing", { timeout: 300_000 }, async () => {
    const { t, rpc, base } = await setup();
    const ids = await t.call<number[]>("ir.actions.act_window", "search", {
      kwargs: { domain: [["view_mode", "ilike", "activity"]], order: "id" },
    });
    let drawn = 0;
    const crashes: string[] = [];
    for (const id of ids) {
      try {
        const d = await new ActionManager(t, () => base).resolve(id);
        if (d.kind !== "window" || !d.action.views.some(([, v]) => v === "activity")) continue;
        if (await loadActivityView(rpc, d.action, base)) drawn++;
      } catch (e) {
        if (!(e instanceof OdooError) && !(e instanceof NeedsRecordError))
          crashes.push(`action ${id}: ${(e as Error).message}`.slice(0, 200));
      }
    }
    console.log(`${ids.length} actions with an activity view — ${drawn} drawn, ${crashes.length} crashes`);
    expect(crashes).toEqual([]);
    expect(drawn).toBeGreaterThan(20);
  });

  it("plans, shows, marks done and cancels an activity on a lead", { timeout: 120_000 }, async () => {
    const { t, rpc, base } = await setup();
    const d = await new ActionManager(t, () => base).resolve("crm.crm_lead_action_pipeline");
    if (d.kind !== "window") throw new Error("not a window action");
    const data = (await loadActivityView(rpc, d.action, base))!;
    const m: ActivityMatrix = data.activity;
    expect(m.types.length).toBeGreaterThan(0);
    const [lead] = await t.call<number[]>("crm.lead", "search", {
      kwargs: { domain: [["type", "=", "opportunity"]], limit: 1, order: "id desc" },
    });
    const [model] = await t.call<number[]>("ir.model", "search", {
      kwargs: { domain: [["model", "=", "crm.lead"]] },
    });
    const type = m.types[0]!;
    const plan = async (summary: string) => {
      const vals = {
        res_model_id: model,
        res_id: lead,
        activity_type_id: type.id,
        summary,
        user_id: base.uid,
      };
      const [saved] = await t.call<{ id: number }[]>("mail.activity", "web_save", {
        ids: [],
        kwargs: { vals, specification: {} },
      });
      return saved!.id;
    };
    const done = await plan("NOVI contract: done");
    const cancelled = await plan("NOVI contract: cancel");
    await m.load();
    const cell = m.cell(lead!, type.id);
    expect(cell?.ids).toEqual(expect.arrayContaining([done, cancelled]));
    const items = await m.activities(cell!);
    expect(items.find((a) => a.id === done)?.summary).toBe("NOVI contract: done");

    await m.markDone(done, "Called, all good");
    await m.cancel(cancelled);
    const after = m.cell(lead!, type.id)?.ids ?? [];
    expect(after).not.toContain(done);
    expect(after).not.toContain(cancelled);
    // done: archived with its feedback, not deleted; cancelled: gone
    const archived = await t.call<{ id: number }[]>("mail.activity", "search_read", {
      kwargs: {
        domain: [
          ["id", "in", [done, cancelled]],
          ["active", "in", [true, false]],
        ],
        fields: ["id"],
      },
    });
    expect(archived.map((a) => a.id)).toEqual([done]);
  });

  it(
    "P3.4.3: my activities match Odoo's counts, and every group opens its records",
    { timeout: 120_000 },
    async () => {
      const { t, rpc, base } = await setup();
      const mine = await loadMyActivities((path, params) => t.route(path, params));
      expect(mine.groups.length).toBeGreaterThan(0);
      const am = new ActionManager(t, () => base);
      for (const g of mine.groups) {
        const { action, context } = await activityGroupAction(
          g,
          g.overdue || g.today ? "all" : "upcoming_all",
          (x) => loadRawAction(t, x),
        );
        const d = await am.resolve(action, { context });
        if (d.kind !== "window") throw new Error(`${g.name}: ${d.kind}`);
        const list = await loadListView(rpc, { ...d.action, viewType: "list" }, base);
        // the screen shows the records behind the counts (Odoo counts activities, a record may have several)
        expect(list?.list.length, g.name).toBeGreaterThan(0);
        expect(list!.list.length).toBeLessThanOrEqual(g.overdue + g.today + g.planned);
      }
    },
  );
});
