/**
 * The accounting dashboard (P5.7), headless. Journal cards are Odoo's own: each journal's
 * `kanban_dashboard` (bank balance, lines to reconcile, invoices waiting and late, bills to pay —
 * computed and formatted by Odoo) and its graph; a card's figure opens through the journal's own
 * method (`open_action`…), as Odoo's dashboard does. The KPIs are totals of posted journal items,
 * each kept with its domain so a tile opens exactly the items it adds up.
 */
import type { PyValue } from "@novi/odoo-expr";

import { type Kpi, periodRange, total } from "./dashboard.js";
import type { Rpc } from "./model/observable.js";

export interface JournalCard {
  id: number;
  name: string;
  type: string;
  company: string;
  /** Odoo's figures for the card, as its dashboard computes them (amounts already formatted). */
  data: Record<string, unknown>;
  /** Odoo's graph: a bank's balance over time, or a sales/purchase journal's monthly totals. */
  graph: { labels?: string[]; values: (number | { x: string; y: number })[]; type?: string }[];
}

/** The journals Odoo shows on its accounting dashboard, with its figures. */
export async function loadJournalCards(rpc: Rpc): Promise<JournalCard[]> {
  const rows = await rpc<Record<string, unknown>[]>("account.journal", "search_read", {
    kwargs: {
      domain: [["show_on_dashboard", "=", true]],
      fields: ["name", "type", "company_id", "kanban_dashboard", "kanban_dashboard_graph"],
      order: "sequence, id",
    },
  });
  const json = (v: unknown) => {
    try {
      return typeof v === "string" && v ? JSON.parse(v) : undefined;
    } catch {
      return undefined;
    }
  };
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    type: String(r.type),
    company: ((r.company_id as [number, string] | false) || [0, ""])[1],
    data: (json(r.kanban_dashboard) as Record<string, unknown>) ?? {},
    graph: (json(r.kanban_dashboard_graph) as JournalCard["graph"]) ?? [],
  }));
}

/** A card's link: the journal's own method, with the card's context (Odoo's action back). */
export function journalAction(
  rpc: Rpc,
  journalId: number,
  method: string,
  context: Record<string, unknown> = {},
) {
  return rpc<Record<string, unknown> | false>("account.journal", method, {
    ids: [journalId],
    kwargs: { context },
  });
}

export type AccountingKpiKey = "cash" | "receivables" | "payables" | "overdue" | "profit";
export const ACCOUNTING_KPI_KEYS: readonly AccountingKpiKey[] = [
  "cash",
  "receivables",
  "payables",
  "overdue",
  "profit",
];
/** Where a tile's journal items open. */
export const JOURNAL_ITEMS_ACTION = "account.action_account_moves_all_a";

const INCOME = ["income", "income_other"];
const EXPENSE = ["expense", "expense_depreciation", "expense_direct_cost"];

/**
 * The KPIs, as of today: cash on hand, what customers owe, what is owed to vendors, what customers
 * owe past its due date, and this month's profit. Amounts are signed as people read them (what is
 * owed to vendors and a profit are positive).
 */
export async function loadAccountingKpis(rpc: Rpc, today = new Date()): Promise<Kpi<AccountingKpiKey>[]> {
  const posted: PyValue[] = [["parent_state", "=", "posted"]];
  const type = (types: string[]): PyValue => ["account_id.account_type", "in", types];
  const day = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const month = periodRange("month", today);
  const open = (t: string): PyValue[] => [...posted, type([t]), ["reconciled", "=", false]];
  const specs: { key: AccountingKpiKey; domain: PyValue[]; measure: string; sign: 1 | -1 }[] = [
    { key: "cash", domain: [...posted, type(["asset_cash"])], measure: "balance", sign: 1 },
    { key: "receivables", domain: open("asset_receivable"), measure: "amount_residual", sign: 1 },
    { key: "payables", domain: open("liability_payable"), measure: "amount_residual", sign: -1 },
    {
      key: "overdue",
      domain: [...open("asset_receivable"), ["date_maturity", "<", day(today)]],
      measure: "amount_residual",
      sign: 1,
    },
    {
      key: "profit",
      domain: [
        ...posted,
        type([...INCOME, ...EXPENSE]),
        ["date", ">=", month.from.slice(0, 10)],
        ["date", "<", month.to.slice(0, 10)],
      ],
      measure: "balance",
      sign: -1,
    },
  ];
  const totals = await Promise.all(specs.map((s) => total(rpc, "account.move.line", s.domain, s.measure)));
  return specs.map((s, i) => ({
    key: s.key,
    value: totals[i]!.value === undefined ? undefined : s.sign * totals[i]!.value!,
    kind: "money" as const,
    currency: totals[i]!.currency ?? "company",
    open: { action: JOURNAL_ITEMS_ACTION, domain: s.domain },
  }));
}
