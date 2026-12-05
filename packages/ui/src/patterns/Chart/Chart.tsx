/**
 * Chart (L2, P3.3): bars (side by side or stacked), lines and a ring of slices, drawn in SVG from
 * categories and series, with nothing of Odoo in it. NOVI's own look (D-23), the dataviz method:
 * series colours from the `chart-N` tokens in fixed order (a 9th series folds into "Other"),
 * thin marks with a 2px surface gap, 4px rounded data ends, one y-axis, a recessive grid, a legend
 * for two series or more, a tooltip on every mark and the figures as a table on request.
 */
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "../../lib/cn";
import { useT } from "../../lib/i18n";
import { Tooltip } from "../../primitives/Tooltip/Tooltip";

export interface ChartSeries {
  key: string;
  label: string;
  /** One per category. */
  values: number[];
}

export interface ChartProps {
  type: "bar" | "line" | "pie";
  /** What the chart shows (its accessible name and the table's caption). */
  title: string;
  categories: string[];
  /** A pie draws the first series. */
  series: ChartSeries[];
  stacked?: boolean;
  /** A figure in a tooltip, the legend or the table (an amount in its currency…). */
  formatValue(value: number, series: number, category: number): ReactNode;
  /** An axis tick. */
  formatTick?(value: number): string;
  /** A bar or a slice was chosen (its series and category). */
  onSelect?(series: number, category: number): void;
  /** Accessible name of a bar or slice that can be chosen. */
  selectLabel?(series: number, category: number): string;
  /** The figures as a table instead of the drawing. */
  asTable?: boolean;
}

/** Series colours, in token order: classes spelled out so Tailwind keeps them. */
const SERIES = [
  { fill: "fill-chart-1", stroke: "stroke-chart-1", bg: "bg-chart-1" },
  { fill: "fill-chart-2", stroke: "stroke-chart-2", bg: "bg-chart-2" },
  { fill: "fill-chart-3", stroke: "stroke-chart-3", bg: "bg-chart-3" },
  { fill: "fill-chart-4", stroke: "stroke-chart-4", bg: "bg-chart-4" },
  { fill: "fill-chart-5", stroke: "stroke-chart-5", bg: "bg-chart-5" },
  { fill: "fill-chart-6", stroke: "stroke-chart-6", bg: "bg-chart-6" },
  { fill: "fill-chart-7", stroke: "stroke-chart-7", bg: "bg-chart-7" },
  { fill: "fill-chart-8", stroke: "stroke-chart-8", bg: "bg-chart-8" },
] as const;
/** "Other": a neutral, never a ninth hue. */
const OTHER = { fill: "fill-text-muted", stroke: "stroke-text-muted", bg: "bg-text-muted" };
const HEIGHT = 320;
const PAD = { top: 12, right: 12, bottom: 28 };
/** Approximate width of a character of the axis text (12px sans). */
const CH = 7;

/** One drawn series: its colour, and its index in the caller's data (-1 = "Other"). */
interface Drawn extends ChartSeries {
  tone: (typeof SERIES)[number] | typeof OTHER;
  index: number;
}

/** Up to eight series as given; past that, the seven largest and "Other" (their sum). */
function fold(series: ChartSeries[], other: string): Drawn[] {
  const all = series.map((s, index) => ({ ...s, index, tone: SERIES[index % SERIES.length]! }));
  if (series.length <= SERIES.length) return all;
  const total = (s: ChartSeries) => s.values.reduce((a, v) => a + Math.abs(v), 0);
  const keep = new Set([...all].sort((a, b) => total(b) - total(a)).slice(0, SERIES.length - 1));
  const kept = all.filter((s) => keep.has(s)).map((s, i) => ({ ...s, tone: SERIES[i]! }));
  const rest = all.filter((s) => !keep.has(s));
  const values = series[0]!.values.map((_, c) => rest.reduce((a, s) => a + (s.values[c] ?? 0), 0));
  return [...kept, { key: "__other", label: other, values, index: -1, tone: OTHER }];
}

/** A pie's slices: its categories, past eight the seven largest and "Other" (index -1). */
interface Slice {
  label: string;
  value: number;
  index: number;
  tone: Drawn["tone"];
}
function slices(categories: string[], values: number[], other: string): Slice[] {
  const all = categories.map((label, index) => ({ label, value: Math.max(0, values[index] ?? 0), index }));
  if (all.length <= SERIES.length) return all.map((x, i) => ({ ...x, tone: SERIES[i]! }));
  const keep = new Set([...all].sort((a, b) => b.value - a.value).slice(0, SERIES.length - 1));
  const kept = all.filter((x) => keep.has(x)).map((x, i) => ({ ...x, tone: SERIES[i]! }));
  const rest = all.filter((x) => !keep.has(x)).reduce((a, x) => a + x.value, 0);
  return [...kept, { label: other, value: rest, index: -1, tone: OTHER }];
}

/** Round axis steps (1, 2, 5 × 10ⁿ) covering [min, max], zero included. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step)
    ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** A bar from the baseline `y0` to `y1`, its data end (away from the baseline) rounded. */
function barPath(x: number, y0: number, y1: number, w: number, rounded: boolean): string {
  const h = Math.abs(y1 - y0);
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  const up = y1 <= y0; // data end on top
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  if (up)
    return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
  return `M${x},${top}V${bottom - r}Q${x},${bottom} ${x + r},${bottom}H${x + w - r}Q${x + w},${bottom} ${x + w},${bottom - r}V${top}Z`;
}

/** A ring slice from angle a0 to a1 (radians, clockwise from 12 o'clock). */
function slicePath(cx: number, cy: number, r: number, inner: number, a0: number, a1: number): string {
  if (a1 - a0 >= 2 * Math.PI - 1e-6) {
    // a whole ring: two halves (one arc can't close on itself)
    const mid = a0 + Math.PI;
    return `${slicePath(cx, cy, r, inner, a0, mid)}${slicePath(cx, cy, r, inner, mid, a0 + 2 * Math.PI)}`;
  }
  const pt = (a: number, rad: number) => `${cx + rad * Math.sin(a)},${cy - rad * Math.cos(a)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${pt(a0, r)}A${r},${r} 0 ${large} 1 ${pt(a1, r)}L${pt(a1, inner)}A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)}Z`;
}

/** The width the chart is given (redrawn on resize). */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const truncate = (s: string, chars: number) =>
  s.length <= chars ? s : `${s.slice(0, Math.max(1, chars - 1))}…`;

function Swatch({ tone }: { tone: Drawn["tone"] }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-sm", tone.bg)} />;
}

export function Chart(props: ChartProps) {
  const t = useT();
  const [ref, width] = useWidth();
  const { type, title, categories, asTable, formatValue } = props;
  const drawn = fold(type === "pie" ? props.series.slice(0, 1) : props.series, t("chart.other"));

  if (asTable) {
    const cols = type === "pie" ? drawn.slice(0, 1) : drawn;
    return (
      <div className="overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{title}</caption>
          <thead className="bg-surface-sunken">
            <tr>
              <td className="border-b border-border" />
              {cols.map((s) => (
                <th
                  key={s.key}
                  scope="col"
                  className="border-b border-s border-border px-2 py-1.5 text-end font-medium"
                >
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {categories.map((c, ci) => (
              <tr key={`${ci}/${c}`} className="hover:bg-surface-sunken">
                <th scope="row" className="border-b border-border px-2 py-1.5 text-start font-medium">
                  {c}
                </th>
                {cols.map((s) => (
                  <td
                    key={s.key}
                    className="border-b border-s border-border px-2 py-1.5 text-end tabular-nums"
                  >
                    {formatValue(s.values[ci] ?? 0, s.index, ci)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div ref={ref} className="grid gap-3">
      {type === "pie" ? (
        <Pie {...props} series={drawn} width={width} />
      ) : (
        <Axes {...props} series={drawn} width={width} />
      )}
      {type === "pie" || drawn.length > 1 ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted" aria-label={title}>
          {type === "pie"
            ? slices(categories, drawn[0]?.values ?? [], t("chart.other")).map((x) => (
                <li key={`${x.index}/${x.label}`} className="inline-flex items-center gap-1.5">
                  <Swatch tone={x.tone} />
                  {x.label}
                </li>
              ))
            : drawn.map((s) => (
                <li key={s.key} className="inline-flex items-center gap-1.5">
                  <Swatch tone={s.tone} />
                  {s.label}
                </li>
              ))}
        </ul>
      ) : null}
    </div>
  );
}

type DrawProps = Omit<ChartProps, "series"> & { series: Drawn[]; width: number };

/** Enter or Space chooses a mark, as a button. */
const onKey = (choose: () => void) => (e: KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    choose();
  }
};

/** Bars and lines on one y-axis. */
function Axes({
  type,
  title,
  categories,
  series,
  stacked,
  width,
  formatValue,
  formatTick,
  onSelect,
  selectLabel,
}: DrawProps) {
  const [hover, setHover] = useState<number>();
  const tick = formatTick ?? ((v: number) => String(v));
  const stack = type === "bar" && stacked && series.length > 1;
  // the y range: each figure, or each stack's positive and negative sums
  const extent = categories.flatMap((_, c) => {
    if (!stack) return series.map((s) => s.values[c] ?? 0);
    const vs = series.map((s) => s.values[c] ?? 0);
    return [
      vs.filter((v) => v > 0).reduce((a, v) => a + v, 0),
      vs.filter((v) => v < 0).reduce((a, v) => a + v, 0),
    ];
  });
  const ticks = niceTicks(Math.min(0, ...extent), Math.max(0, ...extent));
  const left = Math.max(...ticks.map((v) => tick(v).length)) * CH + 12;
  const plotW = Math.max(1, width - left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const lo = ticks[0]!;
  const hi = ticks.at(-1)!;
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const band = plotW / Math.max(1, categories.length);
  const cx = (c: number) => left + band * (c + 0.5);
  // labels that fit: every k-th category, cut to its room
  const longest = Math.max(1, ...categories.map((c) => c.length));
  const every = Math.max(1, Math.ceil((Math.min(longest, 16) * CH + 8) / band));
  const room = Math.max(3, Math.floor((band * every - 8) / CH));

  const tooltip = (c: number, only?: number) => (
    <div className="grid gap-0.5">
      <div className="font-medium">{categories[c]}</div>
      {series
        .filter((s) => only === undefined || s.index === only)
        .map((s) => (
          <div key={s.key} className="flex items-center gap-1.5">
            {series.length > 1 ? <Swatch tone={s.tone} /> : null}
            {series.length > 1 ? <span>{s.label}</span> : null}
            <span className="ms-auto ps-3 tabular-nums">{formatValue(s.values[c] ?? 0, s.index, c)}</span>
          </div>
        ))}
    </div>
  );

  const bars = () => {
    const group = Math.min(band * 0.72, stack ? 56 : 40 * series.length);
    const barW = stack ? group : Math.max(1, (group - 2 * (series.length - 1)) / series.length);
    return categories.flatMap((_, c) => {
      let up = 0;
      let down = 0;
      // the outermost segment of each stack gets the rounded end
      const last = (keep: (v: number) => boolean) =>
        series.reduce((at, s, i) => (keep(s.values[c] ?? 0) ? i : at), -1);
      const outer = stack ? [last((v) => v > 0), last((v) => v < 0)] : [];
      return series.map((s, si) => {
        const v = s.values[c] ?? 0;
        if (!v) return null;
        let y0 = 0;
        if (stack) {
          y0 = v > 0 ? up : down;
          if (v > 0) up += v;
          else down += v;
        }
        const x = stack ? cx(c) - group / 2 : cx(c) - group / 2 + si * (barW + 2);
        const d = barPath(x, y(y0), y(y0 + v), barW, !stack || outer.includes(si));
        const choose = onSelect && s.index >= 0 ? () => onSelect(s.index, c) : undefined;
        return (
          <Tooltip key={`${c}/${s.key}`} content={tooltip(c, s.index)} delay={0}>
            <path
              d={d}
              className={cn(
                s.tone.fill,
                "stroke-surface",
                choose &&
                  "cursor-pointer hover:opacity-80 focus-visible:opacity-80 focus-visible:outline-none",
              )}
              strokeWidth={stack ? 2 : 0}
              role={choose ? "button" : "img"}
              tabIndex={choose ? 0 : undefined}
              aria-label={choose && selectLabel ? selectLabel(s.index, c) : `${categories[c]}, ${s.label}`}
              onClick={choose}
              onKeyDown={choose ? onKey(choose) : undefined}
            />
          </Tooltip>
        );
      });
    });
  };

  const lines = () => (
    <>
      {hover !== undefined ? (
        <line
          x1={cx(hover)}
          x2={cx(hover)}
          y1={PAD.top}
          y2={PAD.top + plotH}
          className="stroke-border"
          strokeWidth={1}
        />
      ) : null}
      {series.map((s) => (
        <g key={s.key}>
          <path
            d={s.values.map((v, c) => `${c ? "L" : "M"}${cx(c)},${y(v)}`).join("")}
            className={cn(s.tone.stroke, "fill-none")}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {s.values.map((v, c) =>
            categories.length <= 40 || hover === c ? (
              <circle
                key={c}
                cx={cx(c)}
                cy={y(v)}
                r={hover === c ? 5 : 4}
                className={cn(s.tone.fill, "stroke-surface")}
                strokeWidth={2}
              />
            ) : null,
          )}
        </g>
      ))}
      {/* one hit area per category, the full height: crosshair and every series' figure */}
      {categories.map((_, c) => (
        <Tooltip key={c} content={tooltip(c)} delay={0}>
          <rect
            x={left + band * c}
            y={PAD.top}
            width={band}
            height={plotH}
            className="fill-transparent"
            onPointerEnter={() => setHover(c)}
            onPointerLeave={() => setHover((h) => (h === c ? undefined : h))}
          />
        </Tooltip>
      ))}
    </>
  );

  return (
    <svg
      width={width}
      height={HEIGHT}
      role="group"
      aria-label={title}
      className="block overflow-visible text-xs"
    >
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={left}
            x2={left + plotW}
            y1={y(v)}
            y2={y(v)}
            className={v === 0 ? "stroke-text-muted" : "stroke-border"}
            strokeWidth={1}
          />
          <text x={left - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-text-muted tabular-nums">
            {tick(v)}
          </text>
        </g>
      ))}
      {categories.map((c, i) =>
        i % every === 0 ? (
          <text key={`${i}/${c}`} x={cx(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-text-muted">
            <title>{c}</title>
            {truncate(c, room)}
          </text>
        ) : null,
      )}
      {type === "bar" ? bars() : lines()}
    </svg>
  );
}

/** A ring of slices, one per category, of the first series. */
function Pie({ title, categories, series, width, formatValue, onSelect, selectLabel }: DrawProps) {
  const t = useT();
  const s = series[0];
  if (!s) return null;
  const parts = slices(categories, s.values, t("chart.other"));
  const total = parts.reduce((a, x) => a + x.value, 0) || 1;
  const r = Math.min(width, HEIGHT) / 2 - 4;
  const cx = width / 2;
  const cy = HEIGHT / 2;
  let a = 0;
  return (
    <svg width={width} height={HEIGHT} role="group" aria-label={title} className="block text-xs">
      {parts.map((x) => {
        const a0 = a;
        a += (x.value / total) * 2 * Math.PI;
        if (!x.value) return null;
        const c = x.index;
        const choose = onSelect && s.index >= 0 && c >= 0 ? () => onSelect(s.index, c) : undefined;
        const share = `${Math.round((x.value / total) * 1000) / 10}%`;
        return (
          <Tooltip
            key={`${c}/${x.label}`}
            delay={0}
            content={
              <div className="grid gap-0.5">
                <div className="font-medium">{x.label}</div>
                <div className="tabular-nums">
                  {formatValue(x.value, c < 0 ? -1 : s.index, c)} · {share}
                </div>
              </div>
            }
          >
            <path
              d={slicePath(cx, cy, r, r * 0.6, a0, a)}
              className={cn(
                x.tone.fill,
                "stroke-surface",
                choose &&
                  "cursor-pointer hover:opacity-80 focus-visible:opacity-80 focus-visible:outline-none",
              )}
              strokeWidth={2}
              role={choose ? "button" : "img"}
              tabIndex={choose ? 0 : undefined}
              aria-label={choose && selectLabel ? selectLabel(s.index, c) : `${x.label}, ${share}`}
              onClick={choose}
              onKeyDown={choose ? onKey(choose) : undefined}
            />
          </Tooltip>
        );
      })}
    </svg>
  );
}
