import { describe, expect, it } from "vitest";

import {
  findPage,
  findViewOverride,
  OverrideRegistry,
  pagesFor,
  registerOverride,
  registerPage,
} from "../src/index.js";

const Pipeline = () => null;
const SalesPipeline = () => null;
const QuoteLines = () => null;
const owner = "sales lead";

function registry() {
  return new OverrideRegistry()
    .register({ model: "crm.lead", view: "kanban", component: Pipeline, reason: "forecast header", owner })
    .register({
      model: "crm.lead",
      view: "kanban",
      action: "crm.crm_lead_action_pipeline",
      component: SalesPipeline,
      reason: "sales team pipeline",
      owner,
    })
    .register({
      model: "sale.order",
      view: "form",
      slot: "order_line",
      component: QuoteLines,
      reason: "keyboard-first lines",
      owner,
    });
}

describe("OverrideRegistry", () => {
  it("action-specific beats model-wide; unknown action falls back to model-wide", () => {
    const r = registry();
    expect(
      r.view({ model: "crm.lead", view: "kanban", action: "crm.crm_lead_action_pipeline" })?.component,
    ).toBe(SalesPipeline);
    expect(r.view({ model: "crm.lead", view: "kanban", action: 999 })?.component).toBe(Pipeline);
    expect(r.view({ model: "crm.lead", view: "list" })).toBeUndefined();
  });

  it("slots are separate from whole-view overrides", () => {
    const r = registry();
    expect(r.view({ model: "sale.order", view: "form" })).toBeUndefined();
    expect(r.slot({ model: "sale.order", view: "form" }, "order_line")?.component).toBe(QuoteLines);
    expect(r.slot({ model: "sale.order", view: "form" }, "partner_id")).toBeUndefined();
  });

  it("requires a reason and a named owner (UI-RULES §0b), and rejects duplicates", () => {
    const r = registry();
    const base = { model: "x", view: "form" as const, component: Pipeline };
    expect(() => r.register({ ...base, reason: " ", owner })).toThrow(/reason and an owner/);
    expect(() => r.register({ ...base, reason: "r", owner: "" })).toThrow(/reason and an owner/);
    expect(() =>
      r.register({ model: "crm.lead", view: "kanban", component: Pipeline, reason: "again", owner }),
    ).toThrow(/already registered/);
  });

  it("findViewOverride: the action by xml id, then by id, then the model", () => {
    const def = (name: string) => ({ component: () => null, reason: name, owner: "t" });
    registerOverride({ model: "x.find", view: "kanban", ...def("model") });
    registerOverride({ model: "x.find", view: "kanban", action: 7, ...def("by id") });
    registerOverride({ model: "x.find", view: "kanban", action: "x.board", ...def("by xml id") });
    expect(findViewOverride("x.find", "kanban", { id: 7, xmlId: "x.board" })?.reason).toBe("by xml id");
    expect(findViewOverride("x.find", "kanban", { id: 7 })?.reason).toBe("by id");
    expect(findViewOverride("x.find", "kanban", { id: 8 })?.reason).toBe("model");
    expect(findViewOverride("x.find", "list", { id: 7 })).toBeUndefined();
  });
});

describe("page registry (D-66)", () => {
  it("lists a page in its apps' sidebars and needs a reason and an owner", () => {
    const page = {
      name: "t-page",
      label: "dashboard.title" as const,
      apps: ["sale.sale_menu_root"],
      component: () => null,
    };
    expect(() => registerPage({ ...page, reason: "", owner: "x" })).toThrow();
    registerPage({ ...page, reason: "test", owner: "test" });
    expect(findPage("t-page")?.apps).toEqual(["sale.sale_menu_root"]);
    expect(pagesFor("sale.sale_menu_root").map((p) => p.name)).toContain("t-page");
    expect(pagesFor("crm.crm_menu_root").map((p) => p.name)).not.toContain("t-page");
    expect(() => registerPage({ ...page, reason: "again", owner: "test" })).toThrow();
  });
});
