/** P3.8.1/P3.8.5: subscribe from the last id, reconnect with backoff, poll when the socket fails, follow Odoo updates. */
import { describe, expect, it, vi } from "vitest";

import { Bus, type BusNotification } from "../src/bus.js";
import { effectsOf, touches } from "../src/effects.js";

class FakeSocket {
  static all: FakeSocket[] = [];
  static refuse = false;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  constructor(public url: string) {
    FakeSocket.all.push(this);
    setTimeout(() => (FakeSocket.refuse ? this.onclose?.({ code: 1006, reason: "" }) : this.onopen?.()), 0);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
  push(list: BusNotification[]) {
    this.onmessage?.({ data: JSON.stringify(list) });
  }
}

const note = (id: number, type = "mail.activity/updated"): BusNotification => ({
  id,
  message: { type, payload: {} },
});

function setup(info = { worker_version: "v1", last_id: 7 }) {
  FakeSocket.all = [];
  const got: number[] = [];
  const peek = vi.fn(async () => ({ notifications: [note(20)] }));
  const busInfo = vi.fn(async () => info);
  const bus = new Bus({
    wsOrigin: "ws://t",
    busInfo,
    peek,
    onNotifications: (l) => got.push(...l.map((n) => n.id)),
    WebSocket: FakeSocket as unknown as typeof WebSocket,
    baseDelayMs: 100,
    pollMs: 1000,
  });
  return { bus, got, peek, busInfo };
}

describe("Odoo bus client", () => {
  it("subscribes from the session's last id and delivers each notification once", async () => {
    vi.useFakeTimers();
    FakeSocket.refuse = false;
    const { bus, got } = setup();
    await bus.start();
    await vi.advanceTimersByTimeAsync(1);
    const ws = FakeSocket.all[0]!;
    expect(ws.url).toBe("ws://t/websocket?version=v1");
    expect(JSON.parse(ws.sent[0]!)).toEqual({
      event_name: "subscribe",
      data: { channels: [], last: 7, check_outdated: true },
    });
    ws.push([note(6), note(8), note(9)]);
    ws.push([note(9)]);
    expect(got).toEqual([8, 9]);
    // a lost connection reconnects and resumes from the last id
    ws.onclose?.({ code: 1006, reason: "" });
    await vi.advanceTimersByTimeAsync(200);
    expect(JSON.parse(FakeSocket.all[1]!.sent[0]!).data.last).toBe(9);
    bus.stop();
    vi.useRealTimers();
  });

  it("polls Odoo when the socket can't open, and fetches the version again after an update", async () => {
    vi.useFakeTimers();
    FakeSocket.refuse = true;
    const { bus, got, peek, busInfo } = setup();
    await bus.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeSocket.all.length).toBeGreaterThanOrEqual(3);
    expect(peek).toHaveBeenCalledWith({ channels: [], last: 7, is_first_poll: true });
    expect(got).toContain(20);
    // the socket works again: polling stops; Odoo updated: the version is read again
    FakeSocket.refuse = false;
    await vi.advanceTimersByTimeAsync(10_000);
    const open = FakeSocket.all.at(-1)!;
    expect(open.sent.length).toBe(1);
    const calls = peek.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(peek.mock.calls.length).toBe(calls);
    open.onclose?.({ code: 1000, reason: "OUTDATED_VERSION" });
    await vi.advanceTimersByTimeAsync(10);
    expect(busInfo).toHaveBeenCalledTimes(2);
    bus.stop();
    vi.useRealTimers();
  });

  it("maps notifications to what goes stale", () => {
    const e = effectsOf([
      note(1),
      {
        id: 2,
        message: {
          type: "mail.message/inbox",
          payload: { "mail.message": [{ thread: { model: "sale.order", id: 3 } }] },
        },
      },
    ]);
    expect(e.invalidate).toEqual(["my-activities"]);
    expect(touches(e, "sale.order", 3)).toBe(true);
    expect(touches(e, "sale.order", 4)).toBe(false);
    expect(touches(effectsOf([note(3, "mail.message/delete")]), "res.partner", 1)).toBe(true);
    // a follower's notification carries the message in store_data
    const n = {
      id: 4,
      message: {
        type: "mail.message/notification",
        payload: {
          message_id: 9,
          store_data: { "mail.message": [{ thread: { model: "crm.lead", id: 5 } }] },
        },
      },
    };
    expect(touches(effectsOf([n]), "crm.lead", 5)).toBe(true);
  });
});
