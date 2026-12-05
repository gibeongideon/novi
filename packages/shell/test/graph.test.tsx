/**
 * The graph view (P3.3): bars from Odoo's groups, the chart type and measure switched, the figures
 * as a table, and a bar opening exactly its records.
 */
import { EngineProvider, GraphChart, type Rpc, type SessionTransport } from "@novi/engine";
import type { FieldMeta } from "@novi/odoo-meta";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { GraphView } from "@novi/views";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const fields = {
  team_id: { type: "many2one", string: "Sales Team", relation: "crm.team", store: true },
  qty: { type: "float", string: "Quantity", aggregator: "sum", store: true },
} as unknown as Record<string, FieldMeta>;

const answer = [
  { team_id: [1, "Europe"], __count: 2, "qty:sum": 5, __extra_domain: [["team_id", "=", 1]] },
  { team_id: false, __count: 1, "qty:sum": 3, __extra_domain: [["team_id", "=", false]] },
];

const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async () => [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

describe("graph view (P3.3)", () => {
  it("draws bars, switches type and measure, shows a table and opens a bar's records", async () => {
    const rpc = vi.fn(async () => answer) as unknown as Rpc;
    const graph = new GraphChart(rpc, {
      model: "sale.report",
      fields,
      domain: [],
      context: {},
      groupBy: ["team_id"],
      measure: "__count",
      mode: "bar",
      stacked: true,
      cumulated: false,
      order: null,
    });
    await graph.load();
    const onOpen = vi.fn();
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <GraphView graph={graph} title="Sales" onOpen={onOpen} />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    const chart = screen.getByRole("group", { name: "Sales" });
    // a bar per team, the group without one named as such; each opens its records
    await userEvent.click(within(chart).getByRole("button", { name: "Open the records of Europe" }));
    expect(onOpen).toHaveBeenCalledWith([["team_id", "=", 1]], "Europe");
    expect(within(chart).getByRole("button", { name: "Open the records of None" })).toBeTruthy();

    // the figures as a table
    await userEvent.click(screen.getByRole("button", { name: "Show as table" }));
    const europe = screen.getByRole("rowheader", { name: "Europe" }).closest("tr")!;
    expect(within(europe).getByRole("cell").textContent).toBe("2");

    // a line is not opened (as Odoo), a pie is; no new request for either
    await userEvent.click(screen.getByRole("button", { name: "Show as table" }));
    await userEvent.click(screen.getByRole("button", { name: "Lines" }));
    expect(screen.queryByRole("button", { name: /Open the records/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Pie" }));
    expect(screen.getByRole("button", { name: "Open the records of Europe" })).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);

    // another measure: asked again with its aggregate
    await userEvent.click(screen.getByRole("button", { name: "Count" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Quantity" }));
    expect(rpc).toHaveBeenLastCalledWith(
      "sale.report",
      "formatted_read_group",
      expect.objectContaining({ kwargs: expect.objectContaining({ aggregates: ["__count", "qty:sum"] }) }),
    );
  });
});
