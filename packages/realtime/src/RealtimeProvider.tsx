/**
 * Starts Odoo's bus for the signed-in user (P3.8) and spreads what it says: stale queries are
 * refetched, and components listening (the open discussion) hear which threads changed.
 */
import { useBusTransport, useSession } from "@novi/engine";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

import { Bus, type BusNotification } from "./bus.js";
import { type BusEffects, effectsOf } from "./effects.js";

type Listener = (e: BusEffects) => void;
const Ctx = createContext<{ listen(l: Listener): () => void } | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const io = useBusTransport();
  const qc = useQueryClient();
  const listeners = useRef(new Set<Listener>());

  useEffect(() => {
    if (status !== "authenticated" || typeof window === "undefined") return;
    const bus = new Bus({
      wsOrigin: `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`,
      busInfo: io.busInfo,
      peek: (p) => io.peek<{ notifications: BusNotification[] }>(p),
      onNotifications: (list) => {
        const e = effectsOf(list);
        for (const key of e.invalidate) void qc.invalidateQueries({ queryKey: [key] });
        for (const l of listeners.current) l(e);
      },
    });
    void bus.start();
    return () => bus.stop();
  }, [status, io, qc]);

  const value = useMemo(
    () => ({
      listen(l: Listener) {
        listeners.current.add(l);
        return () => void listeners.current.delete(l);
      },
    }),
    [],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Calls `onChange` when Odoo's bus says something changed (no-op outside the provider). */
export function useBusEffects(onChange: Listener): void {
  const ctx = useContext(Ctx);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => ctx?.listen((e) => latest.current(e)), [ctx]);
}
