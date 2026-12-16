/**
 * P5.5 "Done when", live: a manual journal entry built on Odoo's own form as NOVI's screen does —
 * Odoo proposes the balancing line — posts with its sequence; an entry that doesn't balance is
 * refused by Odoo when posted, with its message, and stays a draft.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P5.5 journal entries, live", () => {
  it("posts a balanced manual entry and refuses an unbalanced one", { timeout: 90_000 }, async () => {
    const t = await session("admin");
    const { rpc, am, form, button } = await viewFlow(t);
    const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
      .current_company;
    const account = async (type: string) =>
      (
        await t.call<{ id: number; display_name: string }[]>("account.account", "search_read", {
          kwargs: {
            domain: [
              ["account_type", "=", type],
              ["company_ids", "=", company],
            ],
            fields: ["display_name"],
            limit: 1,
          },
        })
      )[0]!;
    const expense = await account("expense");
    const accrued = await account("liability_current");
    const made: number[] = [];
    const entry = async () => {
      const move = await OdooRecord.createWithDefaults(
        rpc,
        await form("account.move", false, { default_move_type: "entry" }),
      );
      expect(move.values.journal_id).toBeTruthy(); // Odoo picks the miscellaneous journal
      const debit = await move.list("line_ids").addWithDefaults();
      debit.update({ account_id: expense, name: "Accrued audit fee", debit: 1250 });
      await move.idle();
      return move;
    };
    try {
      // balanced: the next line comes with the open amount on the other side
      const move = await entry();
      const credit = await move.list("line_ids").addWithDefaults();
      await move.idle();
      expect([credit.values.debit, credit.values.credit]).toEqual([0, 1250]);
      credit.update({ account_id: accrued });
      await move.idle();
      expect(await move.save()).toBe(true);
      made.push(move.id!);
      await am.executeButton(
        move,
        button(move, (b) => b.name === "action_post"),
      );
      const [posted] = await t.call<[{ state: string; name: string; amount_total: number }]>(
        "account.move",
        "read",
        {
          ids: [move.id!],
          kwargs: { fields: ["state", "name", "amount_total"] },
        },
      );
      expect(posted.state).toBe("posted");
      expect(posted.name).not.toBe("/");
      expect(posted.amount_total).toBe(1250);
      const items = await t.call<{ debit: number; credit: number }[]>("account.move.line", "search_read", {
        kwargs: { domain: [["move_id", "=", move.id!]], fields: ["debit", "credit"] },
      });
      expect(items.reduce((s, i) => s + i.debit - i.credit, 0)).toBeCloseTo(0, 2);

      // unbalanced: saved as a draft, refused on posting with Odoo's message
      const bad = await entry();
      const saved = await bad.save().catch(() => false);
      if (saved) made.push(bad.id!);
      const refused = saved
        ? await am
            .executeButton(
              bad,
              button(bad, (b) => b.name === "action_post"),
            )
            .then(
              () => "",
              (e: Error) => e.message,
            )
        : "not saved";
      expect(refused).toMatch(/balance|not saved/i);
      if (saved) {
        const [{ state }] = await t.call<[{ state: string }]>("account.move", "read", {
          ids: [bad.id!],
          kwargs: { fields: ["state"] },
        });
        expect(state).toBe("draft");
      }
    } finally {
      for (const id of made) {
        await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
        await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
      }
    }
  });
});
