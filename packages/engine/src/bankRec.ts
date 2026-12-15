/**
 * Bank reconciliation (P5.3), headless, as Odoo 20's own screen does it: statement lines read
 * from `account.bank.statement.line`; what can match a line is Odoo's own domain of open journal
 * items, the exact amount first (Odoo orders them for `preferred_aml_value`); every change is Odoo's
 * own statement-line method — match journal items, put the open amount on an account (receivable,
 * payable, any), set the partner (Odoo then tries its matching rules), apply a reconciliation
 * model, undo, mark reviewed. Nothing is reconciled in NOVI: Odoo does it and NOVI reads again.
 */
import type { PyValue } from "@novi/odoo-expr";

import type { Rpc } from "./model/observable.js";

type M2o = [number, string] | false;

export interface StatementLine {
  id: number;
  date: string;
  /** The bank's label (`payment_ref`). */
  label: string;
  partner?: { id: number; name: string };
  /** The partner's name as the bank wrote it, when no partner is set. */
  partnerName?: string;
  amount: number;
  currencyId: number;
  reconciled: boolean;
  /** What it was reconciled with, as Odoo names it ("INV/2026/0001, …"). */
  matched: string;
  reviewState: string;
  journal: { id: number; name: string };
  companyId: number;
  moveId: number;
}

export interface MatchCandidate {
  id: number;
  date: string;
  /** The entry's name and the item's label. */
  name: string;
  ref: string;
  partner?: string;
  account: string;
  /** What is still open, in the item's currency. */
  residual: number;
  currencyId: number;
}

const LINE_FIELDS = [
  "date",
  "payment_ref",
  "partner_id",
  "partner_name",
  "amount",
  "currency_id",
  "is_reconciled",
  "reconciled_lines_name",
  "review_state",
  "journal_id",
  "company_id",
  "move_id",
];

const name = (v: M2o) => (v ? v[1] : "");

function toLine(r: Record<string, unknown>): StatementLine {
  const partner = r.partner_id as M2o;
  return {
    id: Number(r.id),
    date: String(r.date),
    label: String(r.payment_ref || ""),
    partner: partner ? { id: partner[0], name: partner[1] } : undefined,
    partnerName: (r.partner_name as string) || undefined,
    amount: Number(r.amount),
    currencyId: (r.currency_id as M2o) ? (r.currency_id as [number, string])[0] : 0,
    reconciled: !!r.is_reconciled,
    matched: String(r.reconciled_lines_name || ""),
    reviewState: String(r.review_state || ""),
    journal: { id: (r.journal_id as [number, string])[0], name: name(r.journal_id as M2o) },
    companyId: (r.company_id as [number, string])[0],
    moveId: (r.move_id as [number, string])[0],
  };
}

/** Statement lines (a journal's, or the search's), newest first, as the screen lists them. */
export async function loadStatementLines(
  rpc: Rpc,
  domain: PyValue[],
  opts: { limit?: number; offset?: number } = {},
): Promise<{ lines: StatementLine[]; length: number }> {
  const [rows, length] = await Promise.all([
    rpc<Record<string, unknown>[]>("account.bank.statement.line", "search_read", {
      kwargs: {
        domain,
        fields: LINE_FIELDS,
        order: "date desc, id desc",
        limit: opts.limit ?? 80,
        offset: opts.offset ?? 0,
      },
    }),
    rpc<number>("account.bank.statement.line", "search_count", { kwargs: { domain } }),
  ]);
  return { lines: rows.map(toLine), length };
}

export async function loadStatementLine(rpc: Rpc, id: number): Promise<StatementLine> {
  const [row] = await rpc<Record<string, unknown>[]>("account.bank.statement.line", "read", {
    ids: [id],
    kwargs: { fields: LINE_FIELDS },
  });
  return toLine(row!);
}

/** Odoo's domain of journal items a statement line can be matched with (its screen's own). */
export function matchableDomain(line: StatementLine): PyValue[] {
  return [
    ["parent_state", "in", ["draft", "posted"]],
    ["company_id", "child_of", [line.companyId]],
    ["search_account_id.reconcile", "=", true],
    ["display_type", "not in", ["line_section", "line_note"]],
    ["reconciled", "=", false],
    "|",
    ["search_account_id.account_type", "not in", ["asset_receivable", "liability_payable"]],
    ["payment_id", "=", false],
    ["statement_line_id", "not in", [line.id]],
  ];
}

/**
 * What can match a line: open journal items, the line's partner's first when it has one, the
 * the exact amount first (Odoo orders them), optionally narrowed by a search on name or reference.
 */
export async function matchCandidates(
  rpc: Rpc,
  line: StatementLine,
  opts: { search?: string; allPartners?: boolean; limit?: number } = {},
): Promise<MatchCandidate[]> {
  const domain: PyValue[] = [...matchableDomain(line)];
  if (line.partner && !opts.allPartners) domain.push(["partner_id", "=", line.partner.id]);
  if (opts.search)
    domain.push(
      "|",
      "|",
      ["move_id.name", "ilike", opts.search],
      ["ref", "ilike", opts.search],
      ["name", "ilike", opts.search],
    );
  const rows = await rpc<Record<string, unknown>[]>("account.move.line", "search_read", {
    kwargs: {
      domain,
      fields: [
        "date",
        "move_name",
        "name",
        "ref",
        "partner_id",
        "account_id",
        "amount_residual_currency",
        "currency_id",
      ],
      limit: opts.limit ?? 40,
      context: { preferred_aml_value: line.amount, preferred_aml_currency_id: line.currencyId },
    },
  });
  return rows.map((r) => ({
    id: Number(r.id),
    date: String(r.date),
    name: [r.move_name, r.name !== r.move_name ? r.name : ""].filter(Boolean).join(" · "),
    ref: String(r.ref || ""),
    partner: name(r.partner_id as M2o) || undefined,
    account: name(r.account_id as M2o),
    residual: Number(r.amount_residual_currency),
    currencyId: (r.currency_id as M2o) ? (r.currency_id as [number, string])[0] : 0,
  }));
}

const call = (rpc: Rpc, method: string, ids: number[], kwargs: Record<string, unknown> = {}) =>
  rpc("account.bank.statement.line", method, { ids, kwargs });

/** Reconciles the line with journal items (partly, if they don't cover it). */
export function matchItems(rpc: Rpc, line: StatementLine, itemIds: number[]) {
  return call(rpc, "set_line_bank_statement_line", [line.id], { move_lines_ids: itemIds });
}

/** Sets the line's partner; Odoo then tries its matching rules on it. */
export function setStatementPartner(rpc: Rpc, line: StatementLine, partnerId: number) {
  return call(rpc, "set_partner_bank_statement_line", [line.id], { partner_id: partnerId });
}

/** Books what is still open on the line to an account (the open, suspense item takes it). */
export async function setStatementAccount(rpc: Rpc, line: StatementLine, accountId: number) {
  const open = await openItem(rpc, line);
  if (!open) return;
  return call(rpc, "set_account_bank_statement_line", [line.id], { aml_ids: [open], account_id: accountId });
}

/** The line's receivable or payable account: its partner's, else the company's first. */
export async function partnerAccount(rpc: Rpc, line: StatementLine, kind: "receivable" | "payable") {
  const field = `property_account_${kind}_id`;
  if (line.partner) {
    const [p] = await rpc<Record<string, M2o>[]>("res.partner", "read", {
      ids: [line.partner.id],
      kwargs: { fields: [field], context: { allowed_company_ids: [line.companyId] } },
    });
    const v = p?.[field];
    if (v) return v[0];
  }
  const [id] = await rpc<number[]>("account.account", "search", {
    kwargs: {
      domain: [
        ["company_ids", "=", line.companyId],
        ["account_type", "=", kind === "receivable" ? "asset_receivable" : "liability_payable"],
      ],
      limit: 1,
    },
  });
  return id;
}

/** The line's journal item still on the journal's suspense account (what isn't matched yet). */
async function openItem(rpc: Rpc, line: StatementLine): Promise<number | undefined> {
  const [journal] = await rpc<{ suspense_account_id: M2o }[]>("account.journal", "read", {
    ids: [line.journal.id],
    kwargs: { fields: ["suspense_account_id"] },
  });
  const suspense = journal?.suspense_account_id;
  if (!suspense) return undefined;
  const [id] = await rpc<number[]>("account.move.line", "search", {
    kwargs: {
      domain: [
        ["move_id", "=", line.moveId],
        ["account_id", "=", suspense[0]],
      ],
      limit: 1,
    },
  });
  return id;
}

/** Undoes the line's reconciliation (Odoo's Undo). */
export function undoReconciliation(rpc: Rpc, line: StatementLine) {
  return call(rpc, "action_undo_reconciliation", [line.id]);
}

/** Applies a reconciliation model (Odoo's buttons of rules) to lines. */
export function applyReconcileModel(rpc: Rpc, modelId: number, lines: StatementLine[]) {
  return rpc("account.reconcile.model", "trigger_reconciliation_model", {
    ids: [modelId],
    kwargs: { statement_line_ids: lines.map((l) => l.id) },
  });
}

/** The reconciliation models a user can apply by hand (Odoo's "button" rules), for a company. */
export function manualReconcileModels(rpc: Rpc, companyId: number) {
  return rpc<{ id: number; name: string }[]>("account.reconcile.model", "search_read", {
    kwargs: {
      domain: [
        ["trigger", "=", "manual"],
        ["company_id", "in", [companyId, false]],
      ],
      fields: ["name"],
    },
  });
}

/** Marks a reconciled line reviewed (Odoo's Review). */
export function markReviewed(rpc: Rpc, line: StatementLine) {
  return rpc("account.move", "set_moves_checked", { ids: [line.moveId] });
}
