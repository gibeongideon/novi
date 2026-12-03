/**
 * Editable lists (P2.13.17): a row edited in place through the field widgets, saved by Enter,
 * another row or ✓; Escape discards; a refused save marks what's missing; with `multi_edit`, a
 * change to one of several selected rows goes to all of them once confirmed.
 */
import { EngineProvider, OdooRecord, RecordList, type Rpc, type SessionTransport } from "@novi/engine";
import { buildSpec, type ListSchema, type ModelsInfo, parseView } from "@novi/odoo-meta";
import { I18nProvider } from "@novi/ui";
import { ListView } from "@novi/views";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const models = {
  "x.tag": {
    fields: {
      name: { type: "char", string: "Name", required: true },
      sequence: { type: "integer", string: "Seq" },
    },
  },
} as never as ModelsInfo;
const transport = {
  getSessionInfo: async () => ({ uid: 2, user_context: { lang: "en_US" } }),
  call: async () => [],
  loadAction: async () => ({}),
} as unknown as SessionTransport;

function setup(arch: string) {
  const schema = parseView({ arch, model: "x.tag", models }) as ListSchema;
  const calls: { method: string; kwargs?: Record<string, unknown>; ids?: number[] }[] = [];
  const rpc = (async (
    _m: string,
    method: string,
    call?: { kwargs?: Record<string, unknown>; ids?: number[] },
  ) => {
    calls.push({ method, ...call });
    if (method === "web_save")
      return [{ id: call?.ids?.[0] ?? 99, name: (call?.kwargs?.vals as { name?: string })?.name }];
    if (method === "web_search_read") return { records: [], length: 0 };
    return [];
  }) as unknown as Rpc;
  const config = { model: "x.tag", models, schema, spec: buildSpec(schema), limit: 80 };
  const list = new RecordList(rpc, config);
  list.records = [1, 2].map((id) => new OdooRecord(rpc, config, { id, name: `Tag ${id}` }));
  list.length = 2;
  render(
    <EngineProvider transport={transport} db="t">
      <I18nProvider>
        <ListView schema={schema} list={list} />
      </I18nProvider>
    </EngineProvider>,
  );
  return { list, calls };
}

describe("editable list (P2.13.17)", () => {
  it("edits a row in place; Enter saves, Escape discards, a missing value is marked", async () => {
    const { list, calls } = setup(`<list editable="bottom"><field name="name"/></list>`);
    await userEvent.click(screen.getByText("Tag 1"));
    const input = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(input.value).toBe("Tag 1");
    fireEvent.change(input, { target: { value: "Renamed" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === "web_save")?.kwargs?.vals).toEqual({ name: "Renamed" }),
    );
    await vi.waitFor(() => expect(list.editing).toBeUndefined());

    await userEvent.click(screen.getByText("Tag 2"));
    const second = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(second, { target: { value: "" } });
    fireEvent.keyDown(second, { key: "Enter" });
    await vi.waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Name" }).getAttribute("aria-invalid")).toBe("true"),
    );
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" });
    expect(list.editing).toBeUndefined();
    expect(screen.getByText("Tag 2")).toBeTruthy();
  });

  it("multi-edit: a change to one of the selected rows goes to all of them, once confirmed", async () => {
    const { list, calls } = setup(`<list editable="bottom" multi_edit="1"><field name="name"/></list>`);
    list.select(1);
    list.select(2);
    await userEvent.click(screen.getByText("Tag 1"));
    const input = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(input, { target: { value: "Same" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await userEvent.click(await screen.findByRole("button", { name: "Update 2 records" }));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.method === "web_save_multi")).toMatchObject({
        ids: [1, 2],
        kwargs: { vals_list: [{ name: "Same" }, { name: "Same" }] },
      }),
    );
  });
});
