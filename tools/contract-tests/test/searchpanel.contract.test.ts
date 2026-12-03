/**
 * P2.12.6, live: the Employees search panel (company and department categories) is asked for
 * exactly as Odoo's own client asks (captured in headless Chromium, .cache/client-specs.json),
 * and choosing a department narrows the list to it and its sub-departments (`child_of`), as Odoo.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ActionManager, baseEvalContext, loadListView, type RecordList, type Rpc } from "@novi/engine";
import { type JsonRpcTransport, Orm } from "@novi/odoo-client";
import { beforeAll, describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

interface Capture {
  step: string;
  method: string;
  args?: unknown[];
  kwargs: Record<string, unknown>;
}
const file = fileURLToPath(new URL("../../../.cache/client-specs.json", import.meta.url));
const captures: Capture[] | null = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
const STEP = "hr.open_view_employee_list_my:main";
const clientPanel =
  captures?.filter((c) => c.step === STEP && c.method === "search_panel_select_range") ?? [];

describe.runIf(odooUp && clientPanel.length)("P2.12.6 search panel matches Odoo's own client, live", () => {
  let t: JsonRpcTransport;
  let calls: { method: string; kwargs: Record<string, unknown> }[];
  let rpc: Rpc;
  let am: ActionManager;
  let base: ReturnType<typeof baseEvalContext>;
  beforeAll(async () => {
    t = await session("admin");
    calls = [];
    rpc = ((model, method, call) => {
      calls.push({ method, kwargs: (call?.kwargs ?? {}) as Record<string, unknown> });
      return t.call(model, method, call);
    }) as Rpc;
    const info = await t.getSessionInfo();
    base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    am = new ActionManager(t, () => base);
  });

  it("asks for the same categories with the same options", async () => {
    const d = await am.resolve("hr.open_view_employee_list_my");
    if (d.kind !== "window") throw new Error(d.kind);
    calls.length = 0;
    const data = (await loadListView(
      rpc,
      { ...d.action, views: [[false, "list"], ...d.action.views] },
      base,
    ))!;
    const ours = calls.filter((c) => c.method === "search_panel_select_range");
    const strip = ({ context: _c, field_name: _f, ...k }: Record<string, unknown>) => k;
    expect(ours.map((c) => c.kwargs.field_name)).toEqual(clientPanel.map((c) => c.args![0]));
    expect(ours.map((c) => strip(c.kwargs))).toEqual(clientPanel.map((c) => strip(c.kwargs)));
    expect(data.panel!.sections.map((s) => s.section.name)).toEqual(["company_id", "department_id"]);
  });

  it("a department narrows to it and its sub-departments, as Odoo's child_of", async () => {
    const d = await am.resolve("hr.open_view_employee_list_my");
    if (d.kind !== "window") throw new Error(d.kind);
    const action = { ...d.action, views: [[false, "list"] as [false, string], ...d.action.views] };
    const first = (await loadListView(rpc, action, base))!;
    const dept = first.panel!.sections.find((s) => s.section.name === "department_id")!;
    expect(dept.parentField).toBe("parent_id");
    const parent = dept.values.find((v) => dept.values.some((c) => c.parentId === v.id)) ?? dept.values[0]!;
    const narrowed = (await loadListView(rpc, action, base, {
      ...first.state,
      panel: { department_id: [parent.id] },
    }))!;
    const odoo = await new Orm(t).call<number[]>("hr.employee", "search", undefined, {
      domain: [...(d.action.domain as never[]), ["department_id", "child_of", parent.id]],
      limit: 80,
    });
    expect((narrowed.list as RecordList).records.map((r) => r.id).sort()).toEqual([...odoo].sort());
  });
});
