/**
 * Generic pivot table (L4, P3.2): the engine's PivotTable (Odoo's `formatted_read_grouping_sets`)
 * as a table — nested row and column headers that collapse, expand and break down by any field
 * the user can group by, one figure per measure, totals on both axes, rows and columns swapped,
 * and a cell opening exactly its records. Figures are formatted by the field registry, as
 * everywhere else. NOVI's own layout (D-23).
 */
import {
  downloadPivot,
  groupByOptions,
  type PivotHeader,
  type PivotTable,
  useCompanyCurrency,
  useFileTransport,
  useModel,
} from "@novi/engine";
import { fieldRegistry } from "@novi/fields";
import type { PyValue } from "@novi/odoo-expr";
import type { FieldMeta, SearchSchema } from "@novi/odoo-meta";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  saveFile,
  useT,
} from "@novi/ui";
import { ArrowLeftRight, ChevronDown, ChevronRight, Download, Sigma } from "lucide-react";
import { Fragment, useState } from "react";

export interface PivotViewProps {
  pivot: PivotTable;
  /** The view's title: the downloaded workbook's sheet and file name, as in Odoo. */
  title?: string;
  /** The search view: its group-bys come first when breaking a header down. */
  search?: SearchSchema;
  /** A cell was chosen: its records' domain (within the search) and what it is, in words. */
  onOpen?(domain: PyValue[], label: string): void;
  /** Odoo refused to regroup (its error): the screen shows its error dialog. */
  onError?(error: unknown): void;
}

type Axis = "row" | "col";

/** Row indentation per level (classes, never inline styles). */
const INDENT = ["ps-2", "ps-5", "ps-8", "ps-11", "ps-14"];

const COUNT_META = { type: "integer", string: "" } as FieldMeta;

export function PivotView({ pivot, title, search, onOpen, onError }: PivotViewProps) {
  const t = useT();
  const io = useFileTransport();
  const [downloading, setDownloading] = useState(false);
  const companyCurrency = useCompanyCurrency();
  useModel(pivot); // collapse, regroup, swap: redraw
  const fields = pivot.config.fields;
  const run = (step: Promise<unknown>) => void step.catch((e: unknown) => onError?.(e));
  const groupables = groupByOptions(search, fields);
  const measureLabel = (m: string) =>
    m === "__count" ? t("analysis.count") : String(fields[m]?.string ?? m);
  const measureChoices = [
    "__count",
    ...pivot.measureOptions().map((o) => o.name),
    ...pivot.measures.filter((m) => m !== "__count" && !pivot.measureOptions().some((o) => o.name === m)),
  ];

  const isLeaf = (axis: Axis, h: PivotHeader) => !h.children.length || pivot.collapsed[axis].has(h.key);
  const span = (axis: Axis, h: PivotHeader): number =>
    isLeaf(axis, h) ? 1 : h.children.reduce((n, c) => n + span(axis, c), 0);
  const headerName = (h: PivotHeader) => (h.depth === 0 ? t("total") : h.label || t("noGroupValue"));

  const rows = pivot.visible("row");
  const cols = pivot.visible("col");
  const colLeaves = pivot.leaves("col");
  const colDepth = Math.max(0, ...colLeaves.map((h) => h.depth));
  // columns broken down: each row's total comes last
  const figureCols = isLeaf("col", pivot.colRoot) ? colLeaves : [...colLeaves, pivot.colRoot];
  const measures = pivot.measures;

  /** A header: collapses / expands its groups, or offers a field to break it down by. */
  const headerCell = (axis: Axis, header: PivotHeader) => {
    const name = headerName(header);
    if (header.children.length) {
      const collapsed = pivot.collapsed[axis].has(header.key);
      return (
        <button
          type="button"
          className="inline-flex max-w-full items-center gap-1 rounded-sm text-start hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
          aria-expanded={!collapsed}
          aria-label={t(collapsed ? "pivot.expand" : "pivot.collapse", { name })}
          onClick={() => pivot.toggle(axis, header)}
        >
          {collapsed ? (
            <ChevronRight aria-hidden className="size-3.5 shrink-0" />
          ) : (
            <ChevronDown aria-hidden className="size-3.5 shrink-0" />
          )}
          <span className="truncate">{name}</span>
        </button>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex max-w-full items-center gap-1 rounded-sm text-start hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
            aria-label={t("pivot.expand", { name })}
          >
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-text-muted" />
            <span className="truncate">{name}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
          <DropdownMenuLabel>{t("pivot.breakDown")}</DropdownMenuLabel>
          {groupables.map((g, i) => (
            <Fragment key={g.fieldName}>
              {g.custom && i > 0 && !groupables[i - 1]!.custom ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem onSelect={() => run(pivot.expand(axis, header, g.fieldName))}>
                {g.string}
              </DropdownMenuItem>
            </Fragment>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  /** A figure, formatted as its field is everywhere (an amount in its currency). */
  const figure = (row: PivotHeader, col: PivotHeader, m: string) => {
    const value = pivot.value(row, col, m);
    if (value === undefined) return null;
    const meta = m === "__count" ? COUNT_META : (fields[m] as FieldMeta);
    const Cell = fieldRegistry.resolve(meta.type).component;
    const currencyField = (meta as { currency_field?: string }).currency_field;
    const context = currencyField ? { [currencyField]: pivot.currency(row, col, m, companyCurrency) } : {};
    return (
      <Cell
        name={m}
        value={value}
        meta={meta}
        options={{}}
        mode="read"
        readonly
        required={false}
        context={context as never}
        onChange={() => undefined}
      />
    );
  };

  /** The table as shown, in the shape Odoo's xlsx route writes (Odoo builds and names the file). */
  const download = () => {
    const bold = (r: PivotHeader, c: PivotHeader) => r.depth === 0 || c === pivot.colRoot;
    const sheet = {
      title: title || pivot.config.model,
      model: pivot.config.model,
      measure_count: measures.length,
      col_group_headers: Array.from({ length: colDepth + 1 }, (_, d) => [
        ...cols
          .filter((h) => h.depth === d)
          .map((h) => ({
            title: headerName(h),
            width: span("col", h) * measures.length,
            height: isLeaf("col", h) ? colDepth - d + 1 : 1,
          })),
        ...(d === 0 && figureCols.length > colLeaves.length
          ? [{ title: t("total"), width: measures.length, height: colDepth + 1 }]
          : []),
      ]),
      measure_headers: figureCols.flatMap((c) =>
        measures.map((m) => ({ title: measureLabel(m), is_bold: c === pivot.colRoot })),
      ),
      rows: rows.map((r) => ({
        title: headerName(r),
        indent: r.depth,
        values: figureCols.flatMap((c) =>
          measures.map((m) => ({ value: pivot.value(r, c, m) ?? "", is_bold: bold(r, c) })),
        ),
      })),
    };
    setDownloading(true);
    downloadPivot(io, sheet)
      .then(({ blob, filename }) => saveFile(blob, filename))
      .catch((e: unknown) => onError?.(e))
      .finally(() => setDownloading(false));
  };

  const empty = !pivot.value(pivot.rowRoot, pivot.colRoot, "__count");

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm">
              <Sigma aria-hidden />
              {t("pivot.measures")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
            {measureChoices.map((m) => (
              <DropdownMenuCheckboxItem
                key={m}
                checked={measures.includes(m)}
                onCheckedChange={() => run(pivot.toggleMeasure(m))}
                onSelect={(e) => e.preventDefault()}
              >
                {measureLabel(m)}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="sm" onClick={() => run(pivot.swap())}>
          <ArrowLeftRight aria-hidden />
          {t("pivot.swap")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={downloading || !pivot.value(pivot.rowRoot, pivot.colRoot, "__count")}
          onClick={download}
        >
          <Download aria-hidden />
          {t("pivot.download")}
        </Button>
      </div>

      {empty ? (
        <p className="py-12 text-center text-text-muted">{t("analysis.empty")}</p>
      ) : (
        <div
          className={cn("overflow-auto rounded-md border border-border", pivot.loading && "opacity-60")}
          aria-busy={pivot.loading}
        >
          <table className="w-full border-collapse text-sm">
            <thead className="bg-surface-sunken">
              {Array.from({ length: colDepth + 1 }, (_, d) => (
                <tr key={d}>
                  {d === 0 ? <td rowSpan={colDepth + 2} className="border-b border-border" /> : null}
                  {cols
                    .filter((h) => h.depth === d)
                    .map((h) => (
                      <th
                        key={h.key}
                        scope="colgroup"
                        colSpan={span("col", h) * measures.length}
                        rowSpan={isLeaf("col", h) ? colDepth - d + 1 : 1}
                        className={cn(
                          "border-b border-s border-border px-2 py-1.5 text-start align-top font-medium",
                          h.depth === 0 && "font-semibold",
                        )}
                      >
                        {headerCell("col", h)}
                      </th>
                    ))}
                  {d === 0 && figureCols.length > colLeaves.length ? (
                    <th
                      scope="colgroup"
                      colSpan={measures.length}
                      rowSpan={colDepth + 1}
                      className="border-b border-s border-border px-2 py-1.5 text-start align-top font-semibold"
                    >
                      {t("total")}
                    </th>
                  ) : null}
                </tr>
              ))}
              <tr>
                {figureCols.flatMap((h) =>
                  measures.map((m) => (
                    <th
                      key={`${h.key}/${m}`}
                      scope="col"
                      className="border-b border-s border-border px-2 py-1 text-end text-xs font-normal text-text-muted"
                    >
                      {measureLabel(m)}
                    </th>
                  )),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={cn("hover:bg-surface-sunken", r.depth === 0 && "font-semibold")}>
                  <th
                    scope="row"
                    className={cn(
                      "max-w-72 border-b border-border py-1.5 pe-3 text-start font-medium",
                      INDENT[Math.min(r.depth, INDENT.length - 1)],
                      r.depth === 0 && "font-semibold",
                    )}
                  >
                    {headerCell("row", r)}
                  </th>
                  {figureCols.flatMap((c) =>
                    measures.map((m) => {
                      const shown = figure(r, c, m);
                      return (
                        <td
                          key={`${c.key}/${m}`}
                          className="border-b border-s border-border px-2 py-1.5 text-end tabular-nums"
                        >
                          {shown && onOpen ? (
                            <button
                              type="button"
                              className="rounded-sm hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                              aria-label={t("pivot.open", {
                                name: pivot.cellLabel(r, c) || t("total"),
                                measure: measureLabel(m),
                              })}
                              onClick={() =>
                                onOpen(pivot.cellDomain(r, c), pivot.cellLabel(r, c) || t("total"))
                              }
                            >
                              {shown}
                            </button>
                          ) : (
                            shown
                          )}
                        </td>
                      );
                    }),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
