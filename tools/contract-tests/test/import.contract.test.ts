/**
 * P3.5 import, live: contacts exported import-compatible, changed in the file and imported back
 * update the same records (no new ones, nothing lost); a bad row is reported on its row and column,
 * and nothing is written.
 */
import { downloadExport, exportFields, previewImport, type Rpc, runImport, startImport } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

describe.runIf(odooUp)("P3.5 import, live", () => {
  it("re-imports exported contacts onto the same records", { timeout: 120_000 }, async () => {
    const t = await session("admin");
    const rpc = ((model, method, call) => t.call(model, method, call)) as Rpc;
    const ids = await t.call<number[]>("res.partner", "search", {
      kwargs: { domain: [["is_company", "=", true]], limit: 3, order: "id" },
    });
    const before = await t.call<{ id: number; name: string; city: string | false }[]>("res.partner", "read", {
      ids,
      kwargs: { fields: ["name", "city"] },
    });
    const target = { model: "res.partner", ids, domain: [], context: {} };
    const all = await exportFields(t, target, true);
    const pick = ["name", "city", "country_id"].map((id) => all.find((f) => f.id === id)!);
    const { blob } = await downloadExport(t, target, pick, true, "csv");
    const csv = (await blob.text()).replace(/\r?\n$/, "");
    // the user changes every city in the file
    const lines = csv.split(/\r?\n/);
    const changed = [
      lines[0],
      ...lines.slice(1).map((l, i) => l.replace(/^("[^"]*","[^"]*",)"[^"]*"/, `$1"NOVI City ${i}"`)),
    ].join("\n");
    const count = await t.call<number>("res.partner", "search_count", { kwargs: { domain: [] } });

    try {
      const id = await startImport(rpc, "res.partner", {
        name: "contacts.csv",
        type: "text/csv",
        base64: b64(changed),
      });
      const preview = await previewImport(rpc, id);
      expect(preview.columns.map((c) => c.field)).toEqual(["id", "name", "city", "country_id"]);
      expect(preview.rows).toBe(3);
      const test = await runImport(rpc, id, preview, { dryrun: true });
      expect(test.messages.filter((m) => m.type === "error")).toEqual([]);
      const done = await runImport(rpc, id, preview, { dryrun: false });
      expect(done.messages.filter((m) => m.type === "error")).toEqual([]);
      expect([...done.ids].sort()).toEqual([...ids].sort()); // the same records, updated
      const after = await t.call<{ id: number; name: string; city: string }[]>("res.partner", "read", {
        ids,
        kwargs: { fields: ["name", "city"] },
      });
      expect(after.map((r) => r.city)).toEqual(ids.map((_, i) => `NOVI City ${i}`));
      expect(after.map((r) => r.name)).toEqual(before.map((r) => r.name));
      expect(await t.call<number>("res.partner", "search_count", { kwargs: { domain: [] } })).toBe(count);

      // a bad row: reported where it is, nothing written
      const bad = `name,country_id\nGood Co,Belgium\nBad Co,Nowhere Land\n`;
      const id2 = await startImport(rpc, "res.partner", {
        name: "bad.csv",
        type: "text/csv",
        base64: b64(bad),
      });
      const p2 = await previewImport(rpc, id2);
      const r2 = await runImport(rpc, id2, p2, { dryrun: true });
      const err = r2.messages.find((m) => m.type === "error")!;
      expect(err.field).toBe("country_id");
      expect(err.rows).toEqual({ from: 2, to: 2 }); // the second record of the file
      expect(await t.call<number>("res.partner", "search_count", { kwargs: { domain: [] } })).toBe(count);
    } finally {
      for (const r of before)
        await t.call("res.partner", "write", { ids: [r.id], kwargs: { vals: { city: r.city } } });
    }
  });
});
