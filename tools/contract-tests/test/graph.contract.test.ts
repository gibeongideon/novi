/**
 * P3.3 graph, live: four analysis charts (sales, invoices, pipeline, expenses), opened in Odoo's own
 * web client (CAPTURE_ACTIONS=sale.action_order_report_all,account.action_account_invoice_report_all,
 * crm.crm_opportunity_report_action,hr_expense.hr_expense_actions_all CAPTURE_VIEW=graph
 * CAPTURE_NAME=graphs node scripts/capture-client-specs.mjs → .cache/graphs.json), then through
 * `loadGraphView`: NOVI must send the same `formatted_read_group` (domain, group-bys, aggregates)
 * and draw what Odoo answers to the client's own request.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ActionManager, baseEvalContext, loadGraphView, NeedsRecordError, type Rpc } from "@novi/engine";
import { OdooError } from "@novi/odoo-client";
import { Domain, type PyValue } from "@novi/odoo-expr";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

interface Capture {
  step: string;
  method: string;
  model: string;
  kwargs: Record<string, unknown>;
}
const file = fileURLToPath(new URL("../../../.cache/graphs.json", import.meta.url));
const captures: Capture[] | null = existsSync(file)
  ? (JSON.parse(readFileSync(file, "utf8")) as Capture[])
  : null;
const norm = (d: unknown) => JSON.stringify(Domain.from((d ?? []) as PyValue[]).toList());

describe.runIf(odooUp && captures)("P3.3 analysis charts match Odoo's client, live", () => {
  it(
    "same request and figures for sales, invoices, pipeline and expenses",
    { timeout: 120_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const info = await t.getSessionInfo();
      const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
      const reads = (captures ?? []).filter((c) => c.method === "formatted_read_group");
      expect(reads.length).toBe(4);
      for (const read of reads) {
        const xmlid = read.step.split(":")[0]!;
        const d = await new ActionManager(t, () => base).resolve(xmlid);
        if (d.kind !== "window") throw new Error(`${xmlid} is not a window action`);
        const data = await loadGraphView(rpc, d.action, base);
        expect(data, xmlid).not.toBeNull();
        const g = data!.graph;
        const k = read.kwargs;
        expect(norm(g.config.domain), xmlid).toBe(norm(k.domain));
        expect(g.groupBy, xmlid).toEqual(k.groupby);
        expect(g.aggregates(), xmlid).toEqual(k.aggregates);
        // Odoo's answer to the client's own request: every group with records is a point, same counts
        const odoo = await t.call<Record<string, unknown>[]>(read.model, "formatted_read_group", {
          kwargs: k,
        });
        const counted = (gs: { count: number }[]) => gs.reduce((n, p) => n + p.count, 0);
        const points = g.series.flatMap((s) => s.points.filter((p) => p !== undefined));
        // a line has no "none" point (Odoo's client drops it too)
        const x = (k.groupby as string[])[0]!;
        const expected = odoo.filter((o) => Number(o.__count) > 0 && !(g.mode === "line" && o[x] === false));
        expect(points.length, xmlid).toBe(expected.length);
        expect(counted(points), xmlid).toBe(expected.reduce((n, o) => n + Number(o.__count), 0));
      }
    },
  );
});

describe.runIf(odooUp)("P3.3 every graph view of the demo database, live", () => {
  it("loads every action's chart without NOVI failing", { timeout: 300_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const ids = await t.call<number[]>("ir.actions.act_window", "search", {
      kwargs: { domain: [["view_mode", "ilike", "graph"]], order: "id" },
    });
    let drawn = 0;
    const crashes: string[] = [];
    for (const id of ids) {
      try {
        const d = await new ActionManager(t, () => base).resolve(id);
        if (d.kind !== "window" || !d.action.views.some(([, v]) => v === "graph")) continue;
        if (await loadGraphView(rpc, d.action, base)) drawn++;
      } catch (e) {
        // Odoo refusing (access, a context only a record gives) is Odoo's answer, not a NOVI failure
        if (!(e instanceof OdooError) && !(e instanceof NeedsRecordError))
          crashes.push(`action ${id}: ${(e as Error).message}`.slice(0, 200));
      }
    }
    console.log(`${ids.length} actions with a graph view — ${drawn} charts drawn, ${crashes.length} crashes`);
    expect(crashes).toEqual([]);
    expect(drawn).toBeGreaterThan(20);
  });
});
