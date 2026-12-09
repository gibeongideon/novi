/**
 * The activity view (P3.4): records against activity types from Odoo's `get_activity_data`, a cell
 * listing its activities to mark done (with feedback), and planning one through Odoo's wizard.
 */
import { ActivityMatrix, EngineProvider, type Rpc, type SessionTransport } from "@novi/engine";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { ActivityView } from "@novi/views";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async () => [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

const data = {
  activity_types: [
    { id: 1, name: "Email" },
    { id: 2, name: "Call" },
  ],
  activity_res_ids: [7],
  grouped_activities: {
    7: {
      1: {
        ids: [40],
        state: "overdue",
        count_by_state: { overdue: 1 },
        reporting_date: "2026-11-09",
        summaries: ["Send quote"],
      },
    },
  },
};

describe("activity view (P3.4)", () => {
  it("shows a record's activities by type, marks one done and plans another", async () => {
    const rpc = vi.fn(async (_model: string, method: string) => {
      if (method === "get_activity_data") return data;
      if (method === "web_search_read")
        return { records: [{ id: 7, display_name: "5 VP Chairs" }], length: 1 };
      if (method === "web_read")
        return [
          {
            id: 40,
            summary: "Send quote",
            note: "",
            date_deadline: "2026-11-09",
            state: "overdue",
            can_write: true,
          },
        ];
      return true;
    }) as unknown as Rpc;
    const activity = await new ActivityMatrix(rpc, {
      model: "crm.lead",
      domain: [],
      context: {},
      limit: 100,
    }).load();
    const onAction = vi.fn();
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <ActivityView activity={activity} onAction={onAction} />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    expect(screen.getByRole("columnheader", { name: "Email" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: /5 VP Chairs/ })).toBeTruthy();

    // an empty cell plans that type through Odoo's wizard
    await userEvent.click(screen.getByRole("button", { name: "Schedule Call on 5 VP Chairs" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        res_model: "mail.activity.schedule",
        target: "new",
        context: expect.objectContaining({ active_ids: [7], default_activity_type_id: 2 }),
      }),
    );

    // a cell lists its activities; one is marked done with what came of it
    await userEvent.click(screen.getByRole("button", { name: "Email activities of 5 VP Chairs" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("button", { name: "Mark done" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: /What came of it/ }), "Sent");
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(rpc).toHaveBeenCalledWith(
      "mail.activity",
      "action_feedback",
      expect.objectContaining({ ids: [40], kwargs: expect.objectContaining({ feedback: "Sent" }) }),
    );
  });
});
