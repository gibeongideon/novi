/**
 * P6.1.1, live: Inventory's Receipts, Deliveries and Internal Transfers menus as NOVI's list
 * loads them. Each shows only its kind of transfer (Odoo's hidden default filter), with the
 * columns Odoo's list declares, and its Ready, Waiting and Late filters give exactly the
 * transfers Odoo counts for them.
 */
import type { RecordList } from "@novi/engine";
import { ActionManager, baseEvalContext, loadListView, type Rpc, type SearchState } from "@novi/engine";
import type { ListSchema } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const MENUS = [
  ["stock.action_picking_tree_incoming", "incoming"],
  ["stock.action_picking_tree_outgoing", "outgoing"],
  ["stock.action_picking_tree_internal", "internal"],
] as const;

/** The filters, as Odoo's search view states them. */
const FILTERS: Record<string, unknown[]> = {
  available: [["state", "=", "assigned"]],
  waiting: [["state", "in", ["confirmed", "waiting"]]],
  late: [
    ["state", "in", ["assigned", "waiting", "confirmed"]],
    "|",
    "|",
    ["has_deadline_issue", "=", true],
    ["date_deadline", "<", new Date().toISOString().slice(0, 10)],
    ["scheduled_date", "<", new Date().toISOString().slice(0, 10)],
  ],
};

describe.runIf(odooUp)("P6.1.1 transfer lists, live", () => {
  it.each(MENUS)("%s: its transfers, columns and filters", { timeout: 60_000 }, async (xmlid, code) => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const am = new ActionManager(t, () => base);
    const d = await am.resolve(xmlid);
    if (d.kind !== "window") throw new Error(d.kind);
    const count = (domain: unknown[]) =>
      t.call<number>("stock.picking", "search_count", {
        kwargs: { domain: [["picking_type_code", "=", code], ...domain] },
      });

    const data = (await loadListView(rpc, d.action, base))!;
    const list = data.list as RecordList;
    expect(list.length).toBe(await count([]));
    const schema = data.schema as ListSchema;
    const columns = schema.columns.map((c) => (c as { name?: string }).name);
    for (const name of ["name", "scheduled_date", "origin", "state"]) expect(columns).toContain(name);

    for (const [filter, domain] of Object.entries(FILTERS)) {
      const state: SearchState = { ...data.state, filters: [...data.state.filters, filter] };
      const filtered = (await loadListView(rpc, d.action, base, state))!.list as RecordList;
      expect(filtered.length, filter).toBe(await count(domain));
    }
  });
});
