/**
 * Odoo's bus, headless (P3.8.1, P3.8.5): one websocket to `/websocket?version=<worker version>`,
 * subscribed with the last notification id seen, so nothing is missed across reconnects. It
 * reconnects with exponential backoff and jitter; when the socket can't be opened (a proxy that
 * refuses upgrades, say) it polls `/websocket/peek_notifications` until the socket works again.
 * An `OUTDATED_VERSION` close means Odoo was updated: the version is fetched again.
 */

export interface BusNotification {
  id: number;
  message: { type: string; payload: unknown };
}

export interface BusOptions {
  /** Origin of the websocket, e.g. `wss://acme.novi.app` (same origin as the app). */
  wsOrigin: string;
  /** Odoo's `bus_info` from the session: worker version and the last notification id. */
  busInfo(): Promise<{ worker_version?: string; last_id?: number }>;
  /** Odoo's polling route, the fallback. */
  peek(params: {
    channels: string[];
    last: number;
    is_first_poll?: boolean;
  }): Promise<{ notifications: BusNotification[] }>;
  onNotifications(list: BusNotification[]): void;
  /** Extra channels (Odoo adds the user's own: partner, user, groups, broadcast). */
  channels?: string[];
  WebSocket?: typeof globalThis.WebSocket;
  /** Delay before the first reconnect, doubled each time up to `maxDelayMs`. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Failed socket attempts in a row before polling starts. */
  failuresBeforePolling?: number;
  pollMs?: number;
}

export type BusState = "connecting" | "open" | "polling" | "stopped";

export class Bus {
  private ws?: WebSocket;
  private last = 0;
  private version?: string;
  private failures = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setTimeout>;
  private polled = false;
  private stopped = true;
  state: BusState = "stopped";

  constructor(private readonly o: BusOptions) {}

  async start(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;
    await this.refreshInfo(true);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.state = "stopped";
    clearTimeout(this.retry);
    clearTimeout(this.poll);
    const ws = this.ws;
    this.ws = undefined;
    ws?.close(1000);
  }

  private async refreshInfo(first = false) {
    const info = await this.o.busInfo().catch(() => ({}) as { worker_version?: string; last_id?: number });
    this.version = info.worker_version ?? this.version;
    if (first && info.last_id) this.last = Math.max(this.last, info.last_id);
  }

  private connect() {
    if (this.stopped) return;
    this.state = this.poll ? "polling" : "connecting";
    const WS = this.o.WebSocket ?? globalThis.WebSocket;
    const url = `${this.o.wsOrigin}/websocket?version=${encodeURIComponent(this.version ?? "")}`;
    let opened = false;
    let ws: WebSocket;
    try {
      ws = new WS(url);
    } catch {
      return this.failed();
    }
    this.ws = ws;
    ws.onopen = () => {
      opened = true;
      this.failures = 0;
      this.stopPolling();
      this.state = "open";
      ws.send(
        JSON.stringify({
          event_name: "subscribe",
          data: { channels: this.o.channels ?? [], last: this.last, check_outdated: true },
        }),
      );
    };
    ws.onmessage = (e: MessageEvent) => {
      let data: unknown;
      try {
        data = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (Array.isArray(data)) this.deliver(data as BusNotification[]);
    };
    ws.onclose = (e: CloseEvent) => {
      if (this.ws !== ws || this.stopped) return;
      this.ws = undefined;
      if (e.reason === "OUTDATED_VERSION") {
        // Odoo was updated: take the new worker version, then reconnect
        void this.refreshInfo().then(() => this.schedule(0));
        return;
      }
      if (opened && e.code === 1000) return this.schedule(0);
      this.failed();
    };
  }

  private failed() {
    this.failures += 1;
    if (this.failures >= (this.o.failuresBeforePolling ?? 3)) this.startPolling();
    const base = this.o.baseDelayMs ?? 1000;
    const delay = Math.min(this.o.maxDelayMs ?? 60_000, base * 2 ** (this.failures - 1));
    this.schedule(delay / 2 + Math.random() * (delay / 2));
  }

  private schedule(ms: number) {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), ms);
  }

  private deliver(list: BusNotification[]) {
    const fresh = list.filter((n) => n.id > this.last);
    if (!fresh.length) return;
    this.last = Math.max(...fresh.map((n) => n.id));
    this.o.onNotifications(fresh);
  }

  private startPolling() {
    if (this.poll || this.stopped) return;
    this.state = "polling";
    const tick = async () => {
      try {
        const r = await this.o.peek({
          channels: this.o.channels ?? [],
          last: this.last,
          ...(this.polled ? {} : { is_first_poll: true }),
        });
        this.polled = true;
        this.deliver(r.notifications);
      } catch {
        // keep polling: the next tick tries again
      }
      if (this.poll && !this.stopped) this.poll = setTimeout(tick, this.o.pollMs ?? 15_000);
    };
    this.poll = setTimeout(tick, 0);
  }

  private stopPolling() {
    clearTimeout(this.poll);
    this.poll = undefined;
  }
}
