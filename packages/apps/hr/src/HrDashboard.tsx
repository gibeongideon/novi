/**
 * The HR dashboard (P6.9.1, D-104), in NOVI's own layout (D-23): headcount, who is absent today,
 * and what waits for the user's approval (time off, allocations, expenses). Every figure is
 * Odoo's count for its own screen and opens that screen with the same search.
 */
import {
  baseEvalContext,
  type HrFigure,
  type HrFigureKey,
  loadHrFigures,
  useActionManager,
  useFileTransport,
  useSession,
} from "@novi/engine";
import { type MessageKey, Skeleton, StatTile, useT } from "@novi/ui";
import type { PageProps } from "@novi/views";
import { useEffect, useState } from "react";

const LABEL: Record<HrFigureKey, MessageKey> = {
  headcount: "hrDashboard.headcount",
  absent: "hrDashboard.absent",
  timeOff: "hrDashboard.timeOff",
  allocations: "hrDashboard.allocations",
  expenses: "hrDashboard.expenses",
};

export function HrDashboard({ openRecords, onError }: PageProps) {
  const t = useT();
  const { rpc } = useFileTransport();
  const am = useActionManager();
  const { info } = useSession();
  const [figures, setFigures] = useState<HrFigure[]>();

  useEffect(() => {
    if (!info) return;
    let live = true;
    const resolve = async (xmlId: string) => {
      const d = await am.resolve(xmlId);
      return d.kind === "window" ? d.action : undefined;
    };
    loadHrFigures(rpc, resolve, baseEvalContext(info), (k) => t(LABEL[k])).then(
      (f) => live && setFigures(f),
      onError,
    );
    return () => {
      live = false;
    };
  }, [rpc, am, info, t, onError]);

  if (!figures) return <Skeleton className="h-24 w-full" />;
  const group = (keys: HrFigureKey[]) => figures.filter((f) => keys.includes(f.key));
  const tiles = (list: HrFigure[]) =>
    list.map((f) => (
      <StatTile
        key={f.key}
        label={t(LABEL[f.key])}
        value={String(f.count)}
        onClick={() => openRecords(f.action, f.domain, t(LABEL[f.key]), f.filters)}
      />
    ));
  const people = group(["headcount", "absent"]);
  const approvals = group(["timeOff", "allocations", "expenses"]);

  return (
    <div className="grid gap-6">
      {people.length ? (
        <section aria-label={t("hrDashboard.people")} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles(people)}
        </section>
      ) : null}
      {approvals.length ? (
        <section aria-labelledby="hr-approvals" className="grid gap-3">
          <h2 id="hr-approvals" className="text-sm font-semibold uppercase tracking-wide text-text-muted">
            {t("hrDashboard.approvals")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{tiles(approvals)}</div>
        </section>
      ) : null}
      {!people.length && !approvals.length ? (
        <p className="text-sm text-text-muted">{t("hrDashboard.none")}</p>
      ) : null}
    </div>
  );
}
