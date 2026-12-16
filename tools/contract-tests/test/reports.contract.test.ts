/**
 * P5.4 accounting reports, live: every report the Accounting menus open (balance sheet, P&L,
 * cash flow, general ledger, trial balance, aged balances, tax return…) loads through Odoo's own
 * report methods, forwarding to its variant; a section unfolds into lines that add up to it.
 */
import {
  analyticChoices,
  auditCell,
  caretAction,
  downloadAccountReport,
  expandReportLine,
  openReport,
  refilterReport,
  reportExports,
  type ReportLine,
  type Rpc,
  shiftPeriod,
} from "@novi/engine";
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

  it(
    "filters: periods back and forth, a custom range, comparison, drafts, zero lines",
    { timeout: 60_000 },
    async () => {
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
      let r = await refilterReport(rpc, pl!.id, (await openReport(rpc, pl!.id)).options, {
        date: { period_type: "quarter", date_to: "2026-08-15" },
      });
      expect([r.options.date!.date_from, r.options.date!.date_to]).toEqual(["2026-07-01", "2026-09-30"]);
      r = await refilterReport(rpc, pl!.id, r.options, { date: shiftPeriod(r.options, -1) });
      expect([r.options.date!.date_from, r.options.date!.date_to]).toEqual(["2026-04-01", "2026-06-30"]);
      r = await refilterReport(rpc, pl!.id, r.options, { date: shiftPeriod(r.options, 1) });
      expect(r.options.date!.date_from).toBe("2026-07-01");
      r = await refilterReport(rpc, pl!.id, r.options, {
        date: { period_type: "custom", date_from: "2026-02-03", date_to: "2026-11-20" },
      });
      expect([r.options.date!.date_from, r.options.date!.date_to]).toEqual(["2026-02-03", "2026-11-20"]);
      // comparison: one more column per earlier period
      r = await refilterReport(rpc, pl!.id, r.options, {
        comparison: { filter: "previous_period", number_period: 2 },
      });
      expect(r.options.columns.length).toBe(3);
      expect(r.lines[0]!.columns.length).toBe(3);
      r = await refilterReport(rpc, pl!.id, r.options, {
        comparison: { filter: "no_comparison", number_period: 1 },
      });
      expect(r.options.columns.length).toBe(1);
      // drafts and zero lines are Odoo's options, kept
      r = await refilterReport(rpc, pl!.id, r.options, { all_entries: true, hide_0_lines: true });
      expect([r.options.all_entries, r.options.hide_0_lines]).toEqual([true, true]);
      // an unfolded line stays unfolded through a filter change
      const section = r.lines.find((l) => l.unfoldable)!;
      r = await refilterReport(rpc, pl!.id, r.options, { unfolded_lines: [section.id], hide_0_lines: false });
      expect(r.lines.some((l) => l.parent_id === section.id && !l.id.endsWith("total~~"))).toBe(true);
    },
  );

  it("exports the report as Odoo's PDF and XLSX", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const [bs] = await t.call<{ id: number }[]>("account.report", "search_read", {
      kwargs: {
        domain: [
          ["name", "=", "Balance Sheet"],
          ["root_report_id", "=", false],
        ],
        fields: ["id"],
      },
    });
    const report = await openReport(rpc, bs!.id);
    const exports = reportExports(report.options);
    expect(exports.map((b) => b.file_export_type)).toEqual(expect.arrayContaining(["PDF", "XLSX"]));
    const magic = { PDF: "%PDF", XLSX: "PK" } as Record<string, string>;
    for (const b of exports.filter((x) => magic[x.file_export_type!])) {
      const { blob, filename } = await downloadAccountReport(t, report.options, b);
      const head = Buffer.from(await blob.slice(0, 4).arrayBuffer()).toString("latin1");
      expect(head.startsWith(magic[b.file_export_type!]!), filename).toBe(true);
      expect(filename.toLowerCase().endsWith(b.file_export_type!.toLowerCase())).toBe(true);
    }
  });

  it(
    "drills down: a figure opens its journal items; a line's menu opens Odoo's ledger or entry",
    { timeout: 120_000 },
    async () => {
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
      const section = report.lines.find((l) => l.unfoldable && Number(l.columns[0]!.no_format) !== 0)!;
      const cell = section.columns[0]!;
      expect(cell.auditable).toBe(true);
      const action = await auditCell(rpc, report.options, section, cell);
      expect([action.type, action.res_model]).toEqual(["ir.actions.act_window", "account.move.line"]);
      const items = await t.call<{ balance: number }[]>("account.move.line", "search_read", {
        kwargs: { domain: action.domain, fields: ["balance"], context: action.context },
      });
      const total = items.reduce((s, i) => s + i.balance, 0);
      expect(Math.abs(total)).toBeCloseTo(Math.abs(Number(cell.no_format)), 2);

      // an account under the section: its menu opens the general ledger
      // unfold (account code group → account) until a line offers a menu
      let level = [section];
      let account: ReportLine | undefined;
      for (let depth = 0; depth < 3 && !account; depth++) {
        const next = (
          await Promise.all(
            level.filter((l) => l.unfoldable).map((l) => expandReportLine(rpc, report.options, l)),
          )
        ).flat();
        account = next.find((l) => l.caret_options === "account.account");
        level = next;
      }
      expect(account).toBeTruthy();
      const options = report.caretOptions[account!.caret_options!]!;
      expect(options.map((o) => o.name)).toContain("General Ledger");
      const ledger = await caretAction(
        rpc,
        report.options,
        account!,
        options.find((o) => o.name === "General Ledger")!,
      );
      expect(ledger.type).toBe("ir.actions.client");
      expect(ledger.tag).toBe("account_report");
    },
  );

  it(
    "adds analytic columns for chosen plans and accounts (Odoo 20's analytic group-by)",
    { timeout: 90_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      // the filter is for users with analytic accounting: given for this test, taken back after
      const [{ res_id: group }] = await t.call<[{ res_id: number }]>("ir.model.data", "search_read", {
        kwargs: {
          domain: [
            ["module", "=", "analytic"],
            ["name", "=", "group_analytic_accounting"],
          ],
          fields: ["res_id"],
        },
      });
      const uid = (await t.getSessionInfo()).uid as number;
      const [{ group_ids }] = await t.call<[{ group_ids: number[] }]>("res.users", "read", {
        ids: [uid],
        kwargs: { fields: ["group_ids"] },
      });
      const had = group_ids.includes(group);
      if (!had)
        await t.call("res.users", "write", { ids: [uid], kwargs: { vals: { group_ids: [[4, group]] } } });
      try {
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
        expect(report.options.filters?.show_analytic_groupby).toBe(true);
        const { plans, accounts } = await analyticChoices(rpc);
        expect(plans.length && accounts.length).toBeTruthy();
        const r = await refilterReport(rpc, pl!.id, report.options, {
          analytic_accounts_groupby: [accounts[0]!.id],
          analytic_plans_groupby: [plans[0]!.id],
        });
        // a column per plan and account, then the total, which is the report without them
        const headers = r.options.column_headers!.at(-1)!.map((h) => h.name);
        expect(headers).toEqual([plans[0]!.name, accounts[0]!.name, expect.any(String)]);
        expect(r.lines[0]!.columns.length).toBe(3);
        expect(r.lines[0]!.columns[2]!.no_format).toEqual(report.lines[0]!.columns[0]!.no_format);
      } finally {
        if (!had)
          await t.call("res.users", "write", { ids: [uid], kwargs: { vals: { group_ids: [[3, group]] } } });
      }
    },
  );
});
