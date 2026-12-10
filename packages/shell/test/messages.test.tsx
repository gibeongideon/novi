/**
 * A record's discussion (P3.7.2): messages from Odoo's thread, newest first, with author, time and
 * a sanitized body; field changes shown muted with their subtype.
 */
import { Messages } from "@novi/chatter";
import { EngineProvider, type SessionTransport } from "@novi/engine";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

describe("discussion (P3.7.2)", () => {
  it("lists the record's messages newest first", async () => {
    const route = vi.fn(async () => ({
      "mail.thread": [{ id: 3, model: "sale.order", hasWriteAccess: true, followersCount: 0 }],
      "mail.message": [
        {
          id: 10,
          body: ["markup", "<p>Hello <script>alert(1)</script>team</p>"],
          date: "2026-12-09 10:00:00",
          message_type: "comment",
          subtype_id: 1,
          author_id: 5,
          thread: { id: 3, model: "sale.order" },
        },
        {
          id: 11,
          body: ["markup", "<div>Quotation → <b>Sales Order</b></div>"],
          date: "2026-12-09 11:00:00",
          message_type: "tracking",
          subtype_id: 41,
          author_id: 5,
          thread: { id: 3, model: "sale.order" },
        },
      ],
      "mail.message.subtype": [{ id: 41, description: "Quotation confirmed" }],
      "res.partner": [{ id: 5, name: "Ann Lee" }],
    }));
    const transport = {
      getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US", tz: "UTC" } }),
      call: async () => [],
      loadAction: async () => ({}),
      route,
    } as unknown as SessionTransport;
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <Messages model="sale.order" id={3} />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    const panel = screen.getByRole("region", { name: "Discussion" });
    const items = await within(panel).findAllByRole("listitem");
    expect(items[0]!.textContent).toContain("Sales Order");
    expect(items[0]!.textContent).toContain("Quotation confirmed");
    expect(items[1]!.textContent).toContain("Hello team");
    expect(panel.querySelector("script")).toBeNull();
    expect(within(panel).getAllByText("Ann Lee")).toHaveLength(2);
    expect(route).toHaveBeenCalledWith("/mail/store", expect.anything());
  });
});
