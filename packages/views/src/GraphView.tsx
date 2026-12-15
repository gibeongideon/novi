/**
 * Generic graph view (L4, P3.3): the engine's GraphChart (Odoo's `formatted_read_group`) drawn by
 * the Chart pattern — bars, lines or a pie, the measure, stacking, running totals and sorting the
 * user picks, the figures as a table, and a bar or slice opening exactly its records. Figures are
 * formatted by the field registry (an amount in its currency, `float_time`…), as everywhere else.
 * Group-bys come from the search bar. NOVI's own layout (D-23).
 */
import {
  type GraphChart,
  type GraphKey,
  type GraphMode,
  type GraphPoint,
  useCompanyCurrency,
  useFormat,
  useModel,
} from "@novi/engine";
import { fieldRegistry } from "@novi/fields";
import type { PyValue } from "@novi/odoo-expr";
import type { FieldMeta } from "@novi/odoo-meta";
import {
  Button,
  Chart,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  useT,
} from "@novi/ui";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  BarChart3,
  Layers,
  LineChart,
  type LucideIcon,
  PieChart,
  Sigma,
  Table2,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";

export interface GraphViewProps {
  graph: GraphChart;
  /** The view's title (`<graph string>`): the chart's accessible name. */
  title?: string;
  /** How measures are shown (`widget="float_time"`), by field. */
  widgets?: Record<string, string>;
  /** Bars and slices don't open records (`disable_linking`). */
  disableLinking?: boolean;
  /** A bar or slice was chosen: its records' domain (within the search) and what it is, in words. */
  onOpen?(domain: PyValue[], label: string): void;
  /** Odoo refused the new measure (its error): the screen shows its error dialog. */
  onError?(error: unknown): void;
  /** The chart alone, without its measure/type/order controls (a dashboard's fixed chart). */
  bare?: boolean;
}

const COUNT_META = { type: "integer", string: "" } as FieldMeta;
const MODES: [GraphMode, LucideIcon][] = [
  ["bar", BarChart3],
  ["line", LineChart],
  ["pie", PieChart],
];

export function GraphView({ graph, title, widgets, disableLinking, onOpen, onError, bare }: GraphViewProps) {
  const t = useT();
  const fmt = useFormat();
  const companyCurrency = useCompanyCurrency();
  const [table, setTable] = useState(false);
  useModel(graph); // type, measure, stacking, order: redraw
  const fields = graph.config.fields;
  const m = graph.measure;
  const measureLabel = (name: string) =>
    name === "__count" ? t("analysis.count") : String(fields[name]?.string ?? name);
  const measures = [
    "__count",
    ...graph.measureOptions().map((o) => o.name),
    ...(m !== "__count" && !graph.measureOptions().some((o) => o.name === m) ? [m] : []),
  ];
  const named = (k: GraphKey) =>
    graph.groupBy.length ? k.parts.map((p) => p || t("noGroupValue")).join(" / ") : t("total");
  const categories = graph.categories.map(named);
  const series = graph.series.map((s) => ({
    key: s.key,
    label: s.parts.length ? s.parts.map((p) => p || t("noGroupValue")).join(" / ") : measureLabel(m),
    values: graph.values(s),
  }));

  const meta = m === "__count" ? COUNT_META : (fields[m] as FieldMeta);
  const Figure = fieldRegistry.resolve(meta.type, widgets?.[m]).component;
  const currencyField = (meta as { currency_field?: string }).currency_field;
  /** A figure as its field shows it; an amount in its point's currency (the company's when converted). */
  const formatValue = (value: number, s: number, c: number) => {
    const point: GraphPoint | undefined = s >= 0 && c >= 0 ? graph.series[s]?.points[c] : undefined;
    const currency = point?.currency === "company" || s < 0 || c < 0 ? companyCurrency : point?.currency;
    return (
      <Figure
        name={m}
        value={value}
        meta={meta}
        options={{}}
        mode="read"
        readonly
        required={false}
        context={(currencyField ? { [currencyField]: currency } : {}) as never}
        onChange={() => undefined}
      />
    );
  };
  // axis ticks: the user's number format, as many decimals as the step needs
  const formatTick = (v: number) => {
    const digits = Number.isInteger(v) ? 0 : Math.min(2, String(v).split(".")[1]?.length ?? 0);
    return fmt.float(v, { digits });
  };
  const pointLabel = (s: number, c: number) =>
    [categories[c], graph.series.length > 1 ? series[s]?.label : undefined].filter(Boolean).join(" · ");
  const linked = !disableLinking && onOpen && graph.mode !== "line";
  const run = (step: Promise<unknown>) => void step.catch((e: unknown) => onError?.(e));
  const toggle = (on: boolean) => (on ? "secondary" : "ghost");

  return (
    <div className="grid gap-3">
      <div className={cn("flex flex-wrap items-center gap-2", bare && "hidden")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm">
              <Sigma aria-hidden />
              {measureLabel(m)}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            <DropdownMenuRadioGroup value={m} onValueChange={(v) => run(graph.setMeasure(v))}>
              {measures.map((name) => (
                <DropdownMenuRadioItem key={name} value={name}>
                  {measureLabel(name)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <div role="group" aria-label={t("graph.type")} className="inline-flex gap-0.5">
          {MODES.map(([mode, Icon]) => (
            <Button
              key={mode}
              variant={toggle(graph.mode === mode)}
              size="sm"
              aria-pressed={graph.mode === mode}
              aria-label={t(`graph.${mode}`)}
              title={t(`graph.${mode}`)}
              onClick={() => graph.setMode(mode)}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
        {graph.mode === "bar" && graph.series.length > 1 ? (
          <Button
            variant={toggle(graph.stacked)}
            size="sm"
            aria-pressed={graph.stacked}
            onClick={() => graph.toggleStacked()}
          >
            <Layers aria-hidden />
            {t("graph.stacked")}
          </Button>
        ) : null}
        {graph.mode === "line" ? (
          <Button
            variant={toggle(graph.cumulated)}
            size="sm"
            aria-pressed={graph.cumulated}
            onClick={() => graph.toggleCumulated()}
          >
            <TrendingUp aria-hidden />
            {t("graph.cumulative")}
          </Button>
        ) : null}
        {graph.mode !== "pie" && graph.groupBy.length ? (
          <div className="inline-flex gap-0.5">
            {(
              [
                ["DESC", ArrowDownWideNarrow, "graph.descending"],
                ["ASC", ArrowUpNarrowWide, "graph.ascending"],
              ] as const
            ).map(([order, Icon, label]) => (
              <Button
                key={order}
                variant={toggle(graph.order === order)}
                size="sm"
                aria-pressed={graph.order === order}
                aria-label={t(label)}
                title={t(label)}
                onClick={() => graph.setOrder(graph.order === order ? null : order)}
              >
                <Icon aria-hidden />
              </Button>
            ))}
          </div>
        ) : null}
        <Button
          variant={toggle(table)}
          size="sm"
          className="ms-auto"
          aria-pressed={table}
          onClick={() => setTable((v) => !v)}
        >
          <Table2 aria-hidden />
          {t("graph.table")}
        </Button>
      </div>

      {!categories.length ? (
        <p className="py-12 text-center text-text-muted">{t("analysis.empty")}</p>
      ) : (
        <div className={cn(graph.loading && "opacity-60")} aria-busy={graph.loading}>
          <Chart
            type={graph.mode}
            title={title || measureLabel(m)}
            categories={categories}
            series={series}
            stacked={graph.stacked}
            asTable={table}
            formatValue={formatValue}
            formatTick={formatTick}
            onSelect={
              linked
                ? (s, c) => {
                    const point = graph.series[s]?.points[c];
                    if (point) onOpen(point.domain, pointLabel(s, c));
                  }
                : undefined
            }
            selectLabel={(s, c) => t("graph.open", { name: pointLabel(s, c) })}
          />
        </div>
      )}
    </div>
  );
}
