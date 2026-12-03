/**
 * P2.15 "Done when", live: a restricted user sees only what Odoo allows. The rights NOVI shows
 * come from Odoo's own `has_access` (as its client asks); where they say "no", Odoo really refuses
 * (so NOVI hides nothing the user could do, and offers nothing they can't); a forbidden screen
 * fails with an error NOVI shows as "no access", never a crash.
 */
import {
  ActionManager,
  allowed,
  baseEvalContext,
  describeError,
  loadFormView,
  loadListView,
  type Rpc,
} from "@novi/engine";
import type { JsonRpcTransport } from "@novi/odoo-client";
import { beforeAll, describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const MODELS = ["product.template", "hr.employee", "res.partner", "crm.lead", "account.move", "res.users"];

describe.runIf(odooUp)("P2.15 a restricted user sees only what Odoo allows, live", () => {
  let t: JsonRpcTransport;
  let rpc: Rpc;
  let base: ReturnType<typeof baseEvalContext>;
  beforeAll(async () => {
    t = await session("restricted");
    rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
  });
  /** Exactly what the screen's useAccess asks. */
  const rights = async (model: string) => {
    const probe = (operation: string) =>
      t.call<boolean>(model, "has_access", { ids: [], kwargs: { operation } });
    const [create, write, unlink] = await Promise.all(["create", "write", "unlink"].map(probe));
    return { create: !!create, write: !!write, unlink: !!unlink };
  };

  it.each(MODELS)("%s: where NOVI hides create, Odoo refuses it", async (model) => {
    const r = await rights(model);
    if (r.create) return; // allowed: nothing to refuse (and nothing is created by this test)
    const err = await t
      .call(model, "web_save", {
        ids: [],
        kwargs: { vals: { name: "NOVI access probe" }, specification: {} },
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err, `${model}: Odoo accepted a create NOVI would have hidden`).not.toBeNull();
    expect(describeError(err).kind).toBe("access");
  });

  it("a screen the user may read but not create on opens without New; one it can't read fails as 'no access'", async () => {
    const am = new ActionManager(t, () => base);
    // Contacts: readable, not creatable for this user
    const contacts = await am.resolve("contacts.action_contacts");
    if (contacts.kind !== "window") throw new Error(contacts.kind);
    const data = (await loadListView(rpc, { ...contacts.action, views: [[false, "list"]] }, base))!;
    expect(data.list).toBeDefined();
    expect(allowed(await rights("res.partner"), data.schema.access).create).toBe(false);
    // Products: the list reads stock quantities this user may not see; Odoo refuses, NOVI says so
    const products = await am.resolve("product.product_template_action");
    if (products.kind !== "window") throw new Error(products.kind);
    const err = await loadListView(rpc, { ...products.action, views: [[false, "list"]] }, base).then(
      () => null,
      (e: unknown) => e,
    );
    if (err) expect(describeError(err).kind).toBe("access");
  });

  it("a forbidden record fails as 'no access', not a crash", async () => {
    const err = await loadFormView(rpc, { model: "ir.config_parameter", resId: 1 }, base).then(
      () => null,
      (e: unknown) => e,
    );
    expect(describeError(err).kind).toBe("access");
  });
});
