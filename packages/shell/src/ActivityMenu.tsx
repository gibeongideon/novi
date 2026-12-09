import { describeError, encodeStack, useMyActivities } from "@novi/engine";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  toast,
  useT,
} from "@novi/ui";
import { Clock } from "lucide-react";
import { useNavigate } from "react-router-dom";

/**
 * "My activities" (P3.4.3): the user's activities to do, by model, from Odoo's own counts. A group
 * opens its records with the user's activities (a fresh screen, as Odoo's menu does). Hidden when
 * the user has none.
 */
export function ActivityMenu() {
  const t = useT();
  const navigate = useNavigate();
  const mine = useMyActivities();
  const groups = mine.data?.groups ?? [];
  if (!groups.length) return null;
  const counter = mine.data?.counter ?? 0;
  const label = t("activity.mine", { count: counter });

  return (
    <DropdownMenu onOpenChange={(o) => o && void mine.refetch()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} className="relative">
          <Clock aria-hidden />
          {counter ? (
            <span
              aria-hidden
              className="absolute -end-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[0.625rem] font-semibold leading-none text-primary-text tabular-nums"
            >
              {counter > 99 ? "99+" : counter}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>{t("activity.myActivities")}</DropdownMenuLabel>
        {groups.map((g) => (
          <DropdownMenuItem
            key={`${g.model}:${g.name}`}
            className="grid gap-0.5"
            onSelect={() =>
              void mine
                .open(g)
                .then((d) => {
                  if (d.kind !== "window") return;
                  const ref = d.action.id ?? d.action.ref;
                  if (!ref) return;
                  const view = g.type === "activity" ? `?view=${encodeURIComponent(g.viewType)}` : "";
                  navigate(`${encodeStack([{ action: ref }])}${view}`);
                })
                .catch((e: unknown) => toast.error(describeError(e).message))
            }
          >
            <span className="truncate font-medium">{g.name}</span>
            <span className="flex gap-3 text-xs tabular-nums">
              {g.overdue ? (
                <span className="text-danger">{t("activity.overdueN", { count: g.overdue })}</span>
              ) : null}
              {g.today ? (
                <span className="text-warning">{t("activity.todayN", { count: g.today })}</span>
              ) : null}
              {g.planned ? (
                <span className="text-text-muted">{t("activity.plannedN", { count: g.planned })}</span>
              ) : null}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
