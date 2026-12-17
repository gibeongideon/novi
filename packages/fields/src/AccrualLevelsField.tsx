/**
 * `accrual_levels` (P6.6.3, D-99): an accrual plan's milestones as NOVI's own cards (D-23), in
 * their order. A card says when the milestone starts, what it adds and how often, its cap, what
 * happens to unused time and what it gives in a year (Odoo's `yearly_gain`), in Odoo's own labels
 * (`fields_get`). A card opens the milestone in Odoo's form; "Add a milestone" runs Odoo's
 * `action_create_accrual_plan_level`, as Odoo's widget does. The milestones are read by plan, so a
 * milestone saved in its dialog shows at once.
 */
import { useFileTransport, useFormat } from "@novi/engine";
import { Button, Skeleton, useT } from "@novi/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { FieldProps } from "./contract.js";
import { useRelationalActions } from "./relational.js";

type Level = Record<string, unknown> & { id: number };
type Labels = Record<string, { string: string; selection?: [string, string][] }>;

const FIELDS = [
  "sequence",
  "milestone_date",
  "start_count",
  "start_type",
  "added_value",
  "added_value_type",
  "frequency",
  "cap_accrued_time",
  "maximum_leave",
  "action_with_unused_accruals",
  "yearly_gain",
];

export function AccrualLevelsField(props: FieldProps<unknown>) {
  const t = useT();
  const format = useFormat();
  const { rpc } = useFileTransport();
  const related = useRelationalActions();
  const plan = props.owner?.id;
  const [levels, setLevels] = useState<Level[] | undefined>();
  const [labels, setLabels] = useState<Labels>({});
  const count = Array.isArray(props.value) ? props.value.length : 0;

  const load = useCallback(async () => {
    if (!plan) return setLevels([]);
    const [rows, meta] = await Promise.all([
      rpc<Level[]>("hr.leave.accrual.level", "search_read", {
        kwargs: { domain: [["accrual_plan_id", "=", plan]], fields: FIELDS, order: "sequence, id" },
      }),
      rpc<Labels>("hr.leave.accrual.level", "fields_get", {
        kwargs: { allfields: FIELDS, attributes: ["string", "selection"] },
      }),
    ]);
    setLevels(rows);
    setLabels(meta);
  }, [plan, rpc]);
  useEffect(() => {
    void load();
  }, [load, count]);

  if (!levels) return <Skeleton className="h-24" />;
  const choice = (l: Level, f: string) =>
    labels[f]?.selection?.find(([k]) => k === l[f])?.[1] ?? String(l[f] ?? "");
  const n = (v: unknown) => format.float(Number(v ?? 0), { digits: Number(v) % 1 ? 2 : 0 });

  return (
    <div className="grid gap-3">
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {levels.map((l, i) => (
          <li key={l.id}>
            <button
              type="button"
              disabled={!related}
              onClick={() =>
                related &&
                void Promise.resolve(
                  related.open("hr.leave.accrual.level", l.id, t("accrual.milestone", { n: i + 1 })),
                ).then(load)
              }
              className="grid h-full w-full content-start gap-1 rounded-md border border-border bg-surface p-3 text-start text-sm hover:border-primary"
            >
              <span className="text-xs font-semibold uppercase text-text-muted">
                {t("accrual.milestone", { n: i + 1 })}
              </span>
              <span className="text-text-muted">
                {l.milestone_date === "after"
                  ? t("accrual.startsAfter", { n: n(l.start_count), unit: choice(l, "start_type") })
                  : choice(l, "milestone_date")}
              </span>
              <span className="text-base font-semibold">
                +{n(l.added_value)} {choice(l, "added_value_type")} · {choice(l, "frequency")}
              </span>
              {l.cap_accrued_time ? (
                <span>
                  {labels.maximum_leave?.string ?? "maximum_leave"}: {n(l.maximum_leave)}
                </span>
              ) : null}
              <span>
                {labels.action_with_unused_accruals?.string ?? "action_with_unused_accruals"}:{" "}
                {choice(l, "action_with_unused_accruals")}
              </span>
              <span className="text-text-muted">
                {labels.yearly_gain?.string ?? "yearly_gain"}: {n(l.yearly_gain)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {props.onCall && props.mode === "edit" && !props.readonly ? (
        <span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => props.onCall!("action_create_accrual_plan_level")}
          >
            <Plus aria-hidden />
            {t("accrual.add")}
          </Button>
        </span>
      ) : null}
    </div>
  );
}
