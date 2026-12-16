/**
 * P5.10.1 E2E, live: invoice → payment → bank reconciliation → reports, through what NOVI's
 * screens run — the invoice form and its Post, Odoo's Register Payment wizard, the bank
 * reconciliation page's engine — with Odoo's own reports checked after each step: the invoice
 * raises receivables and this month's profit, the bank line raises cash, and reconciling clears
 * the receivable and pays the invoice.
 */
import {
  loadAccountingKpis,
  loadStatementLine,
  matchCandidates,
  matchItems,
  OdooRecord,
  openReport,
  type ReportData,
  type Rpc,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

const AMOUNT = 1234.56;

describe.runIf(odooUp)("P5.10.1 accounting E2E, live", () => {
  it("invoice → payment → bank reconcile → reports reflect it", { timeout: 180_000 }, async () => {
    const t = await session("admin");
    const flow = await viewFlow(t);
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
      .current_company;
    const today = new Date().toISOString().slice(0, 10);
    const mine = ["company_id", "in", [false, company]];
    const first = async <T>(model: string, domain: unknown[]) =>
      (
        await t.call<T[]>(model, "search_read", {
          kwargs: { domain, fields: ["display_name"], limit: 1 },
        })
      )[0]!;
    const partner = await first<{ id: number; display_name: string }>("res.partner", [
      ["is_company", "=", true],
      mine,
    ]);
    const product = await first<{ id: number; display_name: string }>("product.product", [
      ["sale_ok", "=", true],
      mine,
    ]);
    const journal = await first<{ id: number }>("account.journal", [
      ["type", "=", "bank"],
      ["company_id", "=", company],
    ]);

    const report = async (name: string, previous: Record<string, unknown> = {}) => {
      const r = await first<{ id: number }>("account.report", [
        ["name", "=", name],
        ["root_report_id", "=", false],
      ]);
      return openReport(rpc, r.id, previous);
    };
    const grand = (r: ReportData, label: string) => {
      const col = r.options.columns.findIndex((c) => c.expression_label === label);
      return Number(r.lines.at(-1)!.columns[col]!.no_format ?? 0);
    };
    /** The figures the reports state: receivables, cash, this month's profit; and the dashboard's. */
    const figures = async () => {
      const aged = await report("Aged Receivable");
      const bs = await report("Balance Sheet");
      const pl = await report("Profit and Loss", { date: { period_type: "month", date_to: today } });
      const kpis = Object.fromEntries((await loadAccountingKpis(rpc)).map((k) => [k.key, k.value ?? 0]));
      return {
        receivables: grand(aged, "total"),
        cash: Number(bs.lines.find((l) => l.name === "Bank and Cash")!.columns[0]!.no_format ?? 0),
        profit: Number(pl.lines.at(-1)!.columns[0]!.no_format ?? 0),
        kpis,
      };
    };
    const moved = (a: object, b: object, key: string) => {
      const at = (o: object) => Number((o as Record<string, unknown>)[key] ?? 0);
      return Math.round((at(b) - at(a)) * 100) / 100;
    };

    const made = { moves: [] as number[], payments: [] as number[], lines: [] as number[] };
    try {
      const start = await figures();

      // 1. the invoice, built and posted on Odoo's form
      const inv = await OdooRecord.createWithDefaults(
        flow.rpc,
        await flow.form("account.move", false, { default_move_type: "out_invoice" }),
      );
      inv.update({ partner_id: partner, invoice_date: today });
      await inv.idle();
      const line = await inv.list("invoice_line_ids").addWithDefaults();
      line.update({ product_id: product });
      await inv.idle();
      line.update({ quantity: 1, price_unit: AMOUNT });
      line.list("tax_ids").replaceWith([]);
      await inv.idle();
      expect(await inv.save()).toBe(true);
      made.moves.push(inv.id!);
      await flow.am.executeButton(
        inv,
        flow.button(inv, (b) => b.name === "action_post"),
      );
      const invoiced = await figures();
      expect(moved(start, invoiced, "receivables")).toBe(AMOUNT);
      expect(moved(start, invoiced, "profit")).toBe(AMOUNT);
      expect(moved(start.kpis, invoiced.kpis, "receivables")).toBe(AMOUNT);

      // 2. the payment, through Odoo's Register Payment wizard on the bank journal
      await inv.reload();
      const wizard = await flow.open(
        await flow.am.executeButton(
          inv,
          flow.button(inv, (b) => b.name === "action_register_payment"),
        ),
      );
      wizard.update({ journal_id: { id: journal.id } });
      await wizard.idle();
      expect(Number(wizard.values.amount)).toBe(AMOUNT);
      await flow.am.executeButton(
        wizard,
        flow.button(wizard, (b) => b.name === "action_create_payments"),
      );
      made.payments.push(
        ...(await t.call<number[]>("account.payment", "search", {
          kwargs: { domain: [["invoice_ids", "in", [inv.id!]]] },
        })),
      );
      const state = async () =>
        (
          await t.call<[{ payment_state: string; amount_residual: number }]>("account.move", "read", {
            ids: [inv.id!],
            kwargs: { fields: ["payment_state", "amount_residual"] },
          })
        )[0];
      expect((await state()).payment_state).toBe("in_payment");

      // 3. the bank's statement line, matched on the reconciliation page
      const [{ id: lineId }] = await t.call<[{ id: number }]>("account.bank.statement.line", "web_save", {
        ids: [],
        kwargs: {
          vals: {
            journal_id: journal.id,
            date: today,
            payment_ref: `NOVI E2E ${AMOUNT}`,
            amount: AMOUNT,
            partner_id: partner.id,
          },
          specification: {},
        },
      });
      made.lines.push(lineId);
      const banked = await figures();
      expect(moved(invoiced, banked, "cash")).toBe(AMOUNT);
      let bankLine = await loadStatementLine(rpc, lineId);
      const [name] = await t.call<[{ name: string }]>("account.move", "read", {
        ids: [inv.id!],
        kwargs: { fields: ["name"] },
      });
      const candidates = await matchCandidates(rpc, bankLine);
      const item = candidates.find((c) => c.name.startsWith(name.name));
      expect(item, "the invoice among Odoo's suggestions").toBeTruthy();
      await matchItems(rpc, bankLine, [item!.id]);
      bankLine = await loadStatementLine(rpc, lineId);
      expect(bankLine.reconciled).toBe(true);
      expect(await state()).toMatchObject({ payment_state: "paid", amount_residual: 0 });

      // 4. the reports: the receivable is gone, the cash stays, the profit is the invoice's
      const done = await figures();
      expect(moved(start, done, "receivables")).toBe(0);
      expect(moved(start, done, "cash")).toBe(AMOUNT);
      expect(moved(start, done, "profit")).toBe(AMOUNT);
      for (const key of ["receivables", "cash", "profit"])
        expect(moved(start.kpis, done.kpis, key), key).toBe(moved(start, done, key));
    } finally {
      for (const id of made.lines) {
        await t
          .call("account.bank.statement.line", "write", {
            ids: [id],
            kwargs: { vals: { partner_bank_id: false } },
          })
          .catch(() => undefined);
        await t
          .call("account.bank.statement.line", "action_undo_reconciliation", { ids: [id] })
          .catch(() => undefined);
        await t.call("account.bank.statement.line", "unlink", { ids: [id] }).catch(() => undefined);
      }
      for (const id of made.payments) {
        await t.call("account.payment", "action_draft", { ids: [id] }).catch(() => undefined);
        await t.call("account.payment", "unlink", { ids: [id] }).catch(() => undefined);
      }
      for (const id of made.moves) {
        await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
        await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
      }
    }
  });
});
