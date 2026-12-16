/**
 * P5.6 "Done when", live: lock dates are set with Odoo's own Lock Dates wizard as NOVI opens it
 * (a dialog from the Closing menu), the wizard shows them when opened again, and Odoo refuses
 * to post into the locked period. The test locks a long-past year and clears it afterwards.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P5.6 lock dates, live", () => {
  it(
    "locks a period through Odoo's wizard, shows it, and refuses entries in it",
    { timeout: 90_000 },
    async () => {
      const t = await session("admin");
      const { rpc, am, form, button } = await viewFlow(t);
      const company = ((await t.getSessionInfo()).user_companies as { current_company: number })
        .current_company;
      const [before] = await t.call<[{ fiscalyear_lock_date: string | false }]>("res.company", "read", {
        ids: [company],
        kwargs: { fields: ["fiscalyear_lock_date"] },
      });
      expect(before.fiscalyear_lock_date).toBe(false); // the demo company has no lock to disturb
      const menu = await am.resolve("account_accountant.action_view_account_change_lock_date");
      expect(menu.kind === "window" && menu.action.target).toBe("new"); // a dialog, NOVI's wizard
      const made: number[] = [];
      try {
        const wizard = await OdooRecord.createWithDefaults(
          rpc,
          await form("account.change.lock.date", false, {}),
        );
        wizard.update({ fiscalyear_lock_date: "2020-12-31" });
        await wizard.idle();
        expect(
          await am.executeButton(
            wizard,
            button(wizard, (b) => b.name === "change_lock_date"),
          ),
        ).toEqual({
          kind: "close",
        });

        // shown: the wizard opens with the lock date
        const again = await OdooRecord.createWithDefaults(
          rpc,
          await form("account.change.lock.date", false, {}),
        );
        expect(again.values.fiscalyear_lock_date).toBe("2020-12-31");

        // enforced: an entry dated in the locked year can't be posted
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
        const move = await OdooRecord.createWithDefaults(
          rpc,
          await form("account.move", false, { default_move_type: "entry" }),
        );
        move.update({ date: "2020-06-30" });
        await move.idle();
        const debit = await move.list("line_ids").addWithDefaults();
        debit.update({ account_id: await account("expense"), debit: 10 });
        await move.idle();
        const credit = await move.list("line_ids").addWithDefaults();
        credit.update({ account_id: await account("liability_current") });
        await move.idle();
        const saved = await move.save().catch(() => false);
        if (saved) made.push(move.id!);
        const refused = saved
          ? await am
              .executeButton(
                move,
                button(move, (b) => b.name === "action_post"),
              )
              .then(
                async () => {
                  const [{ state, date }] = await t.call<[{ state: string; date: string }]>(
                    "account.move",
                    "read",
                    {
                      ids: [move.id!],
                      kwargs: { fields: ["state", "date"] },
                    },
                  );
                  // Odoo may instead move the entry to the first open date: never into the locked year
                  return state === "posted" && date <= "2020-12-31" ? "" : `moved:${date}`;
                },
                (e: Error) => e.message,
              )
          : "not saved";
        // Odoo 20 posts it on the first date after the lock instead, never in the locked year
        expect(refused).toMatch(/^moved:2021-/);
      } finally {
        for (const id of made) {
          await t.call("account.move", "button_draft", { ids: [id] }).catch(() => undefined);
          await t.call("account.move", "unlink", { ids: [id] }).catch(() => undefined);
        }
        await t.call("res.company", "write", {
          ids: [company],
          kwargs: { vals: { fiscalyear_lock_date: false } },
        });
      }
    },
  );
});
