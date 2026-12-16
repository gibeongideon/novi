/**
 * P6.5.2, live: an employee's profile as NOVI loads it, for an HR officer and for a plain user.
 * The HR officer gets Odoo's employee form: Work and Personal pages, private details read. The
 * Documents button opens the employee's documents (Odoo's forwarding client action, followed to
 * its window action). A plain user is refused the private model with Odoo's own redirect to the
 * public employee list, which opens their colleague's public profile, without private fields
 * (Odoo refuses those even when asked directly). Read only.
 */
import {
  ActionManager,
  baseEvalContext,
  describeError,
  loadFormView,
  loadListView,
  type Rpc,
} from "@novi/engine";
import type { JsonRpcTransport } from "@novi/odoo-client";
import type { ButtonNode, FormNode, PageNode } from "@novi/odoo-meta";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const PRIVATE = ["private_street", "private_email", "birthday"];

async function open(login: string) {
  const t: JsonRpcTransport = await session(login);
  const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
  const info = await t.getSessionInfo();
  const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
  return { t, rpc, base, am: new ActionManager(t, () => base) };
}

/** Every node of a form, pages included. */
function* walk(nodes: FormNode[]): Generator<FormNode> {
  for (const n of nodes) {
    yield n;
    if (n.type === "notebook") yield* walk(n.pages);
    else if ("children" in n && Array.isArray(n.children)) yield* walk(n.children as FormNode[]);
  }
}

describe.runIf(odooUp)("P6.5.2 employee profile, live", () => {
  it(
    "an HR officer sees work and private information, and the employee's documents",
    { timeout: 90_000 },
    async () => {
      const { t, rpc, base, am } = await open("hr");
      const [employee] = await t.call<{ id: number; name: string }[]>("hr.employee", "search_read", {
        kwargs: { domain: [["parent_id", "!=", false]], fields: ["name"], limit: 1 },
      });
      const form = await loadFormView(rpc, { model: "hr.employee", resId: employee!.id }, base);
      const nodes = [...walk(form.schema.children)];
      const pages = nodes.filter((n): n is PageNode => n.type === "page").map((p) => p.name);
      expect(pages).toEqual(expect.arrayContaining(["work_information", "personal_information"]));
      for (const f of PRIVATE) expect(form.schema.fields, f).toHaveProperty(f);
      expect(form.record.values.name).toBe(employee!.name);
      expect(form.record.values).toHaveProperty("private_street");

      // Documents: Odoo returns a client action that forwards to Documents with the employee's domain
      const button = nodes.find(
        (n): n is ButtonNode => n.type === "button" && n.name === "action_open_documents",
      );
      expect(button, "the Documents button").toBeTruthy();
      const docs = await am.executeButton(form.record, button!);
      expect(docs.kind).toBe("window");
      if (docs.kind !== "window") return;
      expect(docs.action.model).toBe("documents.document");
      expect(docs.action.context).toMatchObject({
        default_res_model: "hr.employee",
        default_res_id: employee!.id,
        skip_res_field_check: true,
      });
      const folder = await t.call<{ hr_employee_folder_id: [number, string] | false }[]>(
        "hr.employee",
        "read",
        { ids: [employee!.id], kwargs: { fields: ["hr_employee_folder_id"] } },
      );
      const folderId = (folder[0]!.hr_employee_folder_id as [number, string])[0];
      const shown = await t.call<number[]>("documents.document", "search", {
        kwargs: { domain: docs.action.domain },
      });
      expect(shown, "the employee's folder is among their documents").toContain(folderId);

      // the folder panel is a tree: Odoo names a folder's parent by its id written as text
      const screen = (await loadListView(rpc, { ...docs.action, views: [[false, "list"]] }, base))!;
      const folders = screen.panel!.sections.find((s) => s.section.name === "user_folder_id")!;
      const theirs = folders.values.find((v) => v.id === folderId)!;
      expect(theirs.parentId, "the employee's folder sits under the employees' folder").toEqual(
        expect.any(Number),
      );
      expect(folders.values.some((v) => v.id === theirs.parentId)).toBe(true);
    },
  );

  it(
    "a plain user is redirected to the public profile, without private fields",
    { timeout: 90_000 },
    async () => {
      const { t, rpc, base, am } = await open("restricted");
      const [colleague] = await t.call<{ id: number; name: string }[]>("hr.employee.public", "search_read", {
        kwargs: { domain: [], fields: ["name"], limit: 1 },
      });
      expect(colleague, "the user sees colleagues").toBeTruthy();

      // the private model: Odoo's RedirectWarning, its button opening the public list
      const err = await loadFormView(rpc, { model: "hr.employee", resId: colleague!.id }, base).then(
        () => null,
        (e: unknown) => e,
      );
      const info = describeError(err);
      expect(info.redirect, "Odoo suggests the public employees").toBeTruthy();
      const target = await am.resolve(info.redirect!.action as number);
      expect(target.kind).toBe("window");
      if (target.kind !== "window") return;
      expect(target.action.model).toBe("hr.employee.public");

      // the public profile: work details, no private ones
      const form = await loadFormView(rpc, { model: "hr.employee.public", resId: colleague!.id }, base);
      expect(form.record.values.name).toBe(colleague!.name);
      expect(form.schema.fields).toHaveProperty("work_email");
      for (const f of PRIVATE) expect(form.schema.fields, f).not.toHaveProperty(f);
      const pages = [...walk(form.schema.children)].filter((n): n is PageNode => n.type === "page");
      expect(pages.map((p) => p.name)).not.toContain("personal_information");

      // and asked directly, Odoo refuses the private details
      const direct = await t
        .call("hr.employee", "read", { ids: [colleague!.id], kwargs: { fields: ["private_street"] } })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(direct, "Odoo refused a private field").not.toBeNull();
    },
  );
});
