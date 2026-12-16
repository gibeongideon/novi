/**
 * Accounting reports (P5.4), headless: any `account.report` (balance sheet, P&L, ledgers, aged
 * balances, tax…) through the methods Odoo 20's own report screen calls. Odoo builds the options,
 * computes the lines, formats every figure and unfolds a line into its children; NOVI shows them.
 * A report may forward to a variant (a country's P&L): Odoo then puts the variant's id in the
 * options, and every later call goes to `options.report_id`, as Odoo's screen does.
 */
import type { Rpc } from "./model/observable.js";

/** Odoo's report options: opaque to NOVI except the few keys it reads; sent back as they are. */
export type ReportOptions = Record<string, unknown> & {
  report_id: number;
  columns: ReportColumn[];
  column_headers?: { name: string }[][];
  date?: { string?: string; date_from?: string; date_to?: string };
};

export interface ReportColumn {
  name: string;
  expression_label: string;
  figure_type: string;
}

export interface ReportCell {
  /** The figure as Odoo formatted it ("106,194.00"); "" when blank. */
  name: string;
  no_format: unknown;
  figure_type: string;
  is_zero?: boolean;
}

export interface ReportLine {
  id: string;
  name: string;
  level: number;
  columns: ReportCell[];
  parent_id?: string;
  unfoldable: boolean;
  unfolded: boolean;
  expand_function?: string | null;
  groupby?: string | null;
  horizontal_split_side?: string | null;
  /** Odoo marks totals with its own classes; NOVI reads only "total". */
  class?: string;
}

export interface ReportData {
  name: string;
  options: ReportOptions;
  lines: ReportLine[];
}

/** Odoo's options for the report, from the previous ones (filters the user changed). */
export function reportOptions(rpc: Rpc, reportId: number, previous: Record<string, unknown> = {}) {
  return rpc<ReportOptions>("account.report", "get_options", {
    ids: [reportId],
    kwargs: { previous_options: previous },
  });
}

/** The report's lines for those options (from the variant the options name). */
export async function loadReport(rpc: Rpc, options: ReportOptions): Promise<ReportData> {
  const info = await rpc<{ lines: ReportLine[]; report: { name: string } }>(
    "account.report",
    "get_report_information",
    { ids: [options.report_id], kwargs: { options } },
  );
  return { name: info.report.name, options, lines: info.lines };
}

/** Opens a report: its options, then its lines. */
export async function openReport(rpc: Rpc, reportId: number, previous: Record<string, unknown> = {}) {
  return loadReport(rpc, await reportOptions(rpc, reportId, previous));
}

/** The lines one line unfolds into (accounts under a section, entries under an account…). */
export function expandReportLine(rpc: Rpc, options: ReportOptions, line: ReportLine) {
  return rpc<ReportLine[]>("account.report", "get_expanded_lines", {
    ids: [options.report_id],
    kwargs: {
      options,
      line_dict_id: line.id,
      groupby: line.groupby ?? null,
      expand_function_name: line.expand_function ?? null,
      horizontal_split_side: line.horizontal_split_side ?? null,
      line_comparison_base_value: null,
    },
  });
}

/** Whether `line` sits under `ancestor` (Odoo's parent ids chain). */
export function isUnder(lines: readonly ReportLine[], line: ReportLine, ancestor: string): boolean {
  for (let p = line.parent_id; p; p = lines.find((l) => l.id === p)?.parent_id)
    if (p === ancestor) return true;
  return false;
}
