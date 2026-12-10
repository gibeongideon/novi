/**
 * P3.8 realtime, live: NOVI's bus client hears Odoo's notification for an activity assigned to
 * the user, over the websocket and, when the socket is refused, by polling Odoo.
 */
import { deleteMessage, follow, postMessage, unfollow } from "@novi/engine";
import { Bus, type BusNotification, effectsOf, touches } from "@novi/realtime";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";

import { ODOO_WS_URL, odooUp, session } from "./helpers.js";

type T = Awaited<ReturnType<typeof session>>;

async function hear(t: T, socket: typeof globalThis.WebSocket) {
  const got: BusNotification[] = [];
  const bus = new Bus({
    wsOrigin: ODOO_WS_URL,
    busInfo: async () => (await t.getSessionInfo()).bus_info as { worker_version: string; last_id: number },
    peek: (p) => t.route<{ notifications: BusNotification[] }>("/websocket/peek_notifications", p),
    onNotifications: (l) => got.push(...l),
    WebSocket: socket,
    baseDelayMs: 50,
    pollMs: 300,
  });
  await bus.start();
  await new Promise((r) => setTimeout(r, 1000));
  const [order] = await t.call<number[]>("sale.order", "search", { kwargs: { domain: [], limit: 1 } });
  const uid = (await t.getSessionInfo()).uid!;
  const created = (await t.call<{ id: number }[]>("sale.order", "activity_schedule", {
    ids: [order!],
    kwargs: { act_type_xmlid: "mail.mail_activity_data_todo", summary: "NOVI bus test", user_id: uid },
  })) as unknown as { id: number }[] | number[];
  const deadline = Date.now() + 15_000;
  while (!effectsOf(got).invalidate.includes("my-activities") && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 200));
  bus.stop();
  const ids = (Array.isArray(created) ? created : [created]).map((a) => (typeof a === "number" ? a : a.id));
  await t.call("mail.activity", "unlink", { ids });
  return { got, state: bus.state };
}

describe.runIf(odooUp)("P3.8 realtime, live", () => {
  it("hears an activity assigned to the user over the websocket", { timeout: 30_000 }, async () => {
    const t = await session("admin");
    // Odoo checks the socket's Origin against its Host, and needs the session cookie
    const origin = ODOO_WS_URL.replace(/^ws/, "http");
    class Socket extends WebSocket {
      constructor(url: string) {
        super(url, {
          headers: { Cookie: `session_id=${t.sessionId}`, Origin: origin, "User-Agent": "NOVI test" },
        });
      }
    }
    const { got } = await hear(t, Socket as unknown as typeof globalThis.WebSocket);
    expect(effectsOf(got).invalidate).toContain("my-activities");
  });

  it("falls back to polling when the socket is refused", { timeout: 30_000 }, async () => {
    const t = await session("admin");
    class Refused {
      onclose?: (e: { code: number; reason: string }) => void;
      constructor() {
        setTimeout(() => this.onclose?.({ code: 1006, reason: "" }), 0);
      }
      send() {}
      close() {}
    }
    const { got } = await hear(t, Refused as unknown as typeof globalThis.WebSocket);
    expect(effectsOf(got).invalidate).toContain("my-activities");
  });

  it(
    "shows user A's message to user B, a follower who reads notifications in Odoo",
    { timeout: 30_000 },
    async () => {
      const a = await session("admin");
      const b = await session("sales");
      const me = await b.getSessionInfo();
      const origin = ODOO_WS_URL.replace(/^ws/, "http");
      class Socket extends WebSocket {
        constructor(url: string) {
          super(url, {
            headers: { Cookie: `session_id=${b.sessionId}`, Origin: origin, "User-Agent": "NOVI test" },
          });
        }
      }
      const [prev] = await a.call<{ notification_type: string }[]>("res.users", "read", {
        ids: [me.uid!],
        kwargs: { fields: ["notification_type"] },
      });
      await a.call("res.users", "write", {
        ids: [me.uid!],
        kwargs: { vals: { notification_type: "inbox" } },
      });
      const [order] = await a.call<number[]>("sale.order", "search", { kwargs: { domain: [], limit: 1 } });
      const got: BusNotification[] = [];
      const bus = new Bus({
        wsOrigin: ODOO_WS_URL,
        busInfo: async () =>
          (await b.getSessionInfo()).bus_info as { worker_version: string; last_id: number },
        peek: async () => ({ notifications: [] }),
        onNotifications: (l) => got.push(...l),
        WebSocket: Socket as unknown as typeof globalThis.WebSocket,
      });
      let mid = 0;
      try {
        await bus.start();
        await new Promise((r) => setTimeout(r, 800));
        await follow(a, "sale.order", order!, [me.partner_id!]);
        mid = await postMessage(a, "sale.order", order!, { text: "NOVI live test", note: false });
        const deadline = Date.now() + 15_000;
        while (!touches(effectsOf(got), "sale.order", order!) && Date.now() < deadline)
          await new Promise((r) => setTimeout(r, 200));
        expect(touches(effectsOf(got), "sale.order", order!)).toBe(true);
      } finally {
        bus.stop();
        if (mid) await deleteMessage(a, mid);
        await unfollow(a.call.bind(a) as Parameters<typeof unfollow>[0], "sale.order", order!, [
          me.partner_id!,
        ]);
        await a.call("res.users", "write", {
          ids: [me.uid!],
          kwargs: { vals: { notification_type: prev!.notification_type } },
        });
      }
    },
  );
});
