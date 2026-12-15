/**
 * The Sales & CRM dashboard (P4.6, D-66): Odoo's figures for a period as tiles, and Odoo's sales
 * analysis as charts (the generic graph view, bare). Every tile and bar opens exactly its records
 * in Odoo's own action. The user picks which tiles and charts show, kept in this browser like the
 * list's optional columns. NOVI's own layout (D-23).
 */
import {
  CHART_ACTION,
  CHART_KEYS,
  type ChartKey,
  type DashboardPeriod,
  type GraphChart,
  type Kpi,
  KPI_KEYS,
  type KpiKey,
  loadChart,
  loadKpis,
  useCompanyCurrency,
  useFileTransport,
  useFormat,
} from "@novi/engine";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  useT,
} from "@novi/ui";
import { GraphView, type PageProps } from "@novi/views";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";

const PERIODS: DashboardPeriod[] = ["month", "quarter", "year"];
const STORAGE = "novi.dashboard.sales.hidden";

/** The tiles and charts the user hid (none by default), kept in this browser. */
function useHidden() {
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORAGE) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (key: string) =>
    setHidden((h) => {
      const next = new Set(h);
      if (!next.delete(key)) next.add(key);
      localStorage.setItem(STORAGE, JSON.stringify([...next]));
      return next;
    });
  return [hidden, toggle] as const;
}

export function SalesDashboard({ openRecords, onError }: PageProps) {
  const t = useT();
  const fmt = useFormat();
  const companyCurrency = useCompanyCurrency();
  const { rpc } = useFileTransport();
  const [period, setPeriod] = useState<DashboardPeriod>("month");
  const [hidden, toggle] = useHidden();
  const [kpis, setKpis] = useState<Kpi[]>();
  const [charts, setCharts] = useState<Partial<Record<ChartKey, GraphChart>>>({});

  useEffect(() => {
    let live = true;
    setKpis(undefined);
    loadKpis(rpc, period).then((k) => live && setKpis(k), onError);
    for (const key of CHART_KEYS)
      loadChart(rpc, key, period).then((c) => live && setCharts((cs) => ({ ...cs, [key]: c })), onError);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloads on a new period only
  }, [rpc, period]);

  const shown = (k: Kpi) => {
    if (k.kind === "count") return fmt.integer(k.value);
    if (k.kind === "percent") return fmt.percentage(k.value);
    return fmt.monetary(k.value, (k.currency === "company" ? companyCurrency : k.currency) ?? "");
  };
  const label = (key: KpiKey | ChartKey) => t(`dashboard.${key}`);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("dashboard.period")} className="inline-flex gap-0.5">
          {PERIODS.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? "secondary" : "ghost"}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {t(`dashboard.${p}`)}
            </Button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="ms-auto">
              <SlidersHorizontal aria-hidden />
              {t("dashboard.customise")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t("dashboard.figures")}</DropdownMenuLabel>
            {[...KPI_KEYS, ...CHART_KEYS].map((key, i) => (
              <div key={key}>
                {i === KPI_KEYS.length ? <DropdownMenuSeparator /> : null}
                <DropdownMenuCheckboxItem
                  checked={!hidden.has(key)}
                  onCheckedChange={() => toggle(key)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {label(key)}
                </DropdownMenuCheckboxItem>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {(kpis ?? KPI_KEYS.map((key) => ({ key }) as Kpi))
          .filter((k) => !hidden.has(k.key))
          .map((k) =>
            kpis ? (
              <button
                key={k.key}
                type="button"
                className="grid gap-1 rounded-md border border-border bg-surface p-4 text-start hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                onClick={() => openRecords(k.open.action, k.open.domain, label(k.key))}
              >
                <span className="text-sm text-text-muted">{label(k.key)}</span>
                <span className="text-2xl font-semibold tabular-nums">{shown(k)}</span>
              </button>
            ) : (
              <Skeleton key={k.key} className="h-20" />
            ),
          )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {CHART_KEYS.filter((key) => !hidden.has(key)).map((key) => {
          const chart = charts[key];
          return (
            <section
              key={key}
              aria-label={label(key)}
              className={cn(
                "grid min-w-0 gap-2 rounded-md border border-border bg-surface p-4",
                key === "revenueByMonth" && "lg:col-span-2",
              )}
            >
              <h2 className="text-sm font-medium">{label(key)}</h2>
              {chart ? (
                <GraphView
                  bare
                  graph={chart}
                  title={label(key)}
                  onOpen={(domain, what) =>
                    openRecords(CHART_ACTION, [...chart.config.domain, ...domain], `${label(key)}: ${what}`)
                  }
                  onError={onError}
                />
              ) : (
                <Skeleton className="h-48" />
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
