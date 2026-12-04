/**
 * P2.16.2 performance budget, live (local dev Odoo as the stand-in for staging): the time from
 * "open this screen" to "everything it shows is loaded" — every Odoo call a list or a form needs
 * (action, views, records / record and its defaults). Budget at the 75th percentile: list < 1 s,
 * form < 800 ms. Rendering is not included (measured in the browser separately).
 */
import {
  ActionManager,
  baseEvalContext,
  loadFormView,
  loadKanbanView,
  loadListView,
  type Rpc,
} from "@novi/engine";
import { Orm } from "@novi/odoo-client";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const ACTIONS = [
  "sale.action_quotations_with_onboarding",
  "sale.action_orders",
  "account.action_move_out_invoice_type",
  "contacts.action_contacts",
  "crm.crm_lead_action_pipeline",
  "stock.action_picking_tree_all",
  "purchase.purchase_rfq",
  "hr.open_view_employee_list_my",
  "project.open_view_project_all",
  "product.product_template_action",
];
const RUNS = 3;
const p75 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.75) - 1]!;

describe.runIf(odooUp)("P2.16.2 performance budget, live", () => {
  it("list open < 1 s and form open < 800 ms at p75", { timeout: 300_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const lists: number[] = [];
    const forms: number[] = [];
    for (let run = 0; run < RUNS; run++)
      for (const xmlid of ACTIONS) {
        // a fresh manager each time: nothing cached between screens (worst case)
        const am = new ActionManager(t, () => base);
        let t0 = performance.now();
        const d = await am.resolve(xmlid);
        if (d.kind !== "window") continue;
        const first = d.action.views.find(([, type]) => type !== "search")?.[1];
        await (first === "kanban" ? loadKanbanView : loadListView)(rpc, d.action, base);
        lists.push(performance.now() - t0);

        const [id] = await new Orm(t).call<number[]>(d.action.model, "search", undefined, {
          domain: [],
          limit: 1,
        });
        if (!id) continue;
        t0 = performance.now();
        await loadFormView(
          rpc,
          {
            model: d.action.model,
            viewId: d.action.views.find(([, type]) => type === "form")?.[0] ?? false,
            resId: id,
            context: d.action.context,
            actionId: d.action.id,
          },
          base,
        );
        forms.push(performance.now() - t0);
      }
    const list = Math.round(p75(lists));
    const form = Math.round(p75(forms));
    console.log(`p75 list open ${list} ms (n=${lists.length}), form open ${form} ms (n=${forms.length})`);
    expect(list).toBeLessThan(1000);
    expect(form).toBeLessThan(800);
  });
});
