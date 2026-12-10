/**
 * What a bus notification changes in NOVI (P3.8.3). Odoo 20 pushes the user's own events — not
 * every record write — so these are what can go stale: the activity counter, and a record's
 * discussion when a message on it reaches the user (a follower who handles notifications in Odoo,
 * edits, deletions). A follower notified by email gets no bus event, in Odoo's own client too.
 */
import type { BusNotification } from "./bus.js";

export interface BusEffects {
  /** Query keys (their first part) to refetch. */
  invalidate: string[];
  /** Threads whose discussion changed; `"all"` when Odoo doesn't say which. */
  threads: { model: string; id: number }[] | "all";
}

type StoreMessage = { thread?: { model: string; id: number }; model?: string; res_id?: number };

type Stored = { "mail.message"?: StoreMessage[]; store_data?: Stored };

function threadsIn(payload: unknown): { model: string; id: number }[] {
  const p = payload as Stored | null;
  const msgs = p?.["mail.message"] ?? p?.store_data?.["mail.message"] ?? [];
  return msgs.flatMap((m) =>
    m.thread ? [m.thread] : m.model && m.res_id ? [{ model: m.model, id: m.res_id }] : [],
  );
}

export function effectsOf(list: readonly BusNotification[]): BusEffects {
  const invalidate = new Set<string>();
  const threads: { model: string; id: number }[] = [];
  let all = false;
  for (const { message } of list) {
    const { type, payload } = message;
    if (type === "mail.activity/updated") invalidate.add("my-activities");
    else if (type === "mail.message/delete") all = true;
    else if (["mail.message/notification", "mail.message/inbox", "mail.record/insert"].includes(type))
      threads.push(...threadsIn(payload));
  }
  return { invalidate: [...invalidate], threads: all ? "all" : threads };
}

export function touches(e: BusEffects, model: string, id: number): boolean {
  return e.threads === "all" || e.threads.some((t) => t.model === model && t.id === id);
}
