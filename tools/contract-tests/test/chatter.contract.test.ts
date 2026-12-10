/**
 * P3.7.1 chatter, live: one `/mail/store` request gives a sale order's messages (newest first,
 * with authors and Odoo's HTML bodies) and its followers.
 */
import { loadThread } from "@novi/engine";
import { describe, expect, it } from "vitest";

import { odooUp, session } from "./helpers.js";

describe.runIf(odooUp)("P3.7 chatter, live", () => {
  it("reads a record's messages and followers", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const [id] = await t.call<number[]>("sale.order", "search", {
      kwargs: { domain: [["message_ids", "!=", false]], limit: 1 },
    });
    const th = await loadThread(t, "sale.order", id!, 5);
    expect(th.canPost).toBe(true);
    expect(th.messages.length).toBeGreaterThan(0);
    expect(th.messages.length).toBeLessThanOrEqual(5);
    const ids = th.messages.map((m) => m.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    const m = th.messages[0]!;
    expect(typeof m.body).toBe("string");
    expect(m.date).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(th.followersCount).toBeGreaterThanOrEqual(th.followers.length);
    if (th.selfFollowerId) expect(th.followers.map((f) => f.id)).toContain(th.selfFollowerId);
  });
});
