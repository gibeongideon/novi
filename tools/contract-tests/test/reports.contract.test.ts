/**
 * P5.4 accounting reports, live: every report the Accounting menus open (balance sheet, P&L,
 * cash flow, general ledger, trial balance, aged balances, tax return…) loads through Odoo's own
 * report methods, forwarding to its variant; a section unfolds into lines that add up to it.
 */
import { expandReportLine, openReport, type ReportLine, type Rpc } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P5.4 accounting reports, live", () => {
  it("opens every report action of the menus", { timeout: 180_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const actions = await t.call<{ name: string; context: string }[]>("ir.actions.client", "search_read", {
      kwargs: { domain: [["tag", "=", "account_report"]], fields: ["name", "context"] },
    });
    const wanted = [
      "Balance Sheet",
      "Profit and Loss",
      "Cash Flow Statement",
      "General Ledger",
      "Trial Balance",
      "Aged Receivable",
      "Aged Payable",
      "Tax Return",
      "Partner Ledger",
    ];
    for (const name of wanted) {
      const a = actions.find((x) => x.name === name)!;
      const reportId = Number(/'report_id':\s*(\d+)/.exec(a.context)![1]);
      const report = await openReport(rpc, reportId);
      expect(report.name, name).toBeTruthy();
      expect(report.options.columns.length, name).toBeGreaterThan(0);
      for (const l of report.lines)
        expect(l.columns.length, `${name}: ${l.name}`).toBe(report.options.columns.length);
    }
  });

  it("unfolds a P&L section into accounts that add up to it", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const [pl] = await t.call<{ id: number }[]>("account.report", "search_read", {
      kwargs: {
        domain: [
          ["name", "=", "Profit and Loss"],
          ["root_report_id", "=", false],
        ],
        fields: ["id"],
      },
    });
    const report = await openReport(rpc, pl!.id);
    const section = report.lines.find(
      (l) => l.unfoldable && Number(l.columns[0]!.no_format) !== 0,
    ) as ReportLine;
    const children = await expandReportLine(rpc, report.options, section);
    const accounts = children.filter((c) => c.parent_id === section.id && !c.id.endsWith("total~~"));
    expect(accounts.length).toBeGreaterThan(0);
    const sum = accounts.reduce((s, c) => s + Number(c.columns[0]!.no_format), 0);
    expect(sum).toBeCloseTo(Number(section.columns[0]!.no_format), 2);
  });
});
