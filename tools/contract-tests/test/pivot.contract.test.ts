/**
 * P3.2 pivot, live: the sales and invoice analysis pivots, opened in Odoo's own web client
 * (CAPTURE_ACTIONS=sale.action_order_report_all,account.action_account_invoice_report_all
 * CAPTURE_VIEW=pivot CAPTURE_NAME=pivots node scripts/capture-client-specs.mjs → .cache/pivots.json),
 * then through `loadPivotView`: NOVI must send the same `formatted_read_grouping_sets` request
 * (domain, grouping sets, aggregates) and show the totals Odoo answers to the client's own request.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ActionManager, baseEvalContext, loadPivotView, type Rpc } from "@novi/engine";
import { Domain, type PyValue } from "@novi/odoo-expr";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

interface Capture {
  step: string;
  method: string;
  model: string;
  kwargs: Record<string, unknown>;
}
const file = fileURLToPath(new URL("../../../.cache/pivots.json", import.meta.url));
const captures: Capture[] | null = existsSync(file)
  ? (JSON.parse(readFileSync(file, "utf8")) as Capture[])
  : null;
const norm = (d: unknown) => JSON.stringify(Domain.from((d ?? []) as PyValue[]).toList());

describe.runIf(odooUp && captures)("P3.2 analysis pivots match Odoo's client, live", () => {
  it("same request and totals for sales and invoice analysis", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const info = await t.getSessionInfo();
    const base = { ...baseEvalContext(info), uid: info.uid ?? 0 };
    const reads = captures!.filter((c) => c.method === "formatted_read_grouping_sets");
    expect(reads.length).toBe(2);
    for (const read of reads) {
      const xmlid = read.step.split(":")[0]!;
      const d = await new ActionManager(t, () => base).resolve(xmlid);
      if (d.kind !== "window") throw new Error(`${xmlid} is not a window action`);
      const data = await loadPivotView(rpc, d.action, base);
      expect(data, xmlid).not.toBeNull();
      const p = data!.pivot;
      const sets = [];
      for (let ri = 0; ri <= p.rows.length; ri++)
        for (let ci = 0; ci <= p.cols.length; ci++)
          sets.push([...p.rows.slice(0, ri), ...p.cols.slice(0, ci)]);
      const k = read.kwargs;
      expect(norm(p.config.domain), xmlid).toBe(norm(k.domain));
      expect(sets, xmlid).toEqual(k.grouping_sets);
      expect(p.aggregates(), xmlid).toEqual(k.aggregates);
      // Odoo's answer to the client's own request: the grand total of every aggregate
      const odoo = await t.call<Record<string, unknown>[][]>(read.model, "formatted_read_grouping_sets", {
        kwargs: k,
      });
      const total = odoo[0]![0]!;
      for (const m of [...p.measures, "__count"])
        expect(p.value(p.rowRoot, p.colRoot, m), `${xmlid} ${m}`).toBe(Number(total[p.measureSpec(m)] ?? 0));
      if (xmlid.startsWith("sale.")) {
        // an amount summed per currency: its currencies and converted total are asked too
        await p.toggleMeasure("price_subtotal");
        const cf = (p.config.fields.price_subtotal as { currency_field?: string }).currency_field!;
        expect(p.aggregates()).toEqual([
          "product_uom_qty:sum",
          "price_subtotal:sum",
          `${cf}:array_agg_distinct`,
          "price_subtotal:sum_currency",
          "__count",
        ]);
        const [grand] = await t.call<Record<string, unknown>[][]>(
          read.model,
          "formatted_read_grouping_sets",
          {
            kwargs: { ...k, grouping_sets: [[]], aggregates: ["price_subtotal:sum"] },
          },
        );
        expect(p.value(p.rowRoot, p.colRoot, "price_subtotal")).toBe(
          Number(grand![0]!["price_subtotal:sum"]),
        );
        await p.toggleMeasure("price_subtotal");
      }
      // every row header of Odoo's answer is in NOVI's table
      expect(p.rowRoot.children.length, xmlid).toBe(
        odoo[sets.findIndex((s) => s.join() === p.rows[0])]!.length,
      );
    }
  });
});
