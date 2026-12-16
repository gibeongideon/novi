/**
 * P5.7 "Done when", live: the accounting dashboard's numbers are Odoo's. Journal cards are each
 * journal's own dashboard figures (a bank's lines to reconcile are its unreconciled statement
 * lines) and open through the journal's own method; each KPI equals the Odoo report that states
 * it: cash and receivables the balance sheet's lines, receivables, overdue and payables the aged
 * balances, the month's profit the P&L's net income.
 */
import {
  type AccountingKpiKey,
  journalAction,
  loadAccountingKpis,
  loadJournalCards,
  openReport,
  type ReportData,
  type Rpc,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P5.7 accounting dashboard, live", () => {
  it("shows Odoo's journal figures and opens them through the journal", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const cards = await loadJournalCards(rpc);
    const onDashboard = await t.call<number>("account.journal", "search_count", {
      kwargs: { domain: [["show_on_dashboard", "=", true]] },
    });
    expect(cards.length).toBe(onDashboard);
    const bank = cards.find((c) => c.type === "bank")!;
    const toReconcile = await t.call<number>("account.bank.statement.line", "search_count", {
      kwargs: {
        domain: [
          ["journal_id", "=", bank.id],
          ["is_reconciled", "=", false],
        ],
      },
    });
    expect(bank.data.number_to_reconcile).toBe(toReconcile);
    const sale = cards.find((c) => c.type === "sale")!;
    expect(String(sale.data.sum_waiting)).toMatch(/\d/); // Odoo's formatted amount
    const action = await journalAction(rpc, sale.id, "open_action", { search_default_late: "1" });
    expect(action && action.type).toBe("ir.actions.act_window");
    expect(action && action.res_model).toBe("account.move");
  });

  it("KPIs equal Odoo's balance sheet, aged balances and P&L", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const kpis = Object.fromEntries((await loadAccountingKpis(rpc)).map((k) => [k.key, k.value])) as Record<
      AccountingKpiKey,
      number
    >;
    const report = async (name: string, previous: Record<string, unknown> = {}) => {
      const [r] = await t.call<{ id: number }[]>("account.report", "search_read", {
        kwargs: {
          domain: [
            ["name", "=", name],
            ["root_report_id", "=", false],
          ],
          fields: ["id"],
        },
      });
      return openReport(rpc, r!.id, previous);
    };
    const column = (r: ReportData, label: string) =>
      r.options.columns.findIndex((c) => c.expression_label === label);
    const figure = (r: ReportData, line: (name: string) => boolean, col = 0) =>
      Number(r.lines.find((l) => line(l.name))!.columns[col]!.no_format ?? 0);
    // a report's grand total is its last line
    const grand = (r: ReportData, col: number) => Number(r.lines.at(-1)!.columns[col]!.no_format ?? 0);

    const aged = await report("Aged Receivable");
    const agedTotal = grand(aged, column(aged, "total"));
    expect(kpis.receivables).toBeCloseTo(agedTotal, 2);
    // overdue: all but what is not due yet (Odoo's first period)
    expect(kpis.overdue).toBeCloseTo(agedTotal - grand(aged, column(aged, "period0")), 2);
    const payable = await report("Aged Payable");
    expect(kpis.payables).toBeCloseTo(grand(payable, column(payable, "total")), 2);

    const balance = await report("Balance Sheet");
    expect(kpis.cash).toBeCloseTo(
      figure(balance, (n) => n === "Bank and Cash"),
      2,
    );

    const today = new Date().toISOString().slice(0, 10);
    const pl = await report("Profit and Loss", { date: { period_type: "month", date_to: today } });
    expect(kpis.profit).toBeCloseTo(Number(pl.lines.at(-1)!.columns[0]!.no_format), 2);
  });
});
