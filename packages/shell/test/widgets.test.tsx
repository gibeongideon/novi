/**
 * Field widgets (P2.13): each resolved through the registry by type and arch `widget`, as the
 * views resolve them, and driven like a user would.
 */
import { EngineProvider, type SessionTransport } from "@novi/engine";
import {
  type FieldProps,
  fieldRegistry,
  type RelationalActions,
  RelationalContext,
  sanitizeHtml,
} from "@novi/fields";
import { I18nProvider } from "@novi/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async (_model: string, method: string, c?: { kwargs?: { name?: string } }) =>
    method === "web_search_read"
      ? {
          records: [
            { id: 1, display_name: "Email" },
            { id: 2, display_name: "Phone" },
          ],
          length: 2,
        }
      : method === "name_create"
        ? [42, c?.kwargs?.name]
        : method === "web_name_search" && "urgent".startsWith(String(c?.kwargs?.name ?? "").toLowerCase())
          ? [{ id: 9, display_name: "Urgent" }]
          : [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

function show(
  type: string,
  widget: string | undefined,
  props: Partial<FieldProps>,
  relational?: RelationalActions,
) {
  const W = fieldRegistry.resolve(type, widget).component;
  const onChange = vi.fn();
  render(
    <EngineProvider transport={transport} db="t">
      <I18nProvider>
        <RelationalContext.Provider value={relational}>
          <W
            name="f"
            value={false}
            meta={{ type, string: "Field" } as never}
            options={{}}
            mode="edit"
            readonly={false}
            required={false}
            context={{}}
            label="Field"
            onChange={onChange}
            {...props}
          />
        </RelationalContext.Provider>
      </I18nProvider>
    </EngineProvider>,
  );
  return onChange;
}

const selection = [
  ["0", "Normal"],
  ["1", "Good"],
  ["2", "Very Good"],
];

describe("field widgets (P2.13)", () => {
  it("email, phone and url read as links", () => {
    show("char", "email", { value: "ann@example.com", mode: "read" });
    show("char", "phone", { value: "+254 700 000 000", mode: "read" });
    show("char", "url", { value: "example.com", mode: "read" });
    expect(screen.getByRole("link", { name: "ann@example.com" }).getAttribute("href")).toBe(
      "mailto:ann@example.com",
    );
    expect(screen.getByRole("link", { name: "+254 700 000 000" }).getAttribute("href")).toBe(
      "tel:+254700000000",
    );
    expect(screen.getByRole("link", { name: "example.com" }).getAttribute("href")).toBe(
      "https://example.com",
    );
  });

  it("percentage shows 0.15 as 15 and saves what is typed as a fraction", () => {
    const onChange = show("float", "percentage", { value: 0.15 });
    const input = screen.getByLabelText("Field") as HTMLInputElement;
    expect(input.value).toBe("15");
    fireEvent.change(input, { target: { value: "20" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(0.2);
  });

  it("float_time reads and types hours:minutes", () => {
    const onChange = show("float", "float_time", { value: 1.5 });
    const input = screen.getByLabelText("Field") as HTMLInputElement;
    expect(input.value).toBe("01:30");
    fireEvent.change(input, { target: { value: "2:15" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(2.25);
  });

  it("boolean_toggle is a switch", async () => {
    const onChange = show("boolean", "boolean_toggle", { value: false });
    await userEvent.click(screen.getByRole("switch", { name: "Field" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("radio shows every option", async () => {
    const onChange = show("selection", "radio", { meta: { type: "selection", selection } as never });
    await userEvent.click(screen.getByRole("radio", { name: "Good" }));
    expect(onChange).toHaveBeenCalledWith("1");
  });

  it("priority stars set a level, and clicking the current one clears it", async () => {
    const onChange = show("selection", "priority", {
      value: "1",
      mode: "read",
      meta: { type: "selection", selection } as never,
    });
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Very Good" }));
    expect(onChange).toHaveBeenLastCalledWith("2");
    await userEvent.click(screen.getByRole("button", { name: "Good" }));
    expect(onChange).toHaveBeenLastCalledWith("0");
  });

  it("many2many_tags removes a tag and adds one found by Odoo", async () => {
    const value = [{ id: 1, display_name: "VIP" }];
    const onChange = show("many2many", "many2many_tags", {
      value,
      meta: { type: "many2many", relation: "res.partner.category" } as never,
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove VIP" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await userEvent.type(screen.getByRole("combobox", { name: "Field" }), "urg");
    await userEvent.click(await screen.findByRole("option", { name: "Urgent" }));
    expect(onChange).toHaveBeenLastCalledWith([...value, { id: 9, display_name: "Urgent" }]);
  });

  it("unknown widgets use the type's widget", () => {
    expect(fieldRegistry.resolve("many2one", "some_future_widget").source).toBe("type");
  });

  it("many2one: create the typed name, create and edit, open; arch options turn them off", async () => {
    const relational = {
      open: vi.fn(),
      createAndEdit: vi.fn(async () => ({ id: 7, display_name: "Brand new" })),
    };
    const meta = { type: "many2one", string: "Customer", relation: "res.partner" } as never;
    const onChange = show(
      "many2one",
      undefined,
      { meta, value: { id: 3, display_name: "Acme" } },
      relational,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open Acme" }));
    expect(relational.open).toHaveBeenCalledWith("res.partner", 3, "Acme");
    const input = screen.getByRole("combobox", { name: "Field" });
    await userEvent.clear(input);
    await userEvent.type(input, "Zed");
    await userEvent.click(await screen.findByRole("option", { name: 'Create "Zed"' }));
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ id: 42, display_name: "Zed" }));
    await userEvent.clear(input);
    await userEvent.type(input, "Zoe");
    await userEvent.click(await screen.findByRole("option", { name: "Create and edit…" }));
    expect(relational.createAndEdit).toHaveBeenCalledWith("res.partner", { default_name: "Zoe" }, "Field");
    await vi.waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ id: 7, display_name: "Brand new" }));
  });

  it("many2one: no_create and no_open", async () => {
    const meta = { type: "many2one", string: "Customer", relation: "res.partner" } as never;
    show(
      "many2one",
      undefined,
      { meta, value: { id: 3, display_name: "Acme" }, options: { no_create: true, no_open: true } },
      { open: vi.fn(), createAndEdit: vi.fn() },
    );
    expect(screen.queryByRole("button", { name: "Open Acme" })).toBeNull();
    await userEvent.type(screen.getByRole("combobox", { name: "Field" }), "Zed");
    expect(screen.queryByRole("option", { name: /Create/ })).toBeNull();
  });

  it("account-tax-totals-field shows Odoo's subtotals, tax groups and total", () => {
    show("json", "account-tax-totals-field", {
      mode: "read",
      value: {
        currency_id: 1,
        has_tax_groups: true,
        same_tax_base: true,
        subtotals: [
          {
            name: "Untaxed Amount",
            base_amount_currency: 1740,
            tax_groups: [{ id: 1, group_name: "Tax 15%", tax_amount_currency: 261 }],
          },
        ],
        total_amount_currency: 2001,
      },
    });
    const text = document.querySelector("dl")!.textContent!;
    expect(text).toContain("Untaxed Amount");
    expect(text).toContain("1,740.00");
    expect(text).toContain("Tax 15%");
    expect(text).toContain("261.00");
    expect(text).toMatch(/Total.*2,001\.00/);
  });

  it("sanitises html: formatting stays, scripts, handlers, styles and unsafe links go", () => {
    const out = sanitizeHtml(
      `<p>Hi <b>there</b> <a href="javascript:alert(1)">x</a> <a href="https://odoo.com">ok</a></p>` +
        `<img src="x" onerror="alert(1)"><img src="data:image/png;base64,AAAA" alt="pic">` +
        `<script>alert(1)</script><style>p{}</style><iframe src="https://evil"></iframe>` +
        `<div style="color:red" onclick="x()"><font>kept text</font></div>`,
    );
    expect(out).toContain("<b>there</b>");
    expect(out).toContain('href="https://odoo.com"');
    expect(out).not.toMatch(/javascript:|onerror|onclick|<script|<style|<iframe|style=|alert/);
    expect(out).toContain('src="data:image/png;base64,AAAA"');
    expect(out).toContain("kept text");
  });

  it("html: shown safely, edited in place, saved on leaving", () => {
    const onChange = show("html", undefined, { value: "<p>Old <b>text</b><script>x</script></p>" });
    const box = screen.getByRole("textbox", { name: "Field" });
    expect(box.innerHTML).toBe("<p>Old <b>text</b></p>");
    box.innerHTML = "<p>New</p>";
    fireEvent.blur(box);
    expect(onChange).toHaveBeenCalledWith("<p>New</p>");
  });

  it("binary: download the stored file; upload sets content and name together", async () => {
    const onChangeFile = vi.fn();
    show("binary", undefined, {
      value: { size: 4096, checksum: "abc" },
      owner: { model: "ir.attachment", id: 5 },
      fileName: "report.pdf",
      onChangeFile,
    });
    expect(screen.getByRole("link", { name: /report\.pdf/ }).getAttribute("href")).toBe(
      "/web/content/ir.attachment/5/f?download=true",
    );
    await userEvent.upload(
      screen.getByLabelText("Field"),
      new File(["hi"], "new.txt", { type: "text/plain" }),
    );
    await vi.waitFor(() => expect(onChangeFile).toHaveBeenCalledWith("aGk=", "new.txt"));
    await userEvent.click(screen.getByRole("button", { name: "Remove the file" }));
    expect(onChangeFile).toHaveBeenLastCalledWith(false, false);
  });

  it("image: Odoo's picture keyed by checksum; a new one shows before saving", async () => {
    const onChange = show("binary", "image", {
      value: { size: 10, checksum: "c1" },
      owner: { model: "res.partner", id: 3 },
      meta: { type: "binary", string: "Photo" } as never,
    });
    expect(screen.getByRole("img").getAttribute("src")).toBe("/web/image/res.partner/3/f?unique=c1");
    await userEvent.upload(screen.getByLabelText("Field"), new File(["png"], "a.png", { type: "image/png" }));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith("cG5n"));
  });

  it("progressbar and colour", () => {
    show("float", "progressbar", { value: 30, mode: "read", options: { max_value: 60 } });
    expect(screen.getByRole("progressbar").getAttribute("value")).toBe("50");
    expect(document.body.textContent).toContain("30.00 / 60.00");
    show("char", "color", { value: "#3366ff", mode: "read" });
    expect(document.body.textContent).toContain("#3366ff");
  });

  it("tags take Odoo's colour index on NOVI's palette", () => {
    show("many2many", "many2many_tags", {
      mode: "read",
      options: { color_field: "color" },
      value: [
        { id: 1, display_name: "VIP", color: 3 } as never,
        { id: 2, display_name: "Plain", color: 0 } as never,
      ],
    });
    expect(screen.getByText("VIP").closest("[data-tone]")?.getAttribute("data-tone")).toBe("3");
    expect(screen.getByText("Plain").closest("[data-tone]")).toBeNull();
  });

  it("many2many_checkboxes: every possible record, ticked when linked", async () => {
    const onChange = show("many2many", "many2many_checkboxes", {
      meta: { type: "many2many", relation: "x.channel" } as never,
      value: [{ id: 1, display_name: "Email" }],
    });
    expect(((await screen.findByRole("checkbox", { name: "Email" })) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: "Phone" }));
    expect(onChange).toHaveBeenCalledWith([
      { id: 1, display_name: "Email" },
      { id: 2, display_name: "Phone" },
    ]);
  });

  it("daterange: start and end in one control; the end goes to its own field", () => {
    const onChangeValues = vi.fn();
    show("date", "daterange", {
      meta: { type: "date", string: "Period" } as never,
      value: "2026-01-01",
      options: { end_date_field: "date_to" },
      context: { date_to: "2026-01-31" },
      label: "Period",
      onChangeValues,
    });
    const end = screen.getByLabelText("Period to") as HTMLInputElement;
    expect(end.value).toBe("2026-01-31");
    fireEvent.change(end, { target: { value: "2026-02-15" } });
    expect(onChangeValues).toHaveBeenCalledWith({ date_to: "2026-02-15" });
  });

  it("reference: pick the model, then a record in it", async () => {
    const onChange = show("reference", undefined, {
      meta: { type: "reference", string: "Source", selection: [["res.partner", "Contact"]] } as never,
      label: "Source",
    });
    await userEvent.selectOptions(screen.getByLabelText("Source type"), "res.partner");
    await userEvent.type(screen.getByRole("combobox", { name: "Source" }), "urg");
    await userEvent.click(await screen.findByRole("option", { name: "Urgent" }));
    expect(onChange).toHaveBeenLastCalledWith({
      id: { id: 9, model: "res.partner" },
      display_name: "Urgent",
    });
  });
});
