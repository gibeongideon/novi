/**
 * P3.6.2 attachments, live: a file added to an invoice is listed with the record, served by
 * `/web/content`, and removed again — Odoo's chatter routes.
 */
import { deleteAttachment, loadAttachments, uploadAttachment } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P3.6 attachments, live", () => {
  it("adds, lists, serves and removes a record's file", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const [id] = await t.call<number[]>("account.move", "search", {
      kwargs: { domain: [["move_type", "=", "out_invoice"]], limit: 1 },
    });
    const before = await loadAttachments(t, "account.move", id!);
    expect(before.canEdit).toBe(true);
    const file = new File(["NOVI attachment test"], "novi-test.txt", { type: "text/plain" });
    const added = await uploadAttachment(t, "account.move", id!, file);
    try {
      expect(added).toMatchObject({
        name: "novi-test.txt",
        mimetype: "text/plain",
        size: 20,
        preview: "text",
      });
      const after = await loadAttachments(t, "account.move", id!);
      expect(after.attachments.map((a) => a.id)).toContain(added.id);
      const res = await t.http.send({ url: added.download, method: "GET", retry: false });
      expect(await res.text()).toBe("NOVI attachment test");
    } finally {
      await deleteAttachment(t, added.id);
    }
    const gone = await loadAttachments(t, "account.move", id!);
    expect(gone.attachments.map((a) => a.id)).not.toContain(added.id);
  });
});
