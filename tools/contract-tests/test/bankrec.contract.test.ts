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
  type Rpc,
  setStatementAccount,
  setStatementPartner,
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
});
