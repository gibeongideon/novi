/**
 * The accounting dashboard (P5.7, D-81), on Accounting's landing action: KPIs as of today (cash,
 * receivables, payables, overdue, this month's profit), each opening the journal items it adds up,
 * then a card per journal with Odoo's own figures (its `kanban_dashboard`): invoices or bills to
 * validate, awaiting payment and late; a bank's balance and lines to reconcile. A figure opens
 * through the journal's own method, as in Odoo; a bank's lines open NOVI's reconciliation page.
 * NOVI's own layout (D-23); every number is Odoo's.
 */
import {
  ACCOUNTING_KPI_KEYS,
  type AccountingKpiKey,
  journalAction,
  type JournalCard,
  type Kpi,
  loadAccountingKpis,
  loadJournalCards,
  useCompanyCurrency,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import { Button, cn, Skeleton, useT } from "@novi/ui";
import type { RecordsOverrideProps } from "@novi/views";
import { useEffect, useState } from "react";

type Link = { label: string; amount?: string; method: string; context?: Record<string, unknown> };

/** The figures a journal's card shows, with the journal method each one opens (Odoo's own). */
function links(card: JournalCard, t: ReturnType<typeof useT>): Link[] {
  const d = card.data;
  const out: Link[] = [];
  const add = (
    count: unknown,
    label: Parameters<typeof t>[0],
    amount: unknown,
    context: Record<string, unknown>,
  ) => {
    const n = Number(count ?? 0);
    if (n) out.push({ label: t(label, { n }), amount: String(amount ?? ""), method: "open_action", context });
  };
  if (card.type === "sale" || card.type === "purchase") {
    const posted = { search_default_posted: "1", journal_type: card.type };
    add(d.number_draft, "acc.toValidate", d.sum_draft, { search_default_draft: "1" });
    add(d.number_waiting, "acc.awaiting", d.sum_waiting, { search_default_open: "1", ...posted });
    add(d.number_late, "acc.late", d.sum_late, { search_default_late: "1", ...posted });
  } else if (card.type === "general") {
    add(d.number_to_check, "acc.toReview", d.to_check_balance, { search_default_to_check: true });
  }
  return out;
}

export function JournalDashboard({ onAction }: RecordsOverrideProps) {
  const t = useT();
  const fmt = useFormat();
  const companyCurrency = useCompanyCurrency();
  const { rpc } = useFileTransport();
  const [kpis, setKpis] = useState<Kpi<AccountingKpiKey>[]>();
  const [cards, setCards] = useState<JournalCard[]>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    loadAccountingKpis(rpc).then(setKpis).catch(setError);
    loadJournalCards(rpc).then(setCards).catch(setError);
  }, [rpc]);

  const open = (card: JournalCard, method: string, context?: Record<string, unknown>) =>
    journalAction(rpc, card.id, method, context)
      .then((a) => a && onAction(a))
      .catch(setError);
  const companies = new Set(cards?.map((c) => c.company)).size > 1;

  if (error) throw error;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {(kpis ?? ACCOUNTING_KPI_KEYS.map((key) => ({ key }) as Kpi<AccountingKpiKey>)).map((k) =>
          kpis ? (
            <button
              key={k.key}
              type="button"
              onClick={() =>
                onAction({
                  type: "ir.actions.act_window",
                  name: t(`acc.${k.key}`),
                  res_model: "account.move.line",
                  views: [[false, "list"]],
                  domain: k.open.domain,
                })
              }
              className="grid gap-1 rounded-md border border-border bg-surface p-4 text-left hover:border-primary"
            >
              <span className="text-sm text-text-muted">{t(`acc.${k.key}`)}</span>
              <span
                className={cn("text-2xl font-semibold tabular-nums", (k.value ?? 0) < 0 && "text-danger")}
              >
                {fmt.monetary(k.value ?? 0, (k.currency === "company" ? companyCurrency : k.currency) ?? "")}
              </span>
            </button>
          ) : (
            <Skeleton key={k.key} className="h-20" />
          ),
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {!cards
          ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)
          : cards.map((card) => {
              const bank = card.type === "bank" || card.type === "cash" || card.type === "credit";
              const toReconcile = Number(card.data.number_to_reconcile ?? 0);
              return (
                <section
                  key={card.id}
                  aria-label={card.name}
                  className="grid content-start gap-3 rounded-md border border-border bg-surface p-4"
                >
                  <header className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        className="text-left font-semibold hover:text-primary"
                        onClick={() => open(card, "open_action")}
                      >
                        {card.name}
                      </button>
                      {companies && <p className="text-xs text-text-muted">{card.company}</p>}
                    </div>
                    {bank && card.data.account_balance ? (
                      <div className="text-right">
                        <p className="text-xs text-text-muted">{t("acc.balance")}</p>
                        <p className="font-semibold tabular-nums">{String(card.data.account_balance)}</p>
                      </div>
                    ) : null}
                  </header>
                  {bank ? (
                    toReconcile ? (
                      <Button asChild size="sm" variant="primary" className="justify-self-start">
                        <a href={`/page/bank-reconciliation?journal=${card.id}`}>
                          {t("acc.toReconcile", { n: toReconcile })}
                        </a>
                      </Button>
                    ) : null
                  ) : (
                    <ul className="grid gap-1 text-sm">
                      {links(card, t).map((l) => (
                        <li key={l.label}>
                          <button
                            type="button"
                            onClick={() => open(card, l.method, l.context)}
                            className="flex w-full justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-surface-sunken"
                          >
                            <span>{l.label}</span>
                            <span className="tabular-nums">{l.amount}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
      </div>
    </div>
  );
}
