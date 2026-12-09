/**
 * The import dialog (P3.5.2–3): a file read by Odoo, columns into Odoo's proposed fields, a test
 * whose error shows on its column and record, then a clean import reported done.
 */
import { EngineProvider, type SessionTransport } from "@novi/engine";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { ImportDialog } from "@novi/views";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const preview = {
  fields: [
    { name: "name", string: "Name", type: "char", required: true, fields: [] },
    {
      name: "country_id",
      string: "Country",
      type: "many2one",
      fields: [{ name: "id", string: "External ID", type: "id" }],
    },
  ],
  matches: { 0: ["name"], 1: ["country_id"] },
  headers: ["name", "country"],
  preview: [["Acme"], ["Nowhere"]],
  num_rows: 2,
  options: { separator: "," },
};

describe("import dialog (P3.5.2)", () => {
  it("tests a file, shows Odoo's error on its column, then imports after a fix", async () => {
    let fixed = false;
    const call = vi.fn(async (_model: string, method: string, args: { kwargs?: Record<string, unknown> }) => {
      if (method === "web_save") return [{ id: 9 }];
      if (method === "parse_preview") return preview;
      if (method === "execute_import") {
        const fields = args.kwargs!.fields as (string | false)[];
        fixed = fields[1] === false;
        return fixed
          ? { ids: [41], messages: [], nextrow: 0 }
          : {
              ids: false,
              messages: [
                {
                  type: "error",
                  message: "No country 'Nowhere'",
                  field: "country_id",
                  rows: { from: 0, to: 0 },
                },
              ],
            };
      }
      throw new Error(method);
    });
    const transport = {
      getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
      call,
      loadAction: async () => ({}),
    } as unknown as SessionTransport;
    const onDone = vi.fn();
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <ImportDialog
              model="res.partner"
              context={{}}
              onDone={onDone}
              onClose={() => undefined}
              onError={(e) => {
                throw e;
              }}
            />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    const file = new File(["name,country\nAcme,Nowhere\n"], "c.csv", { type: "text/csv" });
    await userEvent.upload(screen.getByLabelText(/Choose a CSV/), file);
    const country = await screen.findByRole("combobox", { name: "Field for the column country" });
    expect((country as HTMLSelectElement).value).toBe("country_id");

    await userEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(await screen.findByText("Record 1: No country 'Nowhere'")).toBeTruthy();
    expect(call).toHaveBeenLastCalledWith(
      "base_import.import",
      "execute_import",
      expect.objectContaining({ ids: [9], kwargs: expect.objectContaining({ dryrun: true }) }),
    );

    await userEvent.selectOptions(country, "");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith([41]));
  });
});
