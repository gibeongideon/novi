/**
 * P6.5.3, live: departments and job positions as NOVI loads them. The HR officer gets Odoo's
 * department cards: each card's "N Employees" button (its label written as the button's content)
 * counts the department's people and opens them with those of the departments below it, as Odoo; the department form's colour is Odoo's colour picker.
 * Job positions list and open as Odoo's. A plain user reads departments and jobs but Odoo refuses
 * them a new one, so NOVI offers none; their Departments screen holds what Odoo lets them see (their
 * own department and those below it). Read only.
 */
import {
  ActionManager,
  allowed,
  baseEvalContext,
  loadFormView,
  loadKanbanView,
  loadListView,
  type RecordList,
  type Rpc,
} from "@novi/engine";
import type { ButtonNode, FieldNode, FormNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

async function open(login: string) {
  const t = await session(login);
  const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
  const info = await t.getSessionInfo();
  const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
  const am = new ActionManager(t, () => base);
  const window = async (ref: string) => {
    const d = await am.resolve(ref);
    if (d.kind !== "window") throw new Error(d.kind);
    return d.action;
  };
  const rights = async (model: string) => {
    const probe = (operation: string) =>
      t.call<boolean>(model, "has_access", { ids: [], kwargs: { operation } });
    const [create, write, unlink] = await Promise.all(["create", "write", "unlink"].map(probe));
    return { create: !!create, write: !!write, unlink: !!unlink };
  };
  return { t, rpc, base, am, window, rights };
}

function* walk(nodes: FormNode[]): Generator<FormNode> {
  for (const n of nodes) {
    yield n;
    if (n.type === "notebook") yield* walk(n.pages);
    else if ("children" in n && Array.isArray(n.children)) yield* walk(n.children as FormNode[]);
  }
}

describe.runIf(odooUp)("P6.5.3 departments and job positions, live", () => {
  it("the HR officer's department cards open each department's employees", { timeout: 90_000 }, async () => {
    const { t, rpc, base, am, window } = await open("hr");
    const data = (await loadKanbanView(rpc, await window("hr.hr_department_kanban_action"), base))!;
    const button =
      data.schema.viewType === "kanban"
        ? data.schema.card.main.find(
            (n): n is ButtonNode => n.type === "button" && n.name === "action_employee_from_department",
          )
        : undefined;
    expect(button, "the card's Employees button").toMatchObject({
      string: "Employees",
      children: [{ type: "field", name: "total_employee" }],
    });
    const cards = (data.list as RecordList).records;
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards.slice(0, 3)) {
      const d = await am.executeButton(card, button!);
      if (d.kind !== "window") throw new Error(d.kind);
      expect(d.action.model).toBe("hr.employee");
      // narrowed as Odoo's client does: the action's search and panel defaults (its context)
      const screen = (await loadListView(rpc, d.action, base))!;
      const domain = (screen.list as { config: { domain: unknown[] } }).config.domain;
      const ids = await t.call<number[]>("hr.employee", "search", { kwargs: { domain } });
      // the button counts the department's own people; the screen, as Odoo's, also those of the
      // departments below it (the panel narrows with `child_of`)
      const own = await t.call<number>("hr.employee", "search_count", {
        kwargs: { domain: [["department_id", "=", card.id]] },
      });
      const below = await t.call<number[]>("hr.employee", "search", {
        kwargs: { domain: [["department_id", "child_of", card.id]] },
      });
      expect(card.values.total_employee, `${String(card.values.name)}: the count on the button`).toBe(own);
      expect(ids.sort()).toEqual(below.sort());
    }

    // the department form: its colour is Odoo's colour index, shown with NOVI's picker
    const form = await loadFormView(rpc, { model: "hr.department", resId: cards[0]!.id! }, base);
    const color = [...walk(form.schema.children)].find(
      (n): n is FieldNode => n.type === "field" && n.name === "color",
    );
    expect(color?.widget).toBe("color_picker");
    expect(typeof form.record.values.color).toBe("number");
  });

  it("job positions list and open; a plain user reads but can't create", { timeout: 90_000 }, async () => {
    const hr = await open("hr");
    const jobs = (await loadListView(hr.rpc, await hr.window("hr.action_hr_job"), hr.base))!;
    const rows = (jobs.list as RecordList).records;
    const count = await hr.t.call<number>("hr.job", "search_count", { kwargs: { domain: [] } });
    expect(rows.length).toBe(count);
    const form = await loadFormView(hr.rpc, { model: "hr.job", resId: rows[0]!.id! }, hr.base);
    expect(form.record.values.name).toBe(rows[0]!.values.name);
    expect(allowed(await hr.rights("hr.job"), jobs.schema.access).create).toBe(true);

    const plain = await open("restricted");
    const deps = (await loadKanbanView(
      plain.rpc,
      await plain.window("hr.hr_department_kanban_action"),
      plain.base,
    ))!;
    // Odoo shows a plain user only their own department and those below it
    const readable = await plain.t.call<number>("hr.department", "search_count", {
      kwargs: { domain: [["has_read_access", "=", true]] },
    });
    expect((deps.list as RecordList).length).toBe(readable);
    expect(allowed(await plain.rights("hr.department"), deps.schema.access).create).toBe(false);
    const theirJobs = (await loadListView(plain.rpc, await plain.window("hr.action_hr_job"), plain.base))!;
    expect((theirJobs.list as RecordList).length).toBe(count);
    expect(allowed(await plain.rights("hr.job"), theirJobs.schema.access).create).toBe(false);
  });
});
