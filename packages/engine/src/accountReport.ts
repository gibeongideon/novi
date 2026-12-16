/**
 * Accounting reports (P5.4), headless: any `account.report` (balance sheet, P&L, ledgers, aged
 * balances, tax…) through the methods Odoo 20's own report screen calls. Odoo builds the options,
 * computes the lines, formats every figure and unfolds a line into its children; NOVI shows them.
 * A report may forward to a variant (a country's P&L): Odoo then puts the variant's id in the
 * options, and every later call goes to `options.report_id`, as Odoo's screen does.
 */
import { type ExportTransport, fileFrom } from "./export.js";
import type { Rpc } from "./model/observable.js";

/** Odoo's report options: opaque to NOVI except the few keys it reads; sent back as they are. */
export type ReportOptions = Record<string, unknown> & {
  report_id: number;
  columns: ReportColumn[];
  column_headers?: { name: string }[][];
  date?: { string?: string; date_from?: string | null; date_to?: string; period_type?: string };
  filter_date?: { range_mode: boolean; filters: Record<string, PeriodFilter> };
  filters?: Record<string, unknown>;
  comparison?: { filter: string; number_period: number };
  journals?: { id: number | string; name: string; model?: string; selected?: boolean }[];
  unfolded_lines?: string[];
  all_entries?: boolean;
  hide_0_lines?: boolean;
  /** Analytic columns (Odoo 20's analytic group-by): accounts and plans chosen. */
  analytic_accounts_groupby?: number[];
  analytic_plans_groupby?: number[];
  buttons?: ReportButton[];
};

/** A button Odoo offers on the report ("PDF", "XLSX", …); NOVI uses the file exports. */
export interface ReportButton {
  name: string;
  action: string;
  action_param?: string;
  file_export_type?: string;
}

/** A period the report offers ("month", "quarter", "year", "today"), with Odoo's label. */
export interface PeriodFilter {
  key: string;
  label: string;
  sequence: number;
  months_per_period?: number;
}

export interface ReportColumn {
  name: string;
  expression_label: string;
  figure_type: string;
}

/** One entry of a line's menu: "General Ledger", "View Journal Entry"… (Odoo's names). */
export interface CaretOption {
  name: string;
  action: string;
  action_param?: string;
}

export interface ReportCell {
  /** The figure as Odoo formatted it ("106,194.00"); "" when blank. */
  name: string;
  no_format: unknown;
  figure_type: string;
  is_zero?: boolean;
  /** The figure can be opened as the journal items behind it. */
  auditable?: boolean;
  report_line_id?: number;
  expression_label?: string;
  column_group_index?: number;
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
  /** The model whose menu the line offers (`caret_options` of the report), e.g. "account.account". */
  caret_options?: string;
  /** Odoo marks totals with its own classes; NOVI reads only "total". */
  class?: string;
}

export interface ReportData {
  name: string;
  options: ReportOptions;
  lines: ReportLine[];
  /** Each line model's menu entries. */
  caretOptions: Record<string, CaretOption[]>;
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
  const info = await rpc<{
    lines: ReportLine[];
    report: { name: string };
    caret_options: Record<string, CaretOption[]>;
  }>("account.report", "get_report_information", { ids: [options.report_id], kwargs: { options } });
  return { name: info.report.name, options, lines: info.lines, caretOptions: info.caret_options ?? {} };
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

/**
 * The report again with some options changed (a period, a comparison, journals…): Odoo rebuilds
 * the options from the previous ones, so lines the user unfolded stay unfolded.
 */
export function refilterReport(
  rpc: Rpc,
  reportId: number,
  options: ReportOptions,
  changes: Record<string, unknown>,
) {
  return openReport(rpc, reportId, { ...options, ...changes });
}

/**
 * The period before or after the shown one: a date one period away, with the period type —
 * Odoo builds the period around it (fiscal years included). Undefined when the period has no
 * length (today, custom).
 */
export function shiftPeriod(options: ReportOptions, step: 1 | -1) {
  const type = options.date?.period_type;
  const months = type ? options.filter_date?.filters[type]?.months_per_period : undefined;
  if (!type || !months || !options.date?.date_to) return undefined;
  const [y, m] = options.date.date_to.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + step * months, 1));
  return { period_type: type, date_to: d.toISOString().slice(0, 10) };
}

/** The file exports the report offers (PDF, XLSX…), as Odoo lists them. */
export const reportExports = (options: ReportOptions) =>
  (options.buttons ?? []).filter((b) => b.action === "export_file" && b.action_param);

/**
 * The report as a file (P5.4.4, D-75): Odoo's own download, `/account_reports`, with the options
 * and the export's generator (`export_to_pdf`, `export_to_xlsx`…), named as Odoo names it.
 */
export async function downloadAccountReport(
  t: Pick<ExportTransport, "postForm">,
  options: ReportOptions,
  button: ReportButton,
): Promise<{ blob: Blob; filename: string }> {
  const res = await t.postForm("/account_reports", {
    options: JSON.stringify({ ...options, export_mode: "file" }),
    file_generator: button.action_param!,
  });
  if (!res.ok) throw new Error((await res.text()).slice(0, 500) || `${res.status}`);
  return fileFrom(res, `${button.name}.${(button.file_export_type ?? "pdf").toLowerCase()}`);
}

const dispatch = (rpc: Rpc, options: ReportOptions, action: string, param: Record<string, unknown>) =>
  rpc<Record<string, unknown>>("account.report", "dispatch_report_action", {
    ids: [options.report_id],
    kwargs: { options, action, action_param: param },
  });

/** The journal items behind a figure (P5.4.5): Odoo's action for them. */
export function auditCell(rpc: Rpc, options: ReportOptions, line: ReportLine, cell: ReportCell) {
  return dispatch(rpc, options, "action_audit_cell", {
    report_line_id: cell.report_line_id,
    expression_label: cell.expression_label,
    calling_line_dict_id: line.id,
    column_group_index: cell.column_group_index,
  });
}

/** A line's menu entry (the account's general ledger, the journal entry…): Odoo's action. */
export function caretAction(rpc: Rpc, options: ReportOptions, line: ReportLine, option: CaretOption) {
  return dispatch(rpc, options, option.action, { line_id: line.id, action_param: option.action_param });
}

export interface AnalyticChoices {
  plans: { id: number; name: string }[];
  accounts: { id: number; name: string; plan: string }[];
}

/** The analytic plans and accounts a report can add columns for (P5.4.6), by name. */
export async function analyticChoices(rpc: Rpc, limit = 200): Promise<AnalyticChoices> {
  const [plans, accounts] = await Promise.all([
    rpc<{ id: number; name: string }[]>("account.analytic.plan", "search_read", {
      kwargs: { domain: [], fields: ["name"], order: "name" },
    }),
    rpc<{ id: number; name: string; plan_id: [number, string] | false }[]>(
      "account.analytic.account",
      "search_read",
      {
        kwargs: { domain: [], fields: ["name", "plan_id"], order: "name", limit },
      },
    ),
  ]);
  return {
    plans,
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, plan: a.plan_id ? a.plan_id[1] : "" })),
  };
}
