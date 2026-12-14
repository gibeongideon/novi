/**
 * P4.2 "Done when", live: lead → opportunity → quotation, and merging opportunities, through
 * Odoo's own CRM form buttons and wizards as NOVI's screens run them (no CRM-specific code).
 * Odoo 20 converts a lead at once (no wizard) and answers a merge with a notification.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P4.2 CRM flows, live", () => {
  it("converts a lead to an opportunity, then quotes it", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button, open } = await viewFlow(t);
    const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
      kwargs: { domain: [["is_company", "=", true]], fields: ["display_name"], limit: 1 },
    });

    // a lead, as the Leads screen creates it
    const lead = await OdooRecord.createWithDefaults(
      rpc,
      await form("crm.lead", false, { default_type: "lead" }),
    );
    lead.update({ name: "NOVI lead flow", partner_id: partner });
    await lead.idle();
    expect(await lead.save()).toBe(true);
    expect(lead.values.type).toBe("lead");

    // Convert to Opportunity: Odoo 20 converts at once (no wizard); the screen then refreshes
    const converted = await am.executeButton(
      lead,
      button(lead, (b) => b.name === "action_convert_to_opportunity"),
    );
    expect(converted.kind).toBe("none");
    await lead.reload();
    expect(lead.values.type).toBe("opportunity");

    // New Quotation → a quotation for the customer, linked to the opportunity
    const opp = await OdooRecord.load(rpc, await form("crm.lead"), lead.id!);
    const quote = await open(
      await am.executeButton(
        opp,
        button(opp, (b) => /quotation/i.test(b.string ?? "")),
      ),
    );
    expect(quote.config.model).toBe("sale.order");
    expect((quote.values.opportunity_id as { id: number } | false) || false).toMatchObject({ id: lead.id });
    expect(await quote.save()).toBe(true);
    await opp.reload();
    expect(opp.values.quotation_count).toBe(1);

    await t.call("sale.order", "unlink", { ids: [quote.id!] });
    await t.call("crm.lead", "unlink", { ids: [lead.id!] });
  });

  it("merges two opportunities with Odoo's merge wizard", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button } = await viewFlow(t);
    const ids = await Promise.all(
      ["NOVI merge A", "NOVI merge B"].map(async (name) => {
        const r = await OdooRecord.createWithDefaults(
          rpc,
          await form("crm.lead", false, { default_type: "opportunity" }),
        );
        r.update({ name });
        await r.idle();
        await r.save();
        return r.id!;
      }),
    );
    // the list's Actions › Merge, as the list runs it on the selected records
    const d = await am.resolve("crm.action_merge_opportunities", {
      context: { active_model: "crm.lead", active_ids: ids, active_id: ids[0] },
    });
    expect(d.kind).toBe("window");
    const a = (d as Extract<typeof d, { kind: "window" }>).action;
    const wizard = await OdooRecord.createWithDefaults(rpc, await form(a.model, false, a.context));
    expect(wizard.config.model).toBe("crm.merge.opportunity");
    const result = await am.executeButton(
      wizard,
      button(wizard, (b) => b.name === "action_merge"),
    );
    expect(result).toMatchObject({ kind: "notification", type: "success", next: { kind: "close" } });
    const left = await t.call<number[]>("crm.lead", "search", {
      kwargs: {
        domain: [
          ["id", "in", ids],
          ["active", "in", [true, false]],
        ],
      },
    });
    const alive = await t.call<{ id: number; active: boolean }[]>("crm.lead", "read", {
      ids: left,
      kwargs: { fields: ["active"], context: { active_test: false } },
    });
    expect(alive.filter((x) => x.active)).toHaveLength(1);
    await t.call("crm.lead", "unlink", { ids: left });
  });
});
