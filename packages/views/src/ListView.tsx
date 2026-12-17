/**
 * Generic list renderer (L4, P2.9). Everything comes from the view schema, Odoo's field metadata
 * and the engine's live list model (RecordList / GroupedList): columns, labels, alignment, sorting,
 * selection, optional columns (remembered per view in the browser, as Odoo does), group rows with
 * counts and totals, page totals, drag-to-reorder by the handle, row buttons, Odoo's decorations
 * and show/hide rules. Every cell renders through the field registry.
 * Not here: inline editing (needs the edit widgets, P2.13), the pager and bulk actions (the
 * screen's control bar).
 */
import { type Group, GroupedList, type OdooRecord, RecordList, useModel, type Values } from "@novi/engine";
import { fieldRegistry } from "@novi/fields";
import type { EvalContext } from "@novi/odoo-expr";
import type { ButtonNode, ColumnNode, FieldNode, ListSchema, WidgetNode } from "@novi/odoo-meta";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  useT,
} from "@novi/ui";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Columns3,
  GripVertical,
  X,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { buttonIcon, isWarningIcon } from "./buttonIcons.js";
import { columnTotals, TotalCell } from "./columnTotals.js";
import { decorationClasses, decorationTone, holds } from "./decorations.js";
import { fieldValue, RecordField } from "./RecordField.js";

const NUMERIC = new Set(["integer", "float", "monetary"]);
export interface ListViewProps {
  schema: ListSchema;
  list: RecordList | GroupedList;
  /** Base evaluation context (user context, uid, companies…). */
  evalContext?: EvalContext;
  /** Remembers the optional columns the user picked (per view). */
  storageKey?: string;
  onOpen?(record: OdooRecord): void;
  onButton?(record: OdooRecord, button: ButtonNode): void;
  /** Saving an edited row failed (Odoo's error): the screen shows its error dialog. */
  onError?(error: unknown): void;
  /** The user may edit these records (P2.15); without it an `editable` list stays read-only. */
  canEdit?: boolean;
}

/** A list column: a field, a button, or Odoo's `<column>` (several fields shown together). */
export type Column = FieldNode | ButtonNode | ColumnNode;

/** The field a column is named, sorted and totalled by (a `<column>`'s first field). */
export const leadField = (c: Column): FieldNode | undefined =>
  c.type === "field"
    ? c
    : c.type === "column"
      ? c.children.find((x): x is FieldNode => x.type === "field")
      : undefined;

/**
 * The columns shown: column_invisible is evaluated once for the whole list (context, parent),
 * not per row; optional columns as the user chose; no handle; images wait for their widget.
 */
export function visibleColumns(
  schema: ListSchema,
  evalContext: Record<string, unknown>,
  shown: Set<string>,
): Column[] {
  const type = (name: string) => schema.fields[name]?.type ?? "char";
  // a `<column>` keeps only the fields shown: not hidden for the column, optional ones as chosen
  const inColumn = (child: ColumnNode["children"][number]) =>
    child.type !== "widget" &&
    !holds(child.columnInvisible, evalContext) &&
    !(child.type === "field" && child.optional && !shown.has(child.name));
  const columns = schema.columns.map((c) =>
    c.type === "column" ? { ...c, children: c.children.filter(inColumn) } : c,
  );
  return columns.filter((c): c is Column => {
    if (c.type === "widget" || holds(c.columnInvisible, evalContext)) return false;
    if (c.type === "button") return true;
    const f = leadField(c);
    if (!f || !schema.fields[f.name]) return false;
    if (c.type === "column") return true;
    return (
      c.invisible !== true &&
      (!c.optional || shown.has(c.name)) &&
      c.widget !== "handle" &&
      !["binary", "image"].includes(type(c.name))
    );
  });
}

/** One cell's content, read-only, through the field registry (lists and form lines alike). */
export function ReadCell({
  record,
  node,
  fields,
  context,
  onButton,
}: {
  record: OdooRecord;
  node: Column | ButtonNode;
  fields: ListSchema["fields"];
  context: Record<string, unknown>;
  onButton?(record: OdooRecord, button: ButtonNode): void;
}): ReactNode {
  if (holds(node.invisible, context)) return null;
  if (node.type === "button") {
    const Icon = node.iconOnly ? buttonIcon(node.icon) : undefined;
    if (Icon)
      return (
        <Button
          variant="ghost"
          size="icon"
          aria-label={node.string ?? node.name}
          title={node.help ?? node.string}
          className={cn("size-8", isWarningIcon(node.icon, node.iconClass) && "text-warning")}
          onClick={(e) => {
            e.stopPropagation();
            onButton?.(record, node);
          }}
        >
          <Icon aria-hidden />
        </Button>
      );
    return (
      <Button
        variant={node.primary ? "primary" : node.link ? "ghost" : "secondary"}
        size="sm"
        className={cn(node.link && "px-1 text-primary underline-offset-2 hover:underline")}
        title={node.help ?? node.string}
        onClick={(e) => {
          e.stopPropagation();
          onButton?.(record, node);
        }}
      >
        {node.string ?? node.name}
      </Button>
    );
  }
  if (node.type === "column") {
    const kids = node.children.filter((child) => child.type !== "widget"); // chosen by visibleColumns
    return (
      <div className="grid gap-0.5">
        {kids.map((child, i) => (
          <div key={i}>
            <ReadCell
              record={record}
              node={child as Column}
              fields={fields}
              context={context}
              onButton={onButton}
            />
          </div>
        ))}
      </div>
    );
  }
  const fm = fields[node.name];
  if (!fm || ["binary", "image"].includes(fm.type)) return null;
  const m = node.digits ? { ...fm, digits: node.digits } : fm;
  const Cell = fieldRegistry.resolve(m.type, node.widget).component;
  return (
    <Cell
      name={node.name}
      value={fieldValue(record, node.name)}
      meta={m}
      options={node.options ?? {}}
      mode="read"
      readonly
      required={false}
      context={context}
      decoration={decorationTone(node.decorations, context)}
      values={record.values}
      fieldContext={node.context ? record.fieldContext(node) : undefined}
      owner={{ model: record.config.model, id: record.id }}
      onChange={() => undefined}
    />
  );
}

/** Optional fields of a list: its columns' and those inside `<column>`s (Odoo's column chooser). */
function optionalFields(schema: ListSchema): FieldNode[] {
  const all = schema.columns.flatMap((c) =>
    c.type === "column" ? c.children : c.type === "field" ? [c] : [],
  );
  const seen = new Set<string>();
  return all.filter(
    (c): c is FieldNode => c.type === "field" && !!c.optional && !seen.has(c.name) && !!seen.add(c.name),
  );
}

/**
 * The optional columns the user chose (P2.9; lines P2.13.8): Odoo's `optional="show|hide"`
 * defaults, remembered per view in this browser as Odoo does.
 */
export function useOptionalColumns(schema: ListSchema | undefined, storageKey?: string) {
  const optional = schema ? optionalFields(schema) : [];
  const [shown, setShown] = useState<Set<string>>(() => {
    const defaults = optional.filter((c) => c.optional === "show").map((c) => c.name);
    if (!storageKey) return new Set(defaults);
    try {
      const saved = localStorage.getItem(`novi.list.optional.${storageKey}`);
      return new Set(saved ? (JSON.parse(saved) as string[]) : defaults);
    } catch {
      return new Set(defaults);
    }
  });
  const toggle = (name: string, on: boolean) => {
    const next = new Set(shown);
    if (on) next.add(name);
    else next.delete(name);
    setShown(next);
    try {
      if (storageKey) localStorage.setItem(`novi.list.optional.${storageKey}`, JSON.stringify([...next]));
    } catch {
      // per-browser convenience only
    }
  };
  return { optional, shown, toggle };
}

/** The column chooser: one checkbox per optional field. */
export function OptionalColumnsMenu({
  fields,
  columns,
}: {
  fields: ListSchema["fields"];
  columns: ReturnType<typeof useOptionalColumns>;
}) {
  const t = useT();
  if (!columns.optional.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={t("optionalColumns")}>
          <Columns3 aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {columns.optional.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.name}
            checked={columns.shown.has(c.name)}
            onCheckedChange={(on) => columns.toggle(c.name, on === true)}
            onSelect={(e) => e.preventDefault()}
          >
            {c.string ?? fields[c.name]?.string ?? c.name}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ListView({
  schema,
  list,
  evalContext = {},
  storageKey,
  onOpen,
  onButton,
  onError,
  canEdit = true,
}: ListViewProps) {
  const t = useT();
  useModel(list);
  // editable lists (P2.13.17): a row is edited in place; another row, Enter or the ✓ saves it
  const editable = !!schema.editable && canEdit;
  const [showErrors, setShowErrors] = useState(false);
  const [multi, setMulti] = useState<{ list: RecordList; values: Values; count: number } | null>(null);
  const guard = (step: () => Promise<unknown>) => void step().catch((e: unknown) => onError?.(e));
  const startEdit = (records: RecordList, rec: OdooRecord) =>
    guard(async () => setShowErrors(!(await records.edit(rec))));
  const save = (records: RecordList) =>
    guard(async () => {
      const rec = records.editing;
      if (!rec) return;
      // multi-edit: the change goes to every selected row, once confirmed (as Odoo)
      if (
        schema.multiEdit &&
        rec.id &&
        rec.dirty &&
        records.selection.has(rec.id) &&
        records.selection.size > 1
      ) {
        setMulti({
          list: records,
          values: Object.fromEntries(rec.dirtyFields().map((f) => [f, rec.values[f]])),
          count: records.selection.size,
        });
        return;
      }
      setShowErrors(!(await records.saveEditing()));
    });
  const chooser = useOptionalColumns(schema, storageKey);
  const { shown, optional } = chooser;
  const [dragged, setDragged] = useState<number | null>(null);

  const meta = (name: string) => schema.fields[name] ?? { type: "char" };
  const columns = visibleColumns(schema, evalContext, shown);
  const handle = schema.columns.find((c): c is FieldNode => c.type === "field" && c.widget === "handle");
  const flat = list instanceof RecordList ? list : undefined;
  const canDrag = !!handle && !!flat;
  const [sortField, sortDir] = (flat?.order ?? "").split(",")[0]!.trim().split(/\s+/);

  /** A total formatted like the column's values (through the same field widget). */
  const total = (c: FieldNode, value: number | undefined) => (
    <TotalCell node={c} meta={meta(c.name)} value={value} />
  );

  const row = (rec: OdooRecord, records: RecordList, index: number, depth: number) => {
    if (records.editing === rec)
      return (
        <EditingRow
          key={rec.id ?? rec.virtualId}
          record={rec}
          columns={columns}
          fields={schema.fields}
          leading={1 + (canDrag ? 1 : 0)}
          showErrors={showErrors}
          onSave={() => save(records)}
          onDiscard={() => {
            records.discardEditing();
            setShowErrors(false);
          }}
        />
      );
    const ctx = { ...evalContext, ...rec.evalValues() };
    const id = rec.id!;
    const selected = records.selection.has(id);
    const open = editable ? () => startEdit(records, rec) : onOpen ? () => onOpen(rec) : undefined;
    return (
      <tr
        key={rec.id ?? rec.virtualId}
        tabIndex={open ? 0 : undefined}
        onClick={open}
        onKeyDown={open ? (e) => e.key === "Enter" && open() : undefined}
        onDragOver={canDrag ? (e) => e.preventDefault() : undefined}
        onDrop={
          canDrag && dragged !== null
            ? () => {
                void flat!.resequence(dragged, index, handle!.name);
                setDragged(null);
              }
            : undefined
        }
        className={cn(
          "border-t border-border",
          open && "cursor-pointer hover:bg-surface-sunken focus-visible:bg-surface-sunken",
          selected && "bg-surface-sunken",
          decorationClasses(schema.decorations, ctx),
        )}
      >
        <td className="w-8 px-3 py-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            className="size-4 accent-primary"
            aria-label={t("selectRecord")}
            checked={selected}
            onChange={(e) => records.select(id, e.target.checked)}
          />
        </td>
        {canDrag ? (
          <td
            className="w-6 cursor-grab text-text-muted"
            draggable
            onDragStart={() => setDragged(id)}
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="size-4" aria-hidden />
          </td>
        ) : null}
        {columns.map((c, i) => {
          const lead = leadField(c);
          const numeric = !!lead && NUMERIC.has(meta(lead.name).type);
          return (
            <td
              key={`${c.type}-${lead?.name ?? i}`}
              className={cn(
                "max-w-xs truncate px-3 py-2",
                numeric && "text-right tabular-nums",
                i === 0 && depth > 0 && "ps-6",
                lead && decorationClasses(lead.decorations, ctx),
              )}
            >
              <ReadCell record={rec} node={c} fields={schema.fields} context={ctx} onButton={onButton} />
            </td>
          );
        })}
        {optional.length || editable ? <td /> : null}
      </tr>
    );
  };

  // a group's label spans the columns up to its first total, as in Odoo, so it doesn't wrap
  const labelSpan = (group: Group) => {
    const i = columns.findIndex((c, k) => k > 0 && group.aggregates[leadField(c)?.name ?? ""] != null);
    return i < 0 ? columns.length : i;
  };

  const groupRows = (g: GroupedList, depth: number): ReactNode[] =>
    g.groups.flatMap((group: Group, gi: number) => {
      const out: ReactNode[] = [
        <tr
          key={`g-${depth}-${gi}`}
          className="cursor-pointer border-t border-border bg-surface-sunken/60 font-medium hover:bg-surface-sunken"
          onClick={() => void g.toggle(group)}
        >
          <td className="px-3 py-2">
            {group.folded ? (
              <ChevronRight className="size-4" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </td>
          {canDrag ? <td /> : null}
          <td colSpan={labelSpan(group)} className={cn("whitespace-nowrap px-3 py-2", depth > 0 && "ps-6")}>
            {group.label === false ? t("noGroupValue") : group.label}{" "}
            <span className="font-normal text-text-muted">({group.count})</span>
          </td>
          {columns.slice(labelSpan(group)).map((c, i) => (
            <td key={`a-${i}`} className="px-3 py-2 text-right tabular-nums">
              {leadField(c) ? total(leadField(c)!, group.aggregates[leadField(c)!.name]) : null}
            </td>
          ))}
          {optional.length || editable ? <td /> : null}
        </tr>,
      ];
      if (!group.folded && group.list) {
        if (group.list instanceof GroupedList) out.push(...groupRows(group.list, depth + 1));
        else out.push(...group.list.records.map((r, i) => row(r, group.list as RecordList, i, depth + 1)));
      }
      return out;
    });

  const pageTotals = flat ? columnTotals(columns, flat.records) : undefined;
  const allSelected =
    !!flat && flat.records.length > 0 && flat.records.every((r) => flat.selection.has(r.id!));

  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-surface-sunken text-left text-text-muted">
          <tr>
            <th scope="col" className="w-8 px-3 py-2">
              {flat ? (
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  aria-label={t("selectAll")}
                  checked={allSelected}
                  onChange={(e) => flat.selectAll(e.target.checked)}
                />
              ) : null}
            </th>
            {canDrag ? <th scope="col" className="w-6" /> : null}
            {columns.map((c, i) => {
              const f = leadField(c);
              if (!f) return <th key={`b-${i}`} scope="col" />;
              const m = meta(f.name);
              const label = (c.type === "column" ? c.string : undefined) ?? f.string ?? m.string ?? f.name;
              // Odoo leaves a column untitled for `nolabel` and icon-only widgets
              if (c.type === "field" && (f.nolabel || fieldRegistry.resolve(m.type, f.widget).noLabel))
                return (
                  <th key={f.name} scope="col" className="px-3 py-2">
                    <span className="sr-only">{label}</span>
                  </th>
                );
              const sortable = !!flat && m.sortable !== false;
              const active = sortField === f.name;
              return (
                <th
                  key={f.name}
                  scope="col"
                  aria-sort={active ? (sortDir === "DESC" ? "descending" : "ascending") : undefined}
                  className={cn(
                    "whitespace-nowrap px-3 py-2 font-medium",
                    NUMERIC.has(m.type) && "text-right",
                  )}
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-text"
                      title={t("sortBy", { name: String(label) })}
                      onClick={() => void flat!.sortBy(f.name)}
                    >
                      {label}
                      {active ? (
                        sortDir === "DESC" ? (
                          <ArrowDown className="size-3.5" aria-hidden />
                        ) : (
                          <ArrowUp className="size-3.5" aria-hidden />
                        )
                      ) : null}
                    </button>
                  ) : (
                    label
                  )}
                </th>
              );
            })}
            {optional.length || editable ? (
              <th scope="col" className="w-8 px-2">
                <OptionalColumnsMenu fields={schema.fields} columns={chooser} />
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {flat ? flat.records.map((r, i) => row(r, flat, i, 0)) : groupRows(list as GroupedList, 0)}
        </tbody>
        {pageTotals ? (
          <tfoot className="border-t border-border font-medium">
            <tr>
              <td />
              {canDrag ? <td /> : null}
              {columns.map((c, i) => (
                <td key={`t-${i}`} className="px-3 py-2 text-right tabular-nums">
                  {c.type === "field" ? total(c, pageTotals[i]) : null}
                </td>
              ))}
              {optional.length || editable ? <td /> : null}
            </tr>
          </tfoot>
        ) : null}
      </table>
      {multi ? (
        <Dialog open onOpenChange={(o) => !o && setMulti(null)}>
          <DialogContent size="sm">
            <DialogTitle>{t("multiEditTitle", { n: multi.count })}</DialogTitle>
            <DialogDescription>{t("multiEditBody")}</DialogDescription>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setMulti(null)}>
                {t("cancel")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const m = multi;
                  setMulti(null);
                  guard(() => m.list.writeSelected(m.values)); // reloads the rows
                }}
              >
                {t("updateAll", { n: multi.count })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

/** The row being edited in place: each field through its widget, ✓ saves, ✕ discards. */
function EditingRow({
  record,
  columns,
  fields,
  leading,
  showErrors,
  onSave,
  onDiscard,
}: {
  record: OdooRecord;
  columns: Column[];
  fields: ListSchema["fields"];
  leading: number;
  showErrors: boolean;
  onSave(): void;
  onDiscard(): void;
}) {
  const t = useT();
  useModel(record);
  const invalid = new Set(showErrors ? record.invalidFields() : []);
  const ctx = record.evalContext();
  const cell = (c: Column | FieldNode | ButtonNode | WidgetNode): ReactNode =>
    c.type === "field" ? (
      <RecordField record={record} node={c} invalid={invalid.has(c.name)} />
    ) : c.type === "column" ? (
      <div className="grid gap-1">
        {c.children.map((child, i) => (
          <div key={i}>{cell(child)}</div>
        ))}
      </div>
    ) : c.type === "button" ? (
      <ReadCell record={record} node={c} fields={fields} context={ctx} />
    ) : null;
  return (
    <tr
      className="border-t border-border bg-surface-sunken/50"
      onKeyDown={(e) => {
        if (e.key === "Escape") onDiscard();
        else if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
          (e.target as HTMLElement).blur?.(); // the field commits its value first
          onSave();
        } else return;
        e.preventDefault();
      }}
    >
      {Array.from({ length: leading }, (_, i) => (
        <td key={i} />
      ))}
      {columns.map((c, i) => (
        <td key={i} className="min-w-28 px-1 py-1 align-top">
          {cell(c)}
        </td>
      ))}
      <td className="whitespace-nowrap px-1 py-1 align-top">
        <Button variant="ghost" size="icon" aria-label={t("save")} onClick={onSave}>
          <Check aria-hidden />
        </Button>
        <Button variant="ghost" size="icon" aria-label={t("discard")} onClick={onDiscard}>
          <X aria-hidden />
        </Button>
      </td>
    </tr>
  );
}
