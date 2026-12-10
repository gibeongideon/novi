/**
 * P3.7.1 chatter, live: one `/mail/store` request gives a sale order's messages (newest first,
 * with authors and Odoo's HTML bodies) and its followers.
 */
import {
  chatterReader,
  deleteMessage,
  editMessage,
  follow,
  loadSubscription,
  loadThread,
  mentionSuggestions,
  postMessage,
  react,
  saveSubscription,
  setStarred,
  unfollow,
} from "@novi/engine";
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

describe.runIf(odooUp)("P3.7 chatter actions, live", () => {
  it("logs a note, reacts, stars, edits and deletes it", { timeout: 60_000 }, async () => {
    const t = await session("admin");
    const me = chatterReader(await t.getSessionInfo());
    expect(me.partnerId).toBeTruthy();
    expect(me.noteSubtypeId).toBeTruthy();
    const [id] = await t.call<number[]>("sale.order", "search", { kwargs: { domain: [], limit: 1 } });
    const mid = await postMessage(t, "sale.order", id!, { text: "NOVI <test>\nline 2", note: true });
    const find = async () =>
      (await loadThread(t, "sale.order", id!, 5, me)).messages.find((m) => m.id === mid);
    try {
      expect(await find()).toMatchObject({
        isNote: true,
        mine: true,
        body: "<p>NOVI &lt;test&gt;<br>line 2</p>",
      });
      await react(t, mid, "👍", true);
      await setStarred(t, mid, true);
      expect(await find()).toMatchObject({
        starred: true,
        reactions: [{ content: "👍", count: 1, mine: true }],
      });
      await react(t, mid, "👍", false);
      await setStarred(t, mid, false);
      await editMessage(t, mid, "edited");
      const m = await find();
      expect(m?.body).toContain("edited");
      expect(m).toMatchObject({ starred: false, reactions: [] });
    } finally {
      await deleteMessage(t, mid);
    }
    expect(await find()).toBeUndefined();
  });

  it(
    "follows and unfollows, with subscription types, and suggests mentions",
    { timeout: 60_000 },
    async () => {
      const t = await session("admin");
      const rpc = t.call.bind(t) as Parameters<typeof unfollow>[0];
      const [id] = await t.call<number[]>("sale.order", "search", { kwargs: { domain: [], limit: 1 } });
      const [marc] = await mentionSuggestions(rpc, "Marc Demo", 1);
      expect(marc?.name).toBe("Marc Demo");
      await unfollow(rpc, "sale.order", id!, [marc!.id]);
      await follow(t, "sale.order", id!, [marc!.id]);
      try {
        const f = (await loadThread(t, "sale.order", id!, 1)).followers.find((x) => x.partnerId === marc!.id);
        expect(f).toBeTruthy();
        const sub = await loadSubscription(rpc, "sale.order", f!.id);
        expect(sub.subtypes.length).toBeGreaterThan(1);
        const first = sub.subtypes[0]!;
        await saveSubscription(rpc, "sale.order", id!, marc!.id, [first.id]);
        const after = await loadSubscription(rpc, "sale.order", f!.id);
        expect(after.subtypes.filter((s) => s.checked).map((s) => s.id)).toEqual([first.id]);
      } finally {
        await unfollow(rpc, "sale.order", id!, [marc!.id]);
      }
      const gone = await loadThread(t, "sale.order", id!, 1);
      expect(gone.followers.map((x) => x.partnerId)).not.toContain(marc!.id);
    },
  );
});
