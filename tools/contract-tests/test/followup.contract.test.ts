/**
 * P5.8 "Done when", live: a payment reminder is sent from NOVI the way the invoice screen does
 * it. The invoices list's "Send Reminder" button (on the selected invoices) opens Odoo's reminder wizard as a dialog, it shows
 * the rendered message, and sending posts it on the customer with the invoice attached and
 * stamps the invoice's last reminder. The customer statement opens as NOVI's report and
 * exports as a PDF letter.
 */
import { downloadAccountReport, openReport, reportExports } from "@novi/engine";
import { type ListSchema, type ModelsInfo, parseView } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P5.8 follow-ups, live", () => {
  it("sends a payment reminder from the overdue invoices list", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, button, open } = await viewFlow(t);
    const [late] = await t.call<{ id: number; partner_id: [number, string] }[]>(
      "account.move",
      "search_read",
      {
        kwargs: {
          domain: [
            ["move_type", "=", "out_invoice"],
            ["state", "=", "posted"],
            ["amount_residual", ">", 0],
            ["invoice_date_due", "<", new Date().toISOString().slice(0, 10)],
          ],
          fields: ["partner_id"],
          limit: 1,
        },
      },
    );
    expect(late).toBeDefined();
    // the customer invoices list, as the menu opens it: its "Send Reminder" header button
    const invoices = await am.resolve("account.action_move_out_invoice_type");
    if (invoices.kind !== "window") throw new Error(invoices.kind);
    const listId = invoices.action.views.find(([, v]) => v === "list")?.[0] ?? false;
    const views = await t.call<{ views: { list: { arch: string } }; models: ModelsInfo }>(
      "account.move",
      "get_views",
      { kwargs: { views: [[listId, "list"]], options: {}, context: invoices.action.context } },
    );
    const list = parseView({
      arch: views.views.list.arch,
      model: "account.move",
      models: views.models,
    }) as ListSchema;
    const remind = list.headerButtons.find((b) => b.name === "manual_reminder_action")!;
    expect(remind.string).toBe("Send Reminder");
    const d = await am.executeSelectionButton("account.move", [late!.id], remind, invoices.action.context);
    expect(d.kind === "window" && d.action.target).toBe("new"); // a dialog in NOVI
    const wizard = await open(d);
    expect(wizard.config.model).toBe("account_followup.manual_reminder");
    expect(String(wizard.values.preview_subject)).not.toBe("");
    expect(String(wizard.values.preview_body)).toContain(late!.partner_id[1].split(",")[0]!);

    const before = await t.call<number[]>("mail.message", "search", {
      kwargs: {
        domain: [
          ["model", "=", "res.partner"],
          ["res_id", "=", late!.partner_id[0]],
        ],
      },
    });
    const send = button(wizard, (b) => b.name === "send_reminder");
    await am.executeButton(wizard, send);
    const [msg] = await t.call<{ id: number; attachment_ids: number[] }[]>("mail.message", "search_read", {
      kwargs: {
        domain: [
          ["model", "=", "res.partner"],
          ["res_id", "=", late!.partner_id[0]],
          ["id", "not in", before],
        ],
        fields: ["attachment_ids"],
        order: "id desc",
        limit: 1,
      },
    });
    expect(msg).toBeDefined(); // the reminder is on the customer's chatter
    expect(msg!.attachment_ids.length).toBeGreaterThan(0); // with the invoice PDF
    const [{ last_reminder }] = await t.call<[{ last_reminder: string | false }]>("account.move", "read", {
      ids: [late!.id],
      kwargs: { fields: ["last_reminder"] },
    });
    expect(last_reminder).toBeTruthy();

    // the customer's statement, as the partner's button opens it: NOVI's report screen with
    // Odoo's options for that customer, exported as a PDF letter
    const statement = await t.callButton<{ tag: string; context: string; params: { options: object } }>(
      "res.partner",
      "open_customer_statement",
      [late!.partner_id[0]],
    );
    expect(statement.tag).toBe("account_report"); // NOVI's registered report screen
    const reportId = Number(/'report_id': (\d+)/.exec(statement.context)![1]);
    const report = await openReport(rpc, reportId, statement.params.options as Record<string, unknown>);
    expect(report.options.partner_ids).toContain(late!.partner_id[0]);
    const pdf = reportExports(report.options).find((b) => b.file_export_type === "PDF")!;
    const { blob } = await downloadAccountReport(t, report.options, pdf);
    expect(blob.size).toBeGreaterThan(1000);
  });
});
