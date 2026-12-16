/**
 * P6.2.1, live: a product built on Odoo's product form as NOVI runs it — tracked in stock by lots,
 * with an attribute line (Size, two values) — becomes Odoo's two variants on save. The test
 * deletes the product afterwards.
 */
import { OdooRecord } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";
import { viewFlow } from "./viewFlow.js";

describe.runIf(odooUp)("P6.2.1 product form, live", () => {
  it(
    "creates a lot-tracked product with variants from its attribute lines",
    { timeout: 60_000 },
    async () => {
      const t = await session("admin");
      const flow = await viewFlow(t);
      const [size] = await t.call<{ id: number; display_name: string; value_ids: number[] }[]>(
        "product.attribute",
        "search_read",
        {
          kwargs: {
            domain: [
              ["create_variant", "=", "always"],
              ["value_ids", "!=", false],
            ],
            fields: ["display_name", "value_ids"],
            limit: 1,
          },
        },
      );
      const values = await t.call<{ id: number; display_name: string }[]>("product.attribute.value", "read", {
        ids: size!.value_ids.slice(0, 2),
        kwargs: { fields: ["display_name"] },
      });
      const product = await OdooRecord.createWithDefaults(flow.rpc, await flow.form("product.template"));
      try {
        product.update({ name: `NOVI variants ${Date.now()}` });
        await product.idle();
        product.update({ store_by: "lot" });
        await product.idle();
        const line = await product.list("attribute_line_ids").addWithDefaults();
        line.update({ attribute_id: size });
        await product.idle();
        for (const v of values) line.list("value_ids").link(v);
        await product.idle();
        expect(await product.save()).toBe(true);
        const [saved] = await t.call<
          [{ product_variant_count: number; tracking: string; is_storable: boolean }]
        >("product.template", "read", {
          ids: [product.id!],
          kwargs: { fields: ["product_variant_count", "tracking", "is_storable"] },
        });
        expect(saved).toMatchObject({ product_variant_count: 2, tracking: "lot", is_storable: true });
      } finally {
        if (product.id) await t.call("product.template", "unlink", { ids: [product.id] });
      }
    },
  );
});
