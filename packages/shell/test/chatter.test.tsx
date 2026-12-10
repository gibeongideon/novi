/**
 * A record's discussion (P3.7): messages from Odoo's thread newest first with a sanitized body,
 * a note logged through Odoo's post route, a reaction, and following the record.
 */
import { Chatter } from "@novi/chatter";
import { EngineProvider, type SessionTransport } from "@novi/engine";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const thread = (following: boolean) => ({
  "mail.thread": [
    {
      id: 3,
      model: "sale.order",
      hasWriteAccess: true,
      followersCount: following ? 1 : 0,
      selfFollower: following ? 9 : false,
    },
  ],
  "mail.followers": following
    ? [{ id: 9, partner_id: 5, name: "Ann Lee", thread: { id: 3, model: "sale.order" } }]
    : [],
  "mail.message": [
    {
      id: 10,
      body: ["markup", "<p>Hello <script>alert(1)</script>team</p>"],
      date: "2026-12-09 10:00:00",
      message_type: "comment",
      subtype_id: 2,
      author_id: 5,
      thread: { id: 3, model: "sale.order" },
      reactions: [],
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
});

describe("discussion (P3.7)", () => {
  it("lists messages, logs a note, reacts and follows", async () => {
    let following = false;
    const route = vi.fn(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/mail/store") return thread(following);
      if (path === "/mail/message/post") return { message_id: 12 };
      if (path === "/mail/message/reaction") return {};
      if (path === "/mail/thread/subscribe") {
        following = true;
        return {};
      }
      throw new Error(`${path} ${JSON.stringify(params)}`);
    });
    const transport = {
      getSessionInfo: async () => ({
        uid: 2,
        partner_id: 5,
        storeData: { Store: { mt_note: 2 } },
        user_context: { lang: "en_US", tz: "UTC" },
      }),
      call: async () => [],
      loadAction: async () => ({}),
      route,
    } as unknown as SessionTransport;
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <Chatter
              model="sale.order"
              id={3}
              onAction={() => {}}
              onError={(e) => {
                throw e;
              }}
            />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    const panel = screen.getByRole("region", { name: "Discussion" });
    const items = await within(panel).findAllByRole("listitem");
    expect(items[0]!.textContent).toContain("Sales Order");
    expect(items[0]!.textContent).toContain("Quotation confirmed");
    expect(items[1]!.textContent).toContain("Hello team");
    expect(items[1]!.textContent).toContain("note");
    expect(panel.querySelector("script")).toBeNull();

    // log a note
    await userEvent.click(within(panel).getByRole("button", { name: "Log note" }));
    await userEvent.type(within(panel).getByRole("textbox", { name: /internal note/ }), "Call <them>");
    await userEvent.click(within(panel).getByRole("button", { name: "Log" }));
    await waitFor(() => expect(route).toHaveBeenCalledWith("/mail/message/post", expect.anything()));
    const post = route.mock.calls.find((c) => c[0] === "/mail/message/post")![1] as {
      post_data: Record<string, unknown>;
    };
    expect(post.post_data).toMatchObject({ body: "Call &lt;them&gt;", subtype_xmlid: "mail.mt_note" });

    // react to one's own message
    await userEvent.click(within(items[1]!).getByRole("button", { name: "Add a reaction" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "👍" }));
    await waitFor(() =>
      expect(route).toHaveBeenCalledWith("/mail/message/reaction", {
        message_id: 10,
        content: "👍",
        action: "add",
      }),
    );

    // follow the record
    await userEvent.click(within(panel).getByRole("button", { name: "Follow" }));
    expect(await within(panel).findByRole("button", { name: "Following" })).toBeTruthy();
    expect(route).toHaveBeenCalledWith("/mail/thread/subscribe", {
      res_model: "sale.order",
      res_id: 3,
      partner_ids: [5],
    });
  });
});
