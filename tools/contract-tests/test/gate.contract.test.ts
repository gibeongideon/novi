/**
 * Phase 2 gate, live: every window action of the demo database opens through NOVI without
 * crashing — its first view NOVI renders (list, kanban, pivot, graph or activity, with its search), or its form; views NOVI
 * shows as Odoo's classic screen only need the action to resolve. Odoo refusing (a missing
 * context, an access rule, a user error) is Odoo's answer, shown by NOVI's error dialog; only an
 * exception from NOVI's own code (a TypeError, a parse error…) counts as a crash.
 */
import {
  ActionManager,
  baseEvalContext,
  loadActivityView,
  loadFormView,
  loadGraphView,
  loadKanbanView,
  loadListView,
  loadPivotView,
  NeedsRecordError,
  type Rpc,
} from "@novi/engine";
import { OdooError } from "@novi/odoo-client";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("Phase 2 gate: every act_window opens without crashing, live", () => {
  it("opens all window actions of the demo database", { timeout: 900_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const ids = await t.call<number[]>("ir.actions.act_window", "search", {
      kwargs: { domain: [], order: "id" },
    });
    const crashes: string[] = [];
    let native = 0;
    let classic = 0;
    let refused = 0;
    let contextual = 0;
    for (const id of ids) {
      const am = new ActionManager(t, () => base);
      try {
        const d = await am.resolve(id);
        if (d.kind !== "window") continue;
        const a = d.action;
        const first = a.views.find(([, type]) => type !== "search")?.[1] ?? "list";
        if (first === "list") await loadListView(rpc, a, base);
        else if (first === "kanban") await loadKanbanView(rpc, a, base);
        else if (first === "pivot") await loadPivotView(rpc, a, base);
        else if (first === "graph") await loadGraphView(rpc, a, base);
        else if (first === "activity") await loadActivityView(rpc, a, base);
        else if (first === "form")
          await loadFormView(
            rpc,
            {
              model: a.model,
              viewId: a.views.find(([, x]) => x === "form")?.[0] ?? false,
              resId: a.resId,
              context: a.context,
              actionId: a.id,
            },
            base,
          );
        else {
          classic++; // calendar… : Odoo's own screen in NOVI's frame
          continue;
        }
        native++;
      } catch (e) {
        if (e instanceof OdooError) refused++;
        else if (e instanceof NeedsRecordError)
          contextual++; // opens from a record: Odoo's client can't open it alone either
        else crashes.push(`action ${id}: ${(e as Error).name}: ${(e as Error).message}`.slice(0, 300));
      }
    }
    console.log(
      `${ids.length} window actions — ${native} opened natively, ${classic} classic, ${refused} refused by Odoo, ${contextual} need a record, ${crashes.length} crashes`,
    );
    expect(crashes).toEqual([]);
  });
});
