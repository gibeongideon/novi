/**
 * The export dialog (P3.5.1): the list's columns chosen at first, a relation's fields added, and the
 * file asked of Odoo with exactly those fields for the selected records.
 */
import { EngineProvider, type SessionTransport } from "@novi/engine";
import type { ListSchema } from "@novi/odoo-meta";
import { I18nProvider, TooltipProvider } from "@novi/ui";
import { ExportDialog } from "@novi/views";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const fields = [
  { id: "name", string: "Name", value: "name", field_type: "char", children: false },
  { id: "email", string: "Email", value: "email", field_type: "char", children: false },
  {
    id: "country_id",
    string: "Country",
    value: "country_id/id",
    field_type: "many2one",
    children: true,
    params: { model: "res.country", prefix: "country_id", name: "Country" },
  },
];
const countryFields = [
  { id: "country_id/code", string: "Country/Code", value: "country_id/code", children: false },
];

describe("export dialog (P3.5.1)", () => {
  it("starts with the list's columns and exports the chosen fields of the selection", async () => {
    const route = vi.fn(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/web/export/formats")
        return [
          { tag: "xlsx", label: "Excel" },
          { tag: "csv", label: "CSV" },
        ];
      if (path === "/web/export/get_fields") return params?.prefix ? countryFields : fields;
      throw new Error(path);
    });
    const postForm = vi.fn(
      async () =>
        new Response("x", { headers: { "Content-Disposition": 'attachment; filename="Contact.xlsx"' } }),
    );
    const transport = {
      getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
      call: async () => [],
      loadAction: async () => ({}),
      route,
      postForm,
    } as unknown as SessionTransport;
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const schema = {
      viewType: "list",
      fields: { name: { type: "char", string: "Name" }, email: { type: "char", string: "Email" } },
      columns: [
        { type: "field", name: "name" },
        { type: "field", name: "email", optional: "hide" },
      ],
    } as unknown as ListSchema;
    const onClose = vi.fn();
    render(
      <EngineProvider transport={transport} db="t">
        <I18nProvider>
          <TooltipProvider>
            <ExportDialog
              target={{ model: "res.partner", ids: [1, 2], domain: [], context: {} }}
              list={{ schema, evalContext: {} }}
              onClose={onClose}
              onError={(e) => {
                throw e;
              }}
            />
          </TooltipProvider>
        </I18nProvider>
      </EngineProvider>,
    );
    // the visible column only (email is a hidden optional column)
    const chosen = await screen.findByRole("region", { name: "Fields to export" });
    expect(await within(chosen).findByText("Name")).toBeTruthy();
    expect(within(chosen).queryByText("Email")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Show the fields of Country" }));
    await userEvent.click(await screen.findByRole("button", { name: "Add Country/Code" }));
    await userEvent.click(screen.getByRole("radio", { name: "CSV" }));
    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    expect(postForm).toHaveBeenCalledTimes(1);
    const [path, form] = postForm.mock.calls[0] as unknown as [string, { data: string }];
    expect(path).toBe("/web/export/csv");
    expect(JSON.parse(form.data)).toMatchObject({
      model: "res.partner",
      ids: [1, 2],
      import_compat: false,
      fields: [{ name: "name" }, { name: "country_id/code" }],
    });
    expect(onClose).toHaveBeenCalled();
  });
});
