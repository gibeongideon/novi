/**
 * P3.5 export, live: Odoo's field tree, formats and saved lists, and an import-compatible file of
 * contacts that starts with their External IDs (what a re-import needs to update them).
 */
import {
  deleteTemplate,
  downloadExport,
  downloadPivot,
  exportFields,
  exportFormats,
  type ExportTarget,
  exportTemplates,
  type Rpc,
  saveTemplate,
  templateFields,
} from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P3.5 export, live", () => {
  it("exports contacts import-compatible, with a saved field list", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const ids = await t.call<number[]>("res.partner", "search", {
      kwargs: { domain: [["is_company", "=", true]], limit: 3, order: "id" },
    });
    const target: ExportTarget = { model: "res.partner", ids, domain: [], context: {} };

    const formats = await exportFormats(t);
    expect(formats.map((f) => f.tag)).toEqual(expect.arrayContaining(["csv", "xlsx"]));

    const fields = await exportFields(t, target, true);
    const name = fields.find((f) => f.id === "name")!;
    const country = fields.find((f) => f.id === "country_id")!;
    expect(country.params).toBeTruthy();
    const sub = await exportFields(t, target, true, country.params);
    expect(sub.map((f) => f.id)).toContain("country_id/id");

    const { blob, filename } = await downloadExport(t, target, [name, country], true, "csv");
    expect(filename).toMatch(/\.csv$/);
    const [head, ...rows] = (await blob.text()).trim().split(/\r?\n/);
    expect(head).toBe('"id","name","country_id"');
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => /^"[\w.]+",/.test(r))).toBe(true); // every row has its External ID

    const xlsx = await downloadExport(t, target, [name], false, "xlsx");
    expect(xlsx.blob.size).toBeGreaterThan(1000);

    const id = await saveTemplate(rpc, "res.partner", "NOVI contract test", [name, country]);
    try {
      expect((await exportTemplates(rpc, "res.partner")).map((x) => x.id)).toContain(id);
      expect((await templateFields(t, "res.partner", id)).map((f) => f.id)).toEqual(["name", "country_id"]);
    } finally {
      await deleteTemplate(rpc, id);
    }
  });

  it("downloads a pivot as Odoo's xlsx (P3.2.4)", { timeout: 30_000 }, async () => {
    const t = await session("admin");
    const { blob, filename } = await downloadPivot(t, {
      title: "Sales Analysis",
      model: "sale.report",
      measure_count: 1,
      col_group_headers: [[{ title: "Total", width: 1, height: 1 }]],
      measure_headers: [{ title: "Count", is_bold: true }],
      rows: [
        { title: "Total", indent: 0, values: [{ value: 3, is_bold: true }] },
        { title: "Azure", indent: 1, values: [{ value: 3, is_bold: false }] },
      ],
    });
    expect(blob.size).toBeGreaterThan(1000);
    expect(new TextDecoder().decode((await blob.arrayBuffer()).slice(0, 2))).toBe("PK"); // a zip: xlsx
    expect(filename).toMatch(/Sales Analysis.*\.xlsx$/);
  });
});
