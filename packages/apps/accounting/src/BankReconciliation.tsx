/**
 * Bank reconciliation (P5.3, D-73): a bank account's statement lines, newest first; a line opens
 * its panel — set the partner, match it with open invoices, bills or payments (the exact amount
 * first, as Odoo orders them), put it on the receivable or payable, book it to any account, or apply one of
 * the company's rules. A reconciled line shows what it matched and can be undone or marked
 * reviewed. Every change is Odoo's own statement-line method; the page only reads again.
 * A statement file (CSV, Excel) comes in by Odoo's own import, into the chosen bank account.
 */
import {
  applyReconcileModel,
  loadStatementLine,
  loadStatementLines,
  manualReconcileModels,
  markReviewed,
  type MatchCandidate,
  matchCandidates,
  matchItems,
  partnerAccount,
  type Rpc,
  setStatementAccount,
  setStatementPartner,
  type StatementLine,
  undoReconciliation,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import type { PyValue } from "@novi/odoo-expr";
import {
  Badge,
  Button,
  cn,
  Combobox,
  type ComboboxOption,
  Input,
  Select,
  Skeleton,
  toast,
  useT,
} from "@novi/ui";
import { ImportDialog, type PageProps } from "@novi/views";
import { useEffect, useState } from "react";

type Journal = { id: number; name: string };

/** `web_name_search` as a Combobox source. */
function useRecordSearch(rpc: Rpc, model: string, domain: PyValue[]) {
  const [options, setOptions] = useState<ComboboxOption[]>([]);
  const search = (name: string) =>
    void rpc<{ id: number; display_name: string }[]>(model, "web_name_search", {
      kwargs: { name, domain, specification: { display_name: {} }, limit: 8 },
    }).then((rows) => setOptions(rows.map((r) => ({ id: r.id, label: r.display_name }))));
  return { options, search };
}

export function BankReconciliation({ onError }: PageProps) {
  const t = useT();
  const { rpc } = useFileTransport();
  const [journals, setJournals] = useState<Journal[]>();
  const [journal, setJournal] = useState<number>();
  const [openOnly, setOpenOnly] = useState(true);
  const [lines, setLines] = useState<StatementLine[]>();
  const [selected, setSelected] = useState<number>();
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    rpc<Journal[]>("account.journal", "search_read", {
      kwargs: { domain: [["type", "in", ["bank", "cash"]]], fields: ["name"] },
    })
      .then((js) => {
        setJournals(js);
        // a dashboard card opens its own bank account (`?journal=6`)
        const asked = Number(new URLSearchParams(window.location.search).get("journal"));
        setJournal(js.find((j) => j.id === asked)?.id ?? js[0]?.id);
      })
      .catch(onError);
  }, [rpc, onError]);

  const reload = () => {
    if (!journal) return;
    const domain: PyValue[] = [["journal_id", "=", journal]];
    if (openOnly) domain.push(["is_reconciled", "=", false]);
    loadStatementLines(rpc, domain)
      .then((r) => setLines(r.lines))
      .catch(onError);
  };
  useEffect(reload, [rpc, journal, openOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  /** One line changed in Odoo: read it again in place (it stays listed until the next reload). */
  const refresh = (id: number) =>
    loadStatementLine(rpc, id)
      .then((l) => setLines((ls) => ls?.map((x) => (x.id === id ? l : x))))
      .catch(onError);

  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          className="w-auto max-w-xs"
          aria-label={t("bank.journal")}
          value={journal ?? ""}
          onChange={(e) => {
            setJournal(Number(e.target.value));
            setSelected(undefined);
          }}
        >
          {journals?.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </Select>
        <div className="flex gap-1">
          <Button size="sm" variant={openOnly ? "primary" : "secondary"} onClick={() => setOpenOnly(true)}>
            {t("bank.toReconcile")}
          </Button>
          <Button size="sm" variant={openOnly ? "secondary" : "primary"} onClick={() => setOpenOnly(false)}>
            {t("bank.all")}
          </Button>
        </div>
        <Button size="sm" className="ml-auto" disabled={!journal} onClick={() => setImporting(true)}>
          {t("import.button")}
        </Button>
      </div>
      {importing && journal ? (
        <ImportDialog
          model="account.bank.statement.line"
          context={{ default_journal_id: journal }}
          onClose={() => setImporting(false)}
          onDone={(ids) => {
            setImporting(false);
            toast.success(t("import.done", { n: ids.length }));
            reload();
          }}
          onError={onError}
        />
      ) : null}
      {!lines ? (
        <Skeleton className="h-40" />
      ) : !lines.length ? (
        <p className="text-text-muted">{t("bank.empty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-surface">
          {lines.map((line) => (
            <li key={line.id}>
              <LineRow
                line={line}
                active={selected === line.id}
                onClick={() => setSelected(selected === line.id ? undefined : line.id)}
              />
              {selected === line.id && (
                <LinePanel line={line} rpc={rpc} onChanged={() => refresh(line.id)} onError={onError} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LineRow({ line, active, onClick }: { line: StatementLine; active: boolean; onClick(): void }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <button
      type="button"
      aria-expanded={active}
      onClick={onClick}
      className={cn(
        "grid w-full grid-cols-[6rem_1fr_auto_auto] items-center gap-4 px-4 py-3 text-left hover:bg-surface-sunken",
        active && "bg-surface-sunken",
      )}
    >
      <span className="text-sm text-text-muted">{fmt.date(line.date)}</span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{line.label}</span>
        <span className="block truncate text-sm text-text-muted">
          {line.partner?.name ?? line.partnerName ?? ""}
          {line.matched && ` · ${t("bank.matchedWith", { name: line.matched })}`}
        </span>
      </span>
      <Badge tone={line.reconciled ? "success" : "warning"}>
        {t(line.reconciled ? "bank.reconciled" : "bank.open")}
      </Badge>
      <span className={cn("text-right font-medium tabular-nums", line.amount < 0 && "text-danger")}>
        {fmt.monetary(line.amount, line.currencyId)}
      </span>
    </button>
  );
}

function LinePanel({
  line,
  rpc,
  onChanged,
  onError,
}: {
  line: StatementLine;
  rpc: Rpc;
  onChanged(): void;
  onError(e: unknown): void;
}) {
  const t = useT();
  const fmt = useFormat();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [allPartners, setAllPartners] = useState(false);
  const [candidates, setCandidates] = useState<MatchCandidate[]>();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [models, setModels] = useState<{ id: number; name: string }[]>([]);
  const partners = useRecordSearch(rpc, "res.partner", []);
  const accounts = useRecordSearch(rpc, "account.account", [["company_ids", "=", line.companyId]]);

  /** Runs one Odoo method, then the line is read again. */
  const run = (step: () => Promise<unknown>) => {
    setBusy(true);
    step()
      .then(() => {
        setPicked(new Set());
        onChanged();
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    if (line.reconciled) return;
    const timer = setTimeout(
      () =>
        matchCandidates(rpc, line, { search: search.trim() || undefined, allPartners })
          .then(setCandidates)
          .catch(onError),
      search ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [rpc, line, search, allPartners, onError]);

  useEffect(() => {
    manualReconcileModels(rpc, line.companyId).then(setModels).catch(onError);
  }, [rpc, line.companyId, onError]);

  if (line.reconciled)
    return (
      <div className="flex flex-wrap gap-2 border-t border-border bg-surface-sunken px-4 py-3">
        <Button size="sm" loading={busy} onClick={() => run(() => undoReconciliation(rpc, line))}>
          {t("bank.undo")}
        </Button>
        {line.reviewState !== "reviewed" && (
          <Button size="sm" loading={busy} onClick={() => run(() => markReviewed(rpc, line))}>
            {t("bank.review")}
          </Button>
        )}
      </div>
    );

  const toggle = (id: number) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const bookTo = (kind: "receivable" | "payable") =>
    run(async () => {
      const account = await partnerAccount(rpc, line, kind);
      if (account) await setStatementAccount(rpc, line, account);
    });

  return (
    <div className="flex flex-col gap-3 border-t border-border bg-surface-sunken px-4 py-3">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          {t("bank.partner")}
          <Combobox
            value={line.partner?.name ?? ""}
            options={partners.options}
            onSearch={partners.search}
            disabled={busy}
            onSelect={(o) => o && run(() => setStatementPartner(rpc, line, Number(o.id)))}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("bank.account")}
          <Combobox
            value=""
            options={accounts.options}
            onSearch={accounts.search}
            disabled={busy}
            onSelect={(o) => o && run(() => setStatementAccount(rpc, line, Number(o.id)))}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-xs"
          placeholder={t("bank.find")}
          aria-label={t("bank.find")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {line.partner && (
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={allPartners} onChange={(e) => setAllPartners(e.target.checked)} />
            {t("bank.allPartners")}
          </label>
        )}
        <Button
          size="sm"
          variant="primary"
          className="ml-auto"
          disabled={!picked.size}
          loading={busy}
          onClick={() => run(() => matchItems(rpc, line, [...picked]))}
        >
          {t("bank.match", { count: picked.size })}
        </Button>
      </div>
      {!candidates ? (
        <Skeleton className="h-16" />
      ) : !candidates.length ? (
        <p className="text-sm text-text-muted">{t("bank.noMatch")}</p>
      ) : (
        <ul className="max-h-72 overflow-auto rounded-md border border-border bg-surface">
          {candidates.map((c) => (
            <li key={c.id}>
              <label className="grid cursor-pointer grid-cols-[auto_6rem_1fr_auto] items-center gap-3 px-3 py-2 text-sm hover:bg-surface-sunken">
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                <span className="text-text-muted">{fmt.date(c.date)}</span>
                <span className="min-w-0 truncate">
                  {c.name}
                  <span className="text-text-muted">
                    {" "}
                    · {[c.partner, c.account].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="text-right tabular-nums">{fmt.monetary(c.residual, c.currencyId)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => bookTo("receivable")}>
          {t("bank.receivable")}
        </Button>
        <Button size="sm" disabled={busy} onClick={() => bookTo("payable")}>
          {t("bank.payable")}
        </Button>
        {models.map((m) => (
          <Button
            key={m.id}
            size="sm"
            variant="ghost"
            disabled={busy}
            title={t("bank.models")}
            onClick={() => run(() => applyReconcileModel(rpc, m.id, [line]))}
          >
            {m.name}
          </Button>
        ))}
      </div>
    </div>
  );
}
