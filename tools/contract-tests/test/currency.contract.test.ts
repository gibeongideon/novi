/**
 * P5.9.1 "Done when", live: invoices and payments in a foreign currency through Odoo's own form
 * and wizard, as NOVI's screens run them, and the exchange difference Odoo books when an invoice
 * is settled at another rate. The test activates EUR with two rates of its own (0.8 EUR per USD
 * for a month ago, 0.9 for today) and puts everything back afterwards.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

const cents = (n: number) => Math.round(n * 100) / 100;
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe.runIf(odooUp)("P5.9 foreign currency, live", () => {
  it(
    "invoices in EUR at the invoice date's rate, pays in EUR or USD, and books the exchange difference",
    { timeout: 120_000 },
    async () => {
      const t = await session("admin");
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const [eur] = await t.call<{ id: number; active: boolean; display_name: string }[]>(
        "res.currency",
        "search_read",
        {
          kwargs: {
            domain: [
              ["name", "=", "EUR"],
              ["active", "in", [true, false]],
            ],
            fields: ["active", "display_name"],
          },
        },
      );
      const then = day(-30);
      const now = day();
      // Odoo 20 applies a rate from the day after its date (`name < date`)
      const rateDays = [day(-31), day(-1)];
      const old = await t.call<number[]>("res.currency.rate", "search", {
        kwargs: {
          domain: [
            ["currency_id", "=", eur!.id],
            ["company_id", "=", company],
            ["name", "in", rateDays],
          ],
        },
      });
      expect(old).toEqual([]); // no rate of the user's to disturb
      // activating a currency turns Odoo's Pricelists setting on (multi-currency sales need it)
      const pricelists = async () =>
        (
          await t.call<{ group_product_pricelist: boolean }>("res.config.settings", "default_get", {
            kwargs: { fields: ["group_product_pricelist"] },
          })
        ).group_product_pricelist;
      const hadPricelists = await pricelists();
      const rates: number[] = [];
      const made: number[] = [];
      try {
        if (!eur!.active)
          await t.call("res.currency", "write", { ids: [eur!.id], kwargs: { vals: { active: true } } });
        for (const [name, rate] of [
          [rateDays[0], 0.8],
          [rateDays[1], 0.9],
        ] as const) {
          const [{ id }] = await t.call<[{ id: number }]>("res.currency.rate", "web_save", {
            ids: [],
            kwargs: { vals: { currency_id: eur!.id, company_id: company, name, rate }, specification: {} },
          });
          rates.push(id);
        }
        const flow = await viewFlow(t); // views read after EUR is on: the currency field shows
        const mine = ["company_id", "in", [false, company]];
        const [partner] = await t.call<{ id: number; display_name: string }[]>("res.partner", "search_read", {
          kwargs: { domain: [["is_company", "=", true], mine], fields: ["display_name"], limit: 1 },
        });
        const [product] = await t.call<{ id: number; display_name: string }[]>(
          "product.product",
          "search_read",
          { kwargs: { domain: [["sale_ok", "=", true], mine], fields: ["display_name"], limit: 1 } },
        );
        const post = async (moveType: string, date: string) => {
          const move = await OdooRecord.createWithDefaults(
            flow.rpc,
            await flow.form("account.move", false, { default_move_type: moveType }),
          );
          move.update({ partner_id: partner, invoice_date: date, currency_id: eur });
          await move.idle();
          const line = await move.list("invoice_line_ids").addWithDefaults();
          line.update({ product_id: product });
          await move.idle();
          line.update({ quantity: 1, price_unit: 100 });
          line.list("tax_ids").replaceWith([]);
          await move.idle();
          expect(await move.save()).toBe(true);
          made.push(move.id!);
          await flow.am.executeButton(
            move,
            flow.button(move, (b) => b.name === "action_post"),
          );
          await move.reload();
          return move;
        };
        const read = async (id: number) =>
          (
            await t.call<
              [
                {
                  amount_total: number;
                  amount_total_signed: number;
                  amount_residual: number;
                  payment_state: string;
                },
              ]
            >("account.move", "read", {
              ids: [id],
              kwargs: { fields: ["amount_total", "amount_total_signed", "amount_residual", "payment_state"] },
            })
          )[0];

        // an invoice of 100 EUR a month ago: 125 USD at that day's rate
        const inv = await post("out_invoice", then);
        expect(await read(inv.id!)).toMatchObject({ amount_total: 100, amount_total_signed: 125 });

        // Register Payment proposes 100 EUR; in USD, today's value of it (100 / 0.9)
        const d = await flow.am.executeButton(
          inv,
          flow.button(inv, (b) => b.name === "action_register_payment"),
        );
        const wizard = await flow.open(d);
        expect(wizard.values.currency_id).toMatchObject({ id: eur!.id });
        expect(cents(Number(wizard.values.amount))).toBe(100);
        wizard.update({ currency_id: { id: 1, display_name: "USD" } });
        await wizard.idle();
        expect(cents(Number(wizard.values.amount))).toBe(111.11);

        // settled today by a credit note of 100 EUR (111.11 USD): Odoo books the 13.89 difference
        await post("out_refund", now);
        await inv.reload();
        type Info = { content: { id: number; amount: number; currency_id: number }[] };
        const credit = (inv.values.invoice_outstanding_credits_debits_widget as Info).content.find(
          (l) => cents(l.amount) === 100,
        );
        expect(credit).toBeTruthy(); // shown in the invoice's currency
        await flow.am.callMethod(inv, "js_assign_outstanding_line", { line_id: credit!.id });
        // settled in EUR (Odoo calls an invoice closed by a credit note "reversed")
        expect(await read(inv.id!)).toMatchObject({ amount_residual: 0, payment_state: "reversed" });
        const [{ expense_currency_exchange_account_id: loss }] = await t.call<
          [{ expense_currency_exchange_account_id: [number, string] }]
        >("res.company", "read", {
          ids: [company],
          kwargs: { fields: ["expense_currency_exchange_account_id"] },
        });
        const exchange = await t.call<{ debit: number; move_id: [number, string] }[]>(
          "account.move.line",
          "search_read",
          {
            kwargs: {
              domain: [
                ["account_id", "=", loss[0]],
                ["move_id.exchange_diff_partial_ids.debit_move_id.move_id", "=", inv.id!],
              ],
              fields: ["debit", "move_id"],
            },
          },
        );
        expect(exchange.map((l) => cents(l.debit))).toEqual([13.89]);
        made.push(...exchange.map((l) => l.move_id[0]));
      } finally {
        const lines = await t.call<number[]>("account.move.line", "search", {
          kwargs: {
            domain: [
              ["move_id", "in", made],
              ["reconciled", "=", true],
            ],
          },
        });
        if (lines.length)
          await t.call("account.move.line", "remove_move_reconcile", { ids: lines }).catch(() => undefined);
        const all = await t.call<number[]>("account.move", "search", {
          kwargs: { domain: ["|", ["id", "in", made], ["reversed_entry_id", "in", made]] },
        });
        for (const id of all.reverse()) {
          await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
          await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
        }
        await t.call("res.currency.rate", "unlink", { ids: rates });
        if (!eur!.active)
          await t.call("res.currency", "write", { ids: [eur!.id], kwargs: { vals: { active: false } } });
        if (!hadPricelists && (await pricelists())) {
          // off again as Settings does it (Odoo archives the pricelists it made)
          const [{ id }] = await t.call<[{ id: number }]>("res.config.settings", "web_save", {
            ids: [],
            kwargs: { vals: { group_product_pricelist: false }, specification: {} },
          });
          await t.call("res.config.settings", "execute", { ids: [id] });
        }
      }
    },
  );
});
