/**
 * The pivot table (P3.2): headers from Odoo's grouping sets, totals, collapse, break down by a
 * field (a new request), and a cell opening exactly its records.
 */
import { EngineProvider, PivotTable, type Rpc, type SessionTransport } from "@novi/engine";
import type { FieldMeta } from "@novi/odoo-meta";
import { I18nProvider } from "@novi/ui";
import { PivotView } from "@novi/views";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const fields = {
  team_id: { type: "many2one", string: "Sales Team", relation: "crm.team", store: true },
  date: { type: "date", string: "Date", store: true },
  amount: {
    type: "monetary",
    string: "Amount",
    currency_field: "currency_id",
    aggregator: "sum",
    store: true,
  },
  currency_id: { type: "many2one", string: "Currency", relation: "res.currency", store: true },
} as unknown as Record<string, FieldMeta>;

const money = (n: number) => ({
  "amount:sum": n,
  "currency_id:array_agg_distinct": [1],
  "amount:sum_currency": n,
});
const answer = [
  [{ __count: 3, ...money(300), __extra_domain: [] }],
  [
    { team_id: [1, "Europe"], __count: 2, ...money(200), __extra_domain: [["team_id", "=", 1]] },
    { team_id: false, __count: 1, ...money(100), __extra_domain: [["team_id", "=", false]] },
  ],
];

const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async () => [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

describe("pivot table (P3.2)", () => {
  it("shows groups and totals, collapses, breaks down and opens a cell's records", async () => {
    const rpc = vi.fn(async () => answer) as unknown as Rpc;
    const pivot = new PivotTable(rpc, {
      model: "sale.report",
      fields,
      domain: [["state", "!=", "cancel"]],
      context: {},
      rows: ["team_id"],
      cols: [],
      measures: ["amount", "__count"],
    });
    await pivot.load();
    expect(rpc).toHaveBeenCalledWith(
      "sale.report",
      "formatted_read_grouping_sets",
      expect.objectContaining({
        kwargs: expect.objectContaining({
          grouping_sets: [[], ["team_id"]],
          aggregates: ["amount:sum", "currency_id:array_agg_distinct", "amount:sum_currency", "__count"],
        }),
      }),
    );
    const onOpen = vi.fn();
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <PivotView pivot={pivot} onOpen={onOpen} />
        </I18nProvider>
      </EngineProvider>,
    );
    const rowHeader = (name: string) => screen.getByRole("rowheader", { name: new RegExp(name) });
    expect(rowHeader("Europe")).toBeTruthy();
    expect(rowHeader("None")).toBeTruthy(); // a group without a team
    const europe = rowHeader("Europe").closest("tr")!;
    expect(
      within(europe)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual([expect.stringContaining("200"), "2"]);

    // a cell opens its records: Odoo's own domain of the group, and what it is in words
    await userEvent.click(
      within(europe).getByRole("button", { name: "Open the records of Europe (Amount)" }),
    );
    expect(onOpen).toHaveBeenCalledWith([["team_id", "=", 1]], "Europe");

    // collapsing the total hides the teams, without asking Odoo again
    await userEvent.click(screen.getByRole("button", { name: "Collapse Total" }));
    expect(screen.queryByRole("rowheader", { name: /Europe/ })).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);

    // a team broken down by date: a new level, one request
    await userEvent.click(within(rowHeader("Total")).getByRole("button", { name: "Expand Total" }));
    await userEvent.click(within(rowHeader("Europe")).getByRole("button"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Date" }));
    expect(pivot.rows).toEqual(["team_id", "date:month"]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
