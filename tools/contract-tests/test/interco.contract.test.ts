/**
 * P5.9.2, live: accounting follows the company switcher. With one company active, invoices,
 * journal cards and reports show only that company; with several, Odoo's reports consolidate
 * them and the dashboard figures add up to each company's own.
 */
import { allowedCompanies, loadAccountingKpis, loadJournalCards, openReport } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P5.9.2 companies in accounting, live", () => {
  it(
    "scopes invoices, journals, reports and figures to the active companies",
    { timeout: 120_000 },
    async () => {
      const t = await session("admin");
      const info = await t.getSessionInfo();
      const allowed = allowedCompanies(info);
      const companies = allowed.map((c) => c.id);
      const name = (id: number) => allowed.find((c) => c.id === id)!.name;
      expect(companies.length).toBeGreaterThan(1);
      const rpc = ((model: string, method: string, call: object) => t.call(model, method, call)) as never;
      const [pl] = await t.call<{ id: number }[]>("account.report", "search_read", {
        kwargs: {
          domain: [
            ["name", "=", "Profit and Loss"],
            ["root_report_id", "=", false],
          ],
          fields: ["id"],
        },
      });
      const as = async (ids: number[]) => {
        t.setContext({ allowed_company_ids: ids });
        const moves = await t.call<{ company_id: [number, string] }[]>("account.move", "search_read", {
          kwargs: { domain: [["move_type", "=", "out_invoice"]], fields: ["company_id"] },
        });
        const cards = await loadJournalCards(rpc);
        const report = await openReport(rpc, pl!.id);
        const kpis = await loadAccountingKpis(rpc);
        return {
          moves: new Set(moves.map((m) => m.company_id[0])),
          cards: new Set(cards.map((c) => c.company)),
          report: (report.options.companies as { id: number }[]).map((c) => c.id).sort(),
          kpis: Object.fromEntries(kpis.map((k) => [k.key, k.value ?? 0])),
        };
      };
      try {
        const each = [];
        for (const c of companies) {
          const seen = await as([c]);
          for (const id of seen.moves) expect(id, `invoices of ${c}`).toBe(c);
          for (const n of seen.cards) expect(n, `journals of ${c}`).toBe(name(c));
          expect(seen.report).toEqual([c]);
          each.push(seen.kpis);
        }
        const all = await as(companies);
        expect(all.report).toEqual([...companies].sort()); // Odoo's consolidated report
        for (const key of Object.keys(all.kpis))
          expect(all.kpis[key], key).toBeCloseTo(
            each.reduce((n, k) => n + (k[key] ?? 0), 0),
            2,
          );
      } finally {
        t.setContext({
          allowed_company_ids: [(info.user_companies as { current_company: number }).current_company],
        });
      }
    },
  );
});
