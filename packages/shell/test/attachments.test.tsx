/**
 * A record's files (P3.6.2–3): listed from Odoo's thread, one added (Odoo's upload route), one
 * previewed, one removed after confirming (Odoo's delete route, kept on its messages).
 */
import { Attachments } from "@novi/chatter";
import { EngineProvider, type SessionTransport } from "@novi/engine";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const doc = {
  id: 7,
  name: "quote.pdf",
  mimetype: "application/pdf",
  file_size: 4096,
  create_date: "2026-12-09 10:00:00",
  type: "binary",
};

describe("attachments (P3.6.2)", () => {
  it("lists, adds, previews and removes a record's files", async () => {
    const route = vi.fn(async (path: string) => {
      if (path === "/mail/store")
        return {
          "mail.thread": [{ id: 3, model: "sale.order", attachments: [7], hasWriteAccess: true }],
          "ir.attachment": [doc],
        };
      if (path === "/mail/attachment/delete") return { kept_attachment_ids: [] };
      throw new Error(path);
    });
    const postForm = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              store_data: {
                "ir.attachment": [
                  { id: 8, name: "photo.png", mimetype: "image/png", file_size: 2048, type: "binary" },
                ],
              },
            },
          }),
        ),
    );
    const transport = {
      getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US", tz: "UTC" } }),
      call: async () => [],
      loadAction: async () => ({}),
      route,
      postForm,
    } as unknown as SessionTransport;
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <Attachments
              model="sale.order"
              id={3}
              onError={(e) => {
                throw e;
              }}
            />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    const panel = screen.getByRole("region", { name: "Files" });
    expect(await within(panel).findByText("quote.pdf")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Download quote.pdf" }).getAttribute("href")).toBe(
      "/web/content/7?download=true",
    );

    const file = new File(["png"], "photo.png", { type: "image/png" });
    await userEvent.upload(panel.querySelector("input[type=file]") as HTMLInputElement, file);
    expect(await within(panel).findByText("photo.png")).toBeTruthy();
    const [path, form] = postForm.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(path).toBe("/mail/attachment/upload");
    expect(form).toMatchObject({ thread_id: "3", thread_model: "sale.order", ufile: file });

    await userEvent.click(within(panel).getByRole("button", { name: "Preview quote.pdf" }));
    const preview = await screen.findByRole("dialog");
    expect(within(preview).getByTitle("quote.pdf").getAttribute("src")).toBe("/web/content/7");
    await userEvent.keyboard("{Escape}");

    await userEvent.click(within(panel).getByRole("button", { name: "Remove quote.pdf" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(panel).queryByText("quote.pdf")).toBeNull());
    expect(route).toHaveBeenLastCalledWith("/mail/attachment/delete", {
      access_token_by_attachment_id: { 7: null },
      keep_on_messages: true,
    });
  });
});
