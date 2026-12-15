/**
 * P4.7 "Done when", live: a customer's form gives the complete picture from Odoo's own view —
 * its sales, invoices and opportunities (Odoo's smart buttons, with their figures) beside its
 * details, and its discussion with planned activities, planned and done from the chatter as
 * NOVI's screens do it (Odoo's schedule wizard, Odoo's mark-done).
 */
import { loadThread, markActivityDone, OdooRecord, type Rpc, scheduleActivityAction } from "@novi/engine";
import type { ButtonNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P4.7 customer 360, live", () => {
  it("shows sales, invoices, opportunities and planned activities", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button, open } = await viewFlow(t);
    // a customer with confirmed sales
    const [order] = await t.call<{ partner_id: [number, string] }[]>("sale.order", "search_read", {
      kwargs: { domain: [["state", "=", "sale"]], fields: ["partner_id"], limit: 1 },
    });
    const id = order!.partner_id[0];
    const customer = await OdooRecord.load(rpc, await form("res.partner"), id);

    // Odoo's smart buttons on the customer's form: sales, invoices, opportunities, each visible
    for (const field of ["sale_order_count", "total_invoiced", "opportunity_count"])
      expect(button(customer, (b: ButtonNode) => JSON.stringify(b).includes(field))).toBeTruthy();
    expect(Number(customer.values.sale_order_count)).toBeGreaterThan(0);

    // Activity → Odoo's schedule wizard → planned on the customer, listed in its discussion
    const wizard = await open(await am.resolve(scheduleActivityAction("res.partner", id)));
    wizard.update({ summary: "NOVI 360 call" });
    await wizard.idle();
    await am.executeButton(
      wizard,
      button(wizard, (b) => b.name === "action_schedule_activities"),
    );
    let thread = await loadThread(t, "res.partner", id);
    const planned = thread.activities.find((a) => a.summary === "NOVI 360 call");
    expect(planned).toBeTruthy();
    expect(planned!.state).toMatch(/planned|today|overdue/);
    expect(planned!.type).toBeTruthy();
    expect(planned!.user).toBeTruthy();

    // marked done from the chatter: gone from the plan, its outcome posted in the discussion
    await markActivityDone(rpc as Rpc, planned!.id, "Called, all good");
    thread = await loadThread(t, "res.partner", id);
    expect(thread.activities.some((a) => a.id === planned!.id)).toBe(false);
    expect(thread.messages[0]!.body).toContain("Called, all good");
  });
});
