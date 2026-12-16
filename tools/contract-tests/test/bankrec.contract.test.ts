/**
 * P5.3 "Done when", live: bank statement lines reconciled entirely with NOVI's engine, which only
 * calls Odoo 20's own statement-line methods — a customer payment matched with its invoice (found
 * among Odoo's suggestions), bank fees booked to an expense account, an unexplained receipt put on
 * the partner's receivable, a manual reconciliation model applied, and an undo.
 */
import {
  applyReconcileModel,
  loadStatementLine,
  loadStatementLines,
  manualReconcileModels,
  matchCandidates,
  matchItems,
  OdooRecord,
  partnerAccount,
  previewImport,
  type Rpc,
  runImport,
  setStatementAccount,
  setStatementPartner,
  startImport,
  type StatementLine,
  undoReconciliation,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P5.3 bank reconciliation, live", () => {
  it(
    "reconciles a statement entirely: invoice match, fees, receivable, model, undo",
    { timeout: 120_000 },
    async () => {
      const t = await session("admin");
      const flow = await viewFlow(t);
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const today = new Date().toISOString().slice(0, 10);
      const [journal] = await t.call<{ id: number }[]>("account.journal", "search_read", {
        kwargs: {
          domain: [
            ["type", "=", "bank"],
            ["company_id", "=", company],
          ],
          fields: ["id"],
          limit: 1,
        },
      });
      const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
        kwargs: {
          domain: [
            ["is_company", "=", true],
            ["company_id", "in", [false, company]],
          ],
          fields: ["display_name"],
          limit: 1,
        },
      });
      const [product] = await t.call<{ id: number; display_name: string }[]>(
        "product.product",
        "search_read",
        {
          kwargs: {
            domain: [
              ["sale_ok", "=", true],
              ["company_id", "in", [false, company]],
            ],
            fields: ["display_name"],
            limit: 1,
          },
        },
      );
      const [expense] = await t.call<{ id: number }[]>("account.account", "search_read", {
        kwargs: {
          domain: [
            ["account_type", "=", "expense"],
            ["company_ids", "=", company],
          ],
          fields: ["id"],
          limit: 1,
        },
      });
      const made = { lines: [] as number[], moves: [] as number[] };
      const statementLine = async (amount: number, label: string, partnerId?: number) => {
        const [{ id: lineId }] = await t.call<[{ id: number }]>("account.bank.statement.line", "web_save", {
          ids: [],
          kwargs: {
            vals: {
              journal_id: journal!.id,
              date: today,
              payment_ref: label,
              amount,
              ...(partnerId ? { partner_id: partnerId } : {}),
            },
            specification: {},
          },
        });
        made.lines.push(lineId);
        return loadStatementLine(rpc, lineId);
      };
      try {
        // an open invoice of 250
        const inv = await OdooRecord.createWithDefaults(
          flow.rpc,
          await flow.form("account.move", false, { default_move_type: "out_invoice" }),
        );
        inv.update({ partner_id: partner, invoice_date: today });
        await inv.idle();
        const l = await inv.list("invoice_line_ids").addWithDefaults();
        l.update({ product_id: product });
        await inv.idle();
        l.update({ quantity: 1, price_unit: 250 });
        l.list("tax_ids").replaceWith([]);
        await inv.idle();
        expect(await inv.save()).toBe(true);
        made.moves.push(inv.id!);
        await flow.am.executeButton(
          inv,
          flow.button(inv, (b) => b.name === "action_post"),
        );
        const [{ name: invName }] = await t.call<[{ name: string }]>("account.move", "read", {
          ids: [inv.id!],
          kwargs: { fields: ["name"] },
        });

        // 1. the customer's transfer, no partner on it: found by the invoice number, matched
        let pay = await statementLine(250, `Transfer ${invName}`);
        expect(pay.reconciled).toBe(false);
        const found = await matchCandidates(rpc, pay, { search: invName });
        const item = found.find((c) => c.name.startsWith(invName) && c.residual === 250);
        expect(item).toBeTruthy();
        await matchItems(rpc, pay, [item!.id]);
        pay = await loadStatementLine(rpc, pay.id);
        expect(pay.reconciled).toBe(true);
        expect(pay.matched).toContain(invName);
        const residual = async () =>
          (
            await t.call<[{ amount_residual: number }]>("account.move", "read", {
              ids: [inv.id!],
              kwargs: { fields: ["amount_residual"] },
            })
          )[0].amount_residual;
        expect(await residual()).toBe(0);

        // 2. bank fees, booked to an expense account
        let fees = await statementLine(-12.5, "Bank fees");
        await setStatementAccount(rpc, fees, expense!.id);
        fees = await loadStatementLine(rpc, fees.id);
        expect(fees.reconciled).toBe(true);

        // 3. a receipt from a known partner with nothing to match: on the partner's receivable
        let receipt = await statementLine(75, "Deposit");
        await setStatementPartner(rpc, receipt, partner!.id);
        receipt = await loadStatementLine(rpc, receipt.id);
        expect(receipt.partner?.id).toBe(partner!.id);
        if (!receipt.reconciled) {
          await setStatementAccount(rpc, receipt, (await partnerAccount(rpc, receipt, "receivable"))!);
          receipt = await loadStatementLine(rpc, receipt.id);
        }
        expect(receipt.reconciled).toBe(true);

        // 4. a manual reconciliation model, when the company has one
        const models = await manualReconcileModels(rpc, company);
        if (models.length) {
          const ruled = await statementLine(-30, "Rule test");
          await applyReconcileModel(rpc, models[0]!.id, [ruled]);
          const after = await loadStatementLine(rpc, ruled.id);
          expect(after.reconciled || after.matched !== "" || after.partner !== undefined).toBe(true);
        }

        // the statement, as the screen lists it: these lines are reconciled
        const { lines } = await loadStatementLines(rpc, [["id", "in", [pay.id, fees.id, receipt.id]]]);
        expect(lines.every((x) => x.reconciled)).toBe(true);

        // 5. undo: the invoice is open again
        await undoReconciliation(rpc, pay);
        expect((await loadStatementLine(rpc, pay.id)).reconciled).toBe(false);
        expect(await residual()).toBe(250);
      } finally {
        for (const id of made.lines) {
          // Odoo's undo deletes the partner bank account it linked, which a payment may use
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
        for (const id of made.moves) {
          await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
          await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
        }
      }
    },
  );

  it(
    "imports a bank statement file into the chosen bank account (Odoo's import)",
    { timeout: 60_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const [journal] = await t.call<{ id: number }[]>("account.journal", "search_read", {
        kwargs: {
          domain: [
            ["type", "=", "bank"],
            ["company_id", "=", company],
          ],
          fields: ["id"],
          limit: 1,
        },
      });
      const csv = "date,payment_ref,amount\n2026-12-01,NOVI import A,120.50\n2026-12-02,NOVI import B,-40\n";
      const id = await startImport(rpc, "account.bank.statement.line", {
        name: "statement.csv",
        type: "text/csv",
        base64: Buffer.from(csv).toString("base64"),
      });
      const preview = await previewImport(rpc, id);
      expect(preview.columns.map((c) => c.field)).toEqual(["date", "payment_ref", "amount"]);
      const context = { default_journal_id: journal!.id };
      const done = await runImport(rpc, id, preview, { dryrun: false, context });
      try {
        expect(done.messages.filter((m) => m.type === "error")).toEqual([]);
        const { lines } = await loadStatementLines(rpc, [["id", "in", done.ids]]);
        expect(lines.map((l) => [l.label, l.amount, l.journal.id, l.reconciled])).toEqual([
          ["NOVI import B", -40, journal!.id, false],
          ["NOVI import A", 120.5, journal!.id, false],
        ]);
      } finally {
        for (const lineId of done.ids)
          await t.call("account.bank.statement.line", "unlink", { ids: [lineId] });
      }
    },
  );

  it(
    "reconciles every open demo statement line of a bank account, then undoes them",
    { timeout: 180_000 },
    async () => {
      const t = await session("admin");
      const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const [journal] = await t.call<{ id: number }[]>("account.journal", "search_read", {
        kwargs: {
          domain: [
            ["type", "=", "bank"],
            ["company_id", "=", company],
          ],
          fields: ["id"],
          limit: 1,
        },
      });
      const { lines } = await loadStatementLines(rpc, [
        ["journal_id", "=", journal!.id],
        ["is_reconciled", "=", false],
      ]);
      expect(lines.length).toBeGreaterThan(0);
      const accountOf = async (type: string) =>
        (
          await t.call<number[]>("account.account", "search", {
            kwargs: {
              domain: [
                ["account_type", "=", type],
                ["company_ids", "=", company],
              ],
              limit: 1,
            },
          })
        )[0]!;
      const income = await accountOf("income_other");
      const expense = await accountOf("expense");
      const done: StatementLine[] = [];
      try {
        for (const line of lines) {
          // as a user would: an item of exactly this amount if there is one, else the partner's
          // receivable/payable, else other income or an expense
          const exact = (await matchCandidates(rpc, line, { allPartners: true })).find(
            (c) => c.residual === line.amount && c.currencyId === line.currencyId,
          );
          if (exact) await matchItems(rpc, line, [exact.id]);
          else if (line.partner)
            await setStatementAccount(
              rpc,
              line,
              (await partnerAccount(rpc, line, line.amount > 0 ? "receivable" : "payable"))!,
            );
          else await setStatementAccount(rpc, line, line.amount > 0 ? income : expense);
          done.push(line);
          expect((await loadStatementLine(rpc, line.id)).reconciled).toBe(true);
        }
        const { length } = await loadStatementLines(rpc, [
          ["journal_id", "=", journal!.id],
          ["is_reconciled", "=", false],
        ]);
        expect(length).toBe(0);
      } finally {
        for (const line of done) await undoReconciliation(rpc, line);
      }
      const { length } = await loadStatementLines(rpc, [
        ["journal_id", "=", journal!.id],
        ["is_reconciled", "=", false],
      ]);
      expect(length).toBe(lines.length);
    },
  );
});
