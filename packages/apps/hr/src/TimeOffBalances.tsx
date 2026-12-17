/**
 * Time-off balances (P6.6.1, D-97) above "My Time Off": a tile per time type with what is left
 * (or, for a type without allocations, what was taken), its allocation's expiry, and the
 * allocated / approved / waiting figures, as Odoo's time-off dashboard shows them. Every number is
 * Odoo's (`get_time_off_dashboard_data`); the layout is NOVI's (D-23). The tiles read again
 * whenever the calendar does (a new request changes them).
 */
import {
  loadTimeOffSummary,
  type TimeOffBalance,
  type TimeOffSummary,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import { colorHue } from "@novi/fields";
import { cn, Input, Skeleton, useT } from "@novi/ui";
import type { HeaderSlotProps } from "@novi/views";
import { useEffect, useState } from "react";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function TimeOffBalances({ version, onError }: HeaderSlotProps) {
  const t = useT();
  const format = useFormat();
  const { rpc } = useFileTransport();
  const [summary, setSummary] = useState<TimeOffSummary | undefined>();
  // the day the balances are on: today, or a later day when allocations accrue (P6.6.3)
  const [on, setOn] = useState(today);
  useEffect(() => {
    loadTimeOffSummary(rpc, on).then(setSummary, onError);
  }, [rpc, version, on, onError]);

  if (!summary) return <Skeleton className="h-20" />;
  if (!summary.balances.length) return null;
  const amount = (b: TimeOffBalance, n: number) =>
    b.unit === "hour"
      ? t("timeOff.hours", { n: format.float(n, { digits: n % 1 ? 2 : 0 }) })
      : t("timeOff.days", { n: format.float(n, { digits: n % 1 ? 1 : 0 }) });

  return (
    <section aria-label={t("timeOff.balances")} className="flex gap-3 overflow-x-auto pb-1">
      {summary.balances.map((b) => (
        <article
          key={b.typeId}
          data-tone={colorHue(b.color)}
          title={
            b.requiresAllocation
              ? t("timeOff.detail", {
                  allocated: amount(b, b.allocated),
                  approved: amount(b, b.approved),
                  pending: amount(b, b.pending),
                })
              : undefined
          }
          className={cn(
            "grid min-w-44 shrink-0 gap-0.5 rounded-md border px-3 py-2",
            colorHue(b.color) ? "novi-tag" : "border-border bg-surface",
          )}
        >
          <span className="text-xl font-semibold tabular-nums">{amount(b, b.value)}</span>
          <span className="truncate text-sm text-text">{b.name}</span>
          <span className="text-xs text-text-muted">
            {b.expires
              ? t("timeOff.validUntil", { date: b.expires })
              : b.requiresAllocation
                ? t("timeOff.available")
                : t("timeOff.taken")}
          </span>
        </article>
      ))}
      {summary.changesLater ? (
        <label className="grid shrink-0 content-center gap-1 text-sm text-text-muted">
          {t("timeOff.balanceOn")}
          <Input type="date" min={today()} value={on} onChange={(e) => setOn(e.target.value || today())} />
        </label>
      ) : null}
      {summary.pendingAllocations ? (
        <p className="self-center text-sm text-text-muted">
          {t("timeOff.pendingAllocations", { n: summary.pendingAllocations })}
        </p>
      ) : null}
    </section>
  );
}
