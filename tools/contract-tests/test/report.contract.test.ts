/**
 * P3.6.1 reports, live: an invoice and a quotation printed from their Print menu are the PDF Odoo
 * prints (the same request as Odoo's client, `/report/download`), named as Odoo names them.
 */
import { ActionManager, baseEvalContext, downloadReport, type Rpc } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P3.6 reports, live", () => {
  it("prints an invoice and a quotation as Odoo does", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const cases = [
      {
        model: "account.move",
        domain: [
          ["move_type", "=", "out_invoice"],
          ["state", "=", "posted"],
        ],
      },
      { model: "sale.order", domain: [["state", "=", "draft"]] },
    ];
    for (const c of cases) {
      const [id] = await rpc<number[]>(c.model, "search", { kwargs: { domain: c.domain, limit: 1 } });
      // the Print menu's first report of the model, as get_views' toolbar lists it
      const reports = await rpc<{ id: number }[]>("ir.actions.report", "search_read", {
        kwargs: {
          domain: [
            ["model", "=", c.model],
            ["binding_model_id", "!=", false],
          ],
          fields: ["id"],
          order: "id",
        },
      });
      const am = new ActionManager(t, () => base);
      const d = await am.resolve(reports[0]!.id, { activeModel: c.model, activeIds: [id!] });
      if (d.kind !== "report") throw new Error(d.kind);
      const { blob, filename } = await downloadReport(t, d);
      const [rec] = await rpc<{ name: string }[]>(c.model, "read", {
        ids: [id!],
        kwargs: { fields: ["name"] },
      });
      expect(filename, c.model).toContain(rec!.name.replaceAll("/", "_").split("_")[0]); // Odoo's name for it
      expect(filename).toMatch(/\.pdf$/);
      const head = new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer());
      expect(head).toBe("%PDF-");
      expect(blob.size).toBeGreaterThan(5_000);
    }
  });
});
