/**
 * The filters an accounting report offers (P5.4.3), read from Odoo's options: only what the
 * report shows (`filters.show_*`, its periods, its journals) appears. Each change is a partial
 * options object; the report reopens from it.
 */
import { type ReportOptions, shiftPeriod } from "@novi/engine";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Input,
  Select,
  useT,
} from "@novi/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

const COMPARISONS = ["no_comparison", "previous_period", "same_last_year"] as const;
const COMPARISON_LABEL = {
  no_comparison: "report.noComparison",
  previous_period: "report.previousPeriod",
  same_last_year: "report.sameLastYear",
} as const;

export function ReportFilters({
  options,
  busy,
  onChange,
}: {
  options: ReportOptions;
  busy: boolean;
  onChange(changes: Record<string, unknown>): void;
}) {
  const t = useT();
  const show = options.filters ?? {};
  const date = options.date;
  const range = !!options.filter_date?.range_mode;
  const periods = Object.values(options.filter_date?.filters ?? {}).sort((a, b) => a.sequence - b.sequence);
  const [custom, setCustom] = useState(date?.period_type === "custom");
  const journals = options.journals?.filter((j) => j.model !== "account.journal.group") ?? [];
  const hasOptions = !!show.show_draft || show.show_hide_0_lines === "optional" || journals.length > 0;
  const step = (dir: 1 | -1) => {
    const d = shiftPeriod(options, dir);
    if (d) onChange({ date: d });
  };

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={busy}>
      {date && (
        <>
          <Select
            className="w-auto"
            aria-label={t("report.period")}
            disabled={busy}
            value={custom ? "custom" : (date.period_type ?? "")}
            onChange={(e) => {
              const type = e.target.value;
              setCustom(type === "custom");
              if (type !== "custom") onChange({ date: { period_type: type, date_to: date.date_to } });
            }}
          >
            {periods.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
            <option value="custom">{t("report.custom")}</option>
          </Select>
          {custom ? (
            <>
              {range && (
                <Input
                  type="date"
                  className="w-auto"
                  aria-label={t("report.from")}
                  defaultValue={date.date_from ?? ""}
                  onBlur={(e) =>
                    e.target.value &&
                    onChange({
                      date: { period_type: "custom", date_from: e.target.value, date_to: date.date_to },
                    })
                  }
                />
              )}
              <Input
                type="date"
                className="w-auto"
                aria-label={t("report.to")}
                defaultValue={date.date_to ?? ""}
                onBlur={(e) =>
                  e.target.value &&
                  onChange({
                    date: { period_type: "custom", date_from: date.date_from, date_to: e.target.value },
                  })
                }
              />
            </>
          ) : (
            <div className="flex items-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("report.previous")}
                disabled={busy || !shiftPeriod(options, -1)}
                onClick={() => step(-1)}
              >
                <ChevronLeft />
              </Button>
              <span className="min-w-28 text-center text-sm font-medium">{date.string}</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("report.next")}
                disabled={busy || !shiftPeriod(options, 1)}
                onClick={() => step(1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </>
      )}
      {!!show.show_period_comparison && options.comparison && (
        <>
          <Select
            className="w-auto"
            aria-label={t("report.compare")}
            disabled={busy}
            value={options.comparison.filter}
            onChange={(e) =>
              onChange({
                comparison: { filter: e.target.value, number_period: options.comparison!.number_period || 1 },
              })
            }
          >
            {COMPARISONS.map((c) => (
              <option key={c} value={c}>
                {t(COMPARISON_LABEL[c])}
              </option>
            ))}
          </Select>
          {options.comparison.filter !== "no_comparison" && (
            <Input
              type="number"
              min={1}
              max={12}
              className="w-20"
              aria-label={t("report.periods")}
              defaultValue={options.comparison.number_period}
              onBlur={(e) => {
                const n = Math.max(1, Math.min(12, Number(e.target.value) || 1));
                if (n !== options.comparison!.number_period)
                  onChange({ comparison: { filter: options.comparison!.filter, number_period: n } });
              }}
            />
          )}
        </>
      )}
      {hasOptions && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" disabled={busy}>
              {t("report.options")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {!!show.show_draft && (
              <DropdownMenuCheckboxItem
                checked={!!options.all_entries}
                onCheckedChange={(v) => onChange({ all_entries: !!v })}
              >
                {t("report.drafts")}
              </DropdownMenuCheckboxItem>
            )}
            {show.show_hide_0_lines === "optional" && (
              <DropdownMenuCheckboxItem
                checked={!!options.hide_0_lines}
                onCheckedChange={(v) => onChange({ hide_0_lines: !!v })}
              >
                {t("report.hideZero")}
              </DropdownMenuCheckboxItem>
            )}
            {journals.map((j) => (
              <DropdownMenuCheckboxItem
                key={String(j.id)}
                checked={!!j.selected}
                onCheckedChange={(v) =>
                  onChange({
                    journals: options.journals!.map((x) =>
                      x.id === j.id && x.model === j.model ? { ...x, selected: !!v } : x,
                    ),
                  })
                }
              >
                {j.name}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
