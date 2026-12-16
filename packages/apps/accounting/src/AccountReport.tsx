/**
 * Any Odoo accounting report (P5.4, D-74), for the `account_report` client action: balance
 * sheet, P&L, ledgers, aged balances, tax… Odoo computes and formats every figure; NOVI lays the
 * lines out in its own table and unfolds a line into its children (sections → accounts →
 * entries) on demand. The filters are the ones the report offers, as Odoo describes them: its
 * periods (stepped back and forth, Odoo builds each one) or a custom range, a comparison with
 * earlier periods, draft entries, zero lines, journals. Every change reopens the report from the
 * changed options; unfolded lines stay unfolded. Its PDF and XLSX are Odoo's own files.
 */
import {
  downloadAccountReport,
  expandReportLine,
  isUnder,
  openReport,
  refilterReport,
  type ReportData,
  reportExports,
  type ReportLine,
  useFileTransport,
} from "@novi/engine";
import { Button, cn, saveFile, Skeleton, useT } from "@novi/ui";
import type { ClientActionProps } from "@novi/views";
import { ChevronDown, ChevronRight, Download } from "lucide-react";
import { useEffect, useState } from "react";

import { ReportFilters } from "./ReportFilters.js";

/** Indentation per line level (Tailwind needs the class names written out). */
const INDENT = ["pl-3", "pl-6", "pl-9", "pl-12", "pl-16", "pl-20"];

/** Figures align right; text columns (date, partner…) left. */
const NUMERIC = new Set(["monetary", "float", "integer", "percentage"]);
const align = (figureType: string) => (NUMERIC.has(figureType) ? "text-right" : "text-left");

const isTotal = (l: ReportLine) => l.id.endsWith("total~~") || !!l.class?.includes("total");

export function AccountReport({ context, onError }: ClientActionProps) {
  const t = useT();
  const io = useFileTransport();
  const { rpc } = io;
  const reportId = Number(context.report_id);
  const [report, setReport] = useState<ReportData>();
  const [busy, setBusy] = useState<string>();

  useEffect(() => {
    if (!reportId) return;
    openReport(rpc, reportId).then(setReport).catch(onError);
  }, [rpc, reportId, onError]);

  if (!report) return <Skeleton className="h-96" />;
  const { options, lines } = report;
  const unfolded = new Set(options.unfolded_lines ?? []);

  /** Reopens the report with changed options (the user's filter). */
  const refilter = (changes: Record<string, unknown>) => {
    setBusy("filters");
    refilterReport(rpc, reportId, options, changes)
      .then(setReport)
      .catch(onError)
      .finally(() => setBusy(undefined));
  };

  const toggle = (line: ReportLine) => {
    if (line.unfolded) {
      unfolded.delete(line.id);
      setReport({
        ...report,
        options: { ...options, unfolded_lines: [...unfolded] },
        lines: lines
          .filter((l) => !isUnder(lines, l, line.id))
          .map((l) => (l.id === line.id ? { ...l, unfolded: false } : l)),
      });
      return;
    }
    setBusy(line.id);
    expandReportLine(rpc, options, line)
      .then((children) => {
        const at = lines.findIndex((l) => l.id === line.id);
        // Odoo returns the children and, last, the line's total when it has one: keep the ones
        // not already shown (the total)
        const shown = new Set(lines.map((l) => l.id));
        const next = [...lines];
        next.splice(at + 1, 0, ...children.filter((c) => !shown.has(c.id)));
        next[at] = { ...line, unfolded: true };
        unfolded.add(line.id);
        setReport({ ...report, options: { ...options, unfolded_lines: [...unfolded] }, lines: next });
      })
      .catch(onError)
      .finally(() => setBusy(undefined));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ReportFilters options={options} busy={busy === "filters"} onChange={refilter} />
        <div className="ml-auto flex gap-2">
          {reportExports(options).map((b) => (
            <Button
              key={b.action_param}
              size="sm"
              loading={busy === b.action_param}
              disabled={!!busy}
              onClick={() => {
                setBusy(b.action_param);
                downloadAccountReport(io, options, b)
                  .then(({ blob, filename }) => saveFile(blob, filename))
                  .catch(onError)
                  .finally(() => setBusy(undefined));
              }}
            >
              <Download aria-hidden />
              {b.file_export_type ?? b.name}
            </Button>
          ))}
        </div>
      </div>
      <div className="overflow-auto rounded-md border border-border bg-surface">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface-sunken">
            {(options.column_headers?.length === 1 && options.column_headers[0]!.length === 1
              ? []
              : (options.column_headers ?? [])
            ).map((level, i) => (
              <tr key={i}>
                <th />
                {level.map((h, j) => (
                  <th
                    key={j}
                    colSpan={options.columns.length / level.length}
                    className="px-3 py-2 text-right font-semibold"
                  >
                    {h.name}
                  </th>
                ))}
              </tr>
            ))}
            <tr>
              <th className="px-3 py-2 text-left font-semibold">{report.name}</th>
              {options.columns.map((c, i) => (
                <th key={i} className={cn("px-3 py-2 font-semibold", align(c.figure_type))}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr
                key={line.id}
                className={cn(
                  "border-t border-border",
                  (line.level === 0 || isTotal(line)) && "font-semibold",
                  line.level === 0 && "bg-surface-sunken",
                )}
              >
                <td className={cn("py-1.5 pr-3", INDENT[Math.min(line.level, INDENT.length - 1)])}>
                  {line.unfoldable ? (
                    <button
                      type="button"
                      aria-expanded={line.unfolded}
                      disabled={busy === line.id}
                      onClick={() => toggle(line)}
                      className="inline-flex items-center gap-1 text-left hover:text-primary"
                    >
                      {line.unfolded ? (
                        <ChevronDown className="size-4" />
                      ) : (
                        <ChevronRight className="size-4" />
                      )}
                      {line.name}
                    </button>
                  ) : (
                    <span className={cn(!line.unfoldable && line.level > 0 && "pl-5")}>{line.name}</span>
                  )}
                </td>
                {line.columns.map((c, i) => (
                  <td
                    key={i}
                    className={cn(
                      "px-3 py-1.5 tabular-nums",
                      align(c.figure_type),
                      c.is_zero && "text-text-muted",
                    )}
                  >
                    {c.name}
                  </td>
                ))}
              </tr>
            ))}
            {!lines.length && (
              <tr>
                <td colSpan={options.columns.length + 1} className="px-3 py-6 text-center text-text-muted">
                  {t("analysis.empty")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
