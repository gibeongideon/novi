/**
 * The generic form (P2.10, L4): renders any Odoo form view from its ViewSchema on a live
 * OdooRecord, in NOVI's own layout (D-23). The arch decides *what* is shown; this file decides
 * *how*, once, for every model:
 *   header      → status stepper + action buttons        sheet    → card
 *   group       → label/value rows, or columns of groups  notebook → tabs
 *   button box  → stat chips     title → large name       avatar   → round image
 * Modifiers (invisible / readonly / required) are re-evaluated on every change by the record.
 */
import {
  type OdooRecord,
  uploadAttachment,
  useFileTransport,
  useModel,
  useRelatedRecords,
} from "@novi/engine";
import { binaryStamp, type BinaryValue, fieldRegistry } from "@novi/fields";
import { safeEvaluate, truthy } from "@novi/odoo-expr";
import type {
  ButtonNode,
  FieldNode,
  FormNode,
  FormSchema,
  GroupNode,
  ListControl,
  ListSchema,
  MarkupNode,
  SettingsNode,
  WidgetNode,
} from "@novi/odoo-meta";
import {
  Avatar,
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
  type Step,
  Stepper,
  Tabs,
  useT,
} from "@novi/ui";
import { GripVertical, Paperclip, Plus, Trash2 } from "lucide-react";
import {
  type ComponentType,
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { columnTotals, TotalCell } from "./columnTotals.js";
import {
  type Column,
  leadField,
  OptionalColumnsMenu,
  ReadCell,
  useOptionalColumns,
  visibleColumns,
} from "./ListView.js";
import { overrideRegistry, type SlotOverrideProps } from "./overrides.js";
import { PickRecords } from "./PickRecords.js";
import { RecordField } from "./RecordField.js";

const NUMERIC = new Set(["integer", "float", "monetary"]);

export interface FormViewProps {
  record: OdooRecord;
  /** A button of the view was clicked (header, smart button, footer, in the sheet). */
  onButton(button: ButtonNode): void;
  /** The status bar moved the record to another step: save it (Odoo's client saves at once). */
  onSave?(): void;
  /** Mark required-but-empty fields (after a refused save). */
  showErrors?: boolean;
  /** Shown beside the sheet when the view has a chatter (P2.10.8). */
  chatter?: ReactNode;
  /** The form to show when it isn't the record's own view (an x2many line's form, P2.13.8). */
  schema?: FormSchema;
  /** An action of the view failed (adding a line…): the screen shows its error dialog. */
  onError?(error: unknown): void;
  /** The user may not edit this record (Odoo's rights or the view's `edit="0"`, P2.15): shown read-only. */
  readonly?: boolean;
  /** The action showing it, for action-specific slot overrides. */
  actionId?: string | number;
  /** A widget runs a method of the record (the payment widget's credits): the screen runs it. */
  onCall?(method: string, kwargs?: Record<string, unknown>): void;
}

interface Ctx {
  record: OdooRecord;
  invalid: Set<string>;
  showErrors: boolean;
  onButton(button: ButtonNode): void;
  onSave?(): void;
  onError?(error: unknown): void;
  readonly: boolean;
  actionId?: string | number;
  onCall?(method: string, kwargs?: Record<string, unknown>): void;
}
const FormCtx = createContext<Ctx | null>(null);
const useForm = () => useContext(FormCtx)!;

/** Odoo's statusbar and its variants (`statusbar_duration`, `rotting_statusbar_duration`…). */
const isStatusbar = (widget?: string) => !!widget && /(^|_)statusbar(_|$)/.test(widget);

export function FormView({
  record,
  onButton,
  onSave,
  showErrors = false,
  chatter,
  schema = record.config.schema as FormSchema,
  onError,
  readonly = false,
  actionId,
  onCall,
}: FormViewProps) {
  useModel(record);
  const invalid = new Set(showErrors ? record.invalidFields() : []);
  const hasChatter = !!chatter && schema.children.some((n) => n.type === "chatter");
  // a document beside the form (a bill's PDF): the two share the width, as in Odoo
  const wide = hasChatter && showsAttachmentPreview(record, schema);
  return (
    <FormCtx.Provider
      value={{ record, invalid, showErrors, onButton, onSave, onError, readonly, actionId, onCall }}
    >
      <div
        className={cn(
          "grid gap-4",
          hasChatter && (wide ? "xl:grid-cols-2" : "xl:grid-cols-[minmax(0,1fr)_20rem]"),
        )}
      >
        <div className="grid min-w-0 content-start gap-4">
          <Nodes nodes={schema.children} />
        </div>
        {hasChatter ? (
          <aside className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:self-start xl:overflow-y-auto">
            {chatter}
          </aside>
        ) : null}
      </div>
    </FormCtx.Provider>
  );
}

/** The form asks to show the record's main attachment beside it (Odoo's `o_attachment_preview`, visible). */
export function showsAttachmentPreview(
  record: OdooRecord,
  schema = record.config.schema as FormSchema,
): boolean {
  return schema.children.some((n) => n.type === "attachmentPreview" && !record.isInvisible(n));
}

function Nodes({ nodes }: { nodes: readonly FormNode[] }) {
  return (
    <>
      {nodes.map((n, i) => (
        <Node key={i} node={n} />
      ))}
    </>
  );
}

function Node({ node }: { node: FormNode }): ReactNode {
  if (node.type !== "text" && node.screen)
    // one of Odoo's responsive copies: shown only at its screen size, without changing layout
    return (
      <div className={node.screen === "small" ? "contents md:hidden" : "hidden md:contents"}>
        <NodeContent node={node} />
      </div>
    );
  return <NodeContent node={node} />;
}

function NodeContent({ node }: { node: FormNode }): ReactNode {
  const { record } = useForm();
  if (node.type === "text") return node.text;
  if (record.isInvisible(node)) return null;
  switch (node.type) {
    case "header":
      return <Header nodes={node.children} />;
    case "sheet":
      return (
        <section className="relative grid gap-5 rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-6">
          <Nodes nodes={node.children} />
        </section>
      );
    case "footer":
      return (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Nodes nodes={node.children} />
        </div>
      );
    case "group":
      return <Group node={node} />;
    case "notebook": {
      const pages = node.pages.filter((p) => !record.isInvisible(p));
      return (
        <Tabs
          items={pages.map((p, i) => ({
            key: p.name ?? String(i),
            label: p.string,
            content: (
              <div className="grid gap-4">
                <Nodes nodes={p.children} />
              </div>
            ),
          }))}
        />
      );
    }
    case "page":
      return <Nodes nodes={node.children} />;
    case "field":
      return <FieldSlot node={node} />;
    case "label":
      return <FieldLabel node={node} />;
    case "button":
      return <ActionButton node={node} />;
    case "separator":
      return node.string ? (
        <h3 className="border-b border-border pb-1 text-sm font-semibold uppercase tracking-wide text-text-muted">
          {node.string}
        </h3>
      ) : (
        <hr className="border-border" />
      );
    case "widget":
      if (node.name === "attach_document") return <AttachDocument node={node} />;
      // the ribbon ("Paid", "Archived") is the other view widget with meaning in a generic form
      return node.name === "web_ribbon" && node.attrs.title ? (
        <Badge tone="info" className="absolute end-4 top-4">
          {node.attrs.title}
        </Badge>
      ) : null;
    case "chatter":
    case "attachmentPreview":
      return null; // the chatter slot sits beside the sheet, the preview in it (FormView)
    case "app":
    case "block":
    case "setting":
      return <Settings node={node} />;
    case "markup":
      return <Markup node={node} />;
  }
}

/**
 * Odoo's `attach_document` widget (an expense's "Attach Receipt"): the record is saved, the chosen
 * files are added to it, and the record's method named by `action` gets their ids
 * (`attachment_ids`), as Odoo's widget does; the screen then reloads the record and its discussion.
 * On a phone the file picker offers the camera.
 */
function AttachDocument({ node }: { node: WidgetNode }) {
  const { record, onCall, onError, readonly } = useForm();
  const io = useFileTransport();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (readonly) return null;
  const attach = async (files: File[]) => {
    if (!files.length || !(await record.save())) return;
    setBusy(true);
    try {
      const added = [];
      for (const f of files) added.push(await uploadAttachment(io, record.config.model, record.id!, f));
      if (node.attrs.action) onCall?.(node.attrs.action, { attachment_ids: added.map((a) => a.id) });
    } catch (e) {
      onError?.(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={node.attrs.highlight ? "primary" : "secondary"}
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Paperclip className="size-4" aria-hidden />
        {node.attrs.string}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void attach([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Status bar(s) and the record's actions. */
function Header({ nodes }: { nodes: readonly FormNode[] }) {
  const { record } = useForm();
  const visible = nodes.filter((n) => n.type !== "text" && !record.isInvisible(n));
  const bars = visible.filter((n): n is FieldNode => n.type === "field" && isStatusbar(n.widget));
  const rest = visible.filter((n) => !bars.includes(n as FieldNode));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Nodes nodes={rest} />
      <div className="ms-auto">
        {bars.map((b) => (
          <Statusbar key={b.name} node={b} />
        ))}
      </div>
    </div>
  );
}

function Statusbar({ node }: { node: FieldNode }) {
  const { record, onSave, readonly: formReadonly } = useForm();
  const meta = record.fields[node.name];
  const value = record.values[node.name] as unknown;
  const isM2o = meta?.type === "many2one";
  const related = useRelatedRecords(meta?.relation as string | undefined, record.fieldDomain(node), isM2o);
  const current = isM2o
    ? (((value as { id?: number } | false) || undefined)?.id ?? false)
    : (value as string);
  let steps: Step[] = isM2o
    ? (related.data ?? []).map((r) => ({ key: r.id, label: r.display_name }))
    : (meta?.selection ?? []).map(([key, label]) => ({ key, label }));
  if (!isM2o && node.statusbarVisible?.length)
    steps = steps.filter((s) => node.statusbarVisible!.includes(String(s.key)) || s.key === current);
  const clickable = !!node.options?.clickable && !record.isReadonly(node) && !formReadonly;
  return (
    <Stepper
      aria-label={node.string ?? meta?.string}
      steps={steps}
      current={current}
      onSelect={
        clickable
          ? (key) => {
              const step = steps.find((s) => s.key === key)!;
              record.update({ [node.name]: isM2o ? { id: key, display_name: step.label } : key });
              onSave?.();
            }
          : undefined
      }
    />
  );
}

/**
 * Odoo's group: a group of groups is columns (two by default, `col` otherwise); a group of
 * fields is label/value rows, where a `<label for>` labels the node after it.
 */
function Group({ node }: { node: GroupNode }) {
  const { record } = useForm();
  const kids = node.children.filter((c) => c.type === "text" || !record.isInvisible(c));
  const title = node.string ? <h3 className="text-sm font-semibold text-text">{node.string}</h3> : null;
  if (kids.some((c) => c.type === "group")) {
    const cols = Math.min(node.col ?? 2, 4);
    return (
      <div className="grid gap-3">
        {title}
        <div
          className={cn(
            "grid gap-x-8 gap-y-4",
            cols >= 2 && "md:grid-cols-2",
            cols >= 3 && "xl:grid-cols-3",
            cols >= 4 && "2xl:grid-cols-4",
          )}
        >
          {kids.map((c, i) => (
            <div key={i} className={cn("min-w-0", c.type !== "group" && "md:col-span-full")}>
              <Node node={c} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  const rows: ReactNode[] = [];
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i]!;
    if (c.type === "label" && c.for) {
      const next = kids[i + 1];
      rows.push(
        <Fragment key={i}>
          <FieldLabel node={c} />
          <div className="min-w-0">{next ? <Node node={next} /> : null}</div>
        </Fragment>,
      );
      i++;
    } else if (c.type === "field" && !c.nolabel && fieldShowsLabel(record, c)) {
      rows.push(
        <Fragment key={i}>
          <FieldLabel node={{ for: c.name, string: c.string }} />
          <div className="min-w-0">
            <FieldSlot node={c} labelled />
          </div>
        </Fragment>,
      );
    } else
      rows.push(
        <div key={i} className="min-w-0 sm:col-span-2">
          <Node node={c} />
        </div>,
      );
  }
  return (
    <div className="grid content-start gap-3">
      {title}
      <div className="grid items-center gap-x-4 gap-y-2 sm:grid-cols-[minmax(7rem,35%)_minmax(0,1fr)]">
        {rows}
      </div>
    </div>
  );
}

/** An x2many with a widget of its own (tags…) renders through it; otherwise as lines. */
const asTags = (node: FieldNode, type = "") =>
  !!node.widget && fieldRegistry.resolve(type, node.widget).source === "widget";

/** x2many lines take the whole row, with their label above (as a section). */
const fieldShowsLabel = (record: OdooRecord, node: FieldNode) => {
  const type = record.fields[node.name]?.type ?? "";
  return !["one2many", "many2many"].includes(type) || asTags(node, type);
};

function FieldLabel({ node }: { node: { for?: string; string?: string } }) {
  const { record, invalid } = useForm();
  const field = node.for ? record.fields[node.for] : undefined;
  const fieldNode = node.for ? record.nodes().find((n) => n.name === node.for) : undefined;
  const required = fieldNode ? record.isRequired(fieldNode) && !record.isReadonly(fieldNode) : false;
  return (
    <label
      htmlFor={node.for}
      title={field?.help as string | undefined}
      className={cn(
        "text-sm font-medium text-text-muted",
        node.for && invalid.has(node.for) && "text-danger",
      )}
    >
      {node.string ?? field?.string ?? ""}
      {required ? <span aria-hidden> *</span> : null}
    </label>
  );
}

function FieldSlot({
  node,
  labelled = false,
  line,
}: {
  node: FieldNode;
  labelled?: boolean;
  /** An x2many line being edited in place (its own record), instead of the form's record. */
  line?: OdooRecord;
}) {
  const form = useForm();
  const record = line ?? form.record;
  if (record.isInvisible(node)) return null;
  // an L5 slot override replaces just this field of the form (registered, with a reason and owner),
  // or adds around NOVI's own rendering of it (`children`)
  const Slot = line
    ? undefined
    : (overrideRegistry.slot({ model: record.config.model, view: "form", action: form.actionId }, node.name)
        ?.component as ComponentType<SlotOverrideProps> | undefined);
  const own = <OwnField node={node} labelled={labelled} line={line} />;
  return Slot ? (
    <Slot record={record} node={node} readonly={form.readonly}>
      {own}
    </Slot>
  ) : (
    own
  );
}

/** A field as NOVI renders it: its widget, or the lines of an x2many. */
function OwnField({ node, labelled, line }: { node: FieldNode; labelled: boolean; line?: OdooRecord }) {
  const form = useForm();
  const record = line ?? form.record;
  const meta = record.fields[node.name];
  if (!meta) return null;
  if ((meta.type === "one2many" || meta.type === "many2many") && !asTags(node, meta.type))
    return <Lines node={node} />;
  const invalid = line
    ? form.showErrors && line.invalidFields().includes(node.name)
    : form.invalid.has(node.name);
  return (
    <RecordField
      record={record}
      node={node}
      invalid={invalid}
      labelled={labelled}
      mode={form.readonly ? "read" : "edit"}
      onCall={line ? undefined : form.onCall}
    />
  );
}

/**
 * One2many / many2many lines (P2.13.8) with the inline list view's columns. An `editable` list is
 * edited in place one row at a time, as in Odoo (click a row to edit it, Escape to leave it; a new
 * line opens for editing), through the same field widgets; otherwise a row opens the line's own
 * form in a dialog. Lines are saved with the record.
 */
function Lines({ node }: { node: FieldNode }) {
  const { record, onError, readonly: formReadonly } = useForm();
  const t = useT();
  const [opened, setOpened] = useState<OdooRecord | null>(null);
  const [checkLine, setCheckLine] = useState(false);
  const [picking, setPicking] = useState(false);
  const [active, setActive] = useState<OdooRecord | null>(null);
  const [dragged, setDragged] = useState<OdooRecord | null>(null);
  // keyboard-first: the row opened for editing takes the focus (its first input)
  const activeRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    activeRow.current?.querySelector<HTMLElement>("input:not([type=hidden]),textarea,select")?.focus();
  }, [active]);
  const list = record.list(node.name);
  const sub = node.views?.list as ListSchema | undefined;
  const lineForm = node.views?.form as FormSchema | undefined;
  const parentCtx = record.evalContext();
  const chooser = useOptionalColumns(sub, `${record.config.model}.${node.name}`);
  const columns = sub ? visibleColumns(sub, { ...parentCtx, parent: parentCtx as never }, chooser.shown) : [];
  const label = node.string ?? record.fields[node.name]?.string;
  const readonly = record.isReadonly(node) || formReadonly;
  const inline = !!sub?.editable || !lineForm;
  const canCreate = !readonly && sub?.access.create !== false && node.canCreate !== false;
  const canDelete = !readonly && sub?.access.delete !== false;
  // lines reorder by Odoo's handle column (`sequence`), saved with the record (P4.4.2)
  const handle = sub?.columns.find((c): c is FieldNode => c.type === "field" && c.widget === "handle");
  const canDrag = !!handle && !readonly;
  // Odoo's column totals (a journal entry's debit and credit show whether it balances)
  const totals = columnTotals(columns, list.records);
  if (!columns.length) {
    const names = list.records.map((r) => String(r.values.display_name ?? "")).filter(Boolean);
    return names.length ? (
      <div className="flex flex-wrap gap-1">
        {names.map((n, i) => (
          <Badge key={i}>{n}</Badge>
        ))}
      </div>
    ) : null;
  }
  const isMany2many = record.fields[node.name]?.type === "many2many";
  /** A new line; a control's context (`default_display_type`…) gives its starting values. */
  const add = async (control?: ListControl) => {
    try {
      const values = control?.context ? defaultsFrom(control.context, parentCtx) : {};
      const line = await list.addWithDefaults(values);
      if (!inline) setOpened(line);
      else setActive(line);
    } catch (e) {
      onError?.(e);
    }
  };
  const controls = (sub?.controls ?? []).filter((c) => !holdsExpr(c.invisible, parentCtx));
  const closeLine = () => {
    if (opened?.invalidFields().length) return setCheckLine(true); // Odoo keeps the dialog open
    setCheckLine(false);
    setOpened(null);
  };
  return (
    <div className="grid gap-2">
      {label && !node.nolabel ? <h3 className="text-sm font-semibold">{label}</h3> : null}
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-sunken text-left text-text-muted">
            <tr>
              {canDrag ? <th scope="col" className="w-6" /> : null}
              {columns.map((c, i) => {
                const f = leadField(c);
                const m = f ? sub!.fields[f.name] : undefined;
                return (
                  <th
                    key={i}
                    scope="col"
                    className={cn(
                      "whitespace-nowrap px-3 py-2 font-medium",
                      m && NUMERIC.has(m.type) && "text-end",
                    )}
                  >
                    {(c.type === "column" ? c.string : undefined) ?? f?.string ?? m?.string}
                  </th>
                );
              })}
              <th scope="col" className="w-10 px-1">
                {sub ? <OptionalColumnsMenu fields={sub.fields} columns={chooser} /> : null}
              </th>
            </tr>
          </thead>
          <tbody>
            {list.records.map((line) => {
              const ctx = line.evalContext();
              const editing = inline && !readonly && line === active;
              return (
                <tr
                  key={line.id ?? line.virtualId}
                  ref={editing ? activeRow : undefined}
                  className={cn(
                    "border-t border-border",
                    !editing && !readonly && "cursor-pointer hover:bg-surface-sunken",
                    editing && "bg-surface-sunken",
                  )}
                  onClick={
                    !readonly && !editing ? () => (inline ? setActive(line) : setOpened(line)) : undefined
                  }
                  onKeyDown={editing ? (e) => e.key === "Escape" && setActive(null) : undefined}
                  onDragOver={dragged ? (e) => e.preventDefault() : undefined}
                  onDrop={
                    dragged
                      ? () => {
                          list.move(dragged, list.records.indexOf(line), handle!.name);
                          setDragged(null);
                        }
                      : undefined
                  }
                >
                  {canDrag ? (
                    <td
                      className="w-6 cursor-grab px-1 py-2 align-top text-text-muted"
                      draggable
                      aria-label={t("dragLine")}
                      onDragStart={() => setDragged(line)}
                      onDragEnd={() => setDragged(null)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GripVertical className="size-4" aria-hidden />
                    </td>
                  ) : null}
                  {columns.map((c, i) => {
                    const f = leadField(c);
                    const numeric = !!f && NUMERIC.has(sub!.fields[f.name]?.type ?? "");
                    return (
                      <td
                        key={i}
                        className={cn(
                          "px-3 py-2 align-top",
                          numeric && "text-end tabular-nums",
                          editing && "min-w-28 px-1 py-1",
                        )}
                      >
                        {editing ? (
                          <LineCell line={line} node={c} fields={sub!.fields} context={ctx} />
                        ) : (
                          <ReadCell record={line} node={c} fields={sub!.fields} context={ctx} />
                        )}
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-1 py-1 align-top">
                    {/* Odoo 20's optional section (D-69): its lines are offered, not sold */}
                    {line.values.display_type === "line_section" &&
                    "is_optional" in sub!.fields &&
                    (!readonly || line.values.is_optional) ? (
                      <Button
                        variant={line.values.is_optional ? "secondary" : "ghost"}
                        size="sm"
                        disabled={readonly}
                        aria-pressed={!!line.values.is_optional}
                        onClick={(e) => {
                          e.stopPropagation();
                          list.toggleOptional(line);
                        }}
                      >
                        {t("optionalSection")}
                      </Button>
                    ) : null}
                    {canDelete ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("removeLine")}
                        onClick={(e) => {
                          e.stopPropagation();
                          list.remove(line);
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {!list.records.length ? (
              <tr>
                <td
                  colSpan={columns.length + (canDrag ? 2 : 1)}
                  className="px-3 py-4 text-center text-text-muted"
                >
                  {t("noRecords")}
                </td>
              </tr>
            ) : null}
          </tbody>
          {totals && list.records.length ? (
            <tfoot className="border-t border-border font-medium">
              <tr>
                {canDrag ? <td /> : null}
                {columns.map((c, i) => {
                  const f = leadField(c);
                  return (
                    <td key={`t-${i}`} className="px-3 py-2 text-end tabular-nums">
                      {f ? <TotalCell node={f} meta={sub!.fields[f.name]!} value={totals[i]} /> : null}
                    </td>
                  );
                })}
                <td />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {canCreate ? (
        <div className="flex flex-wrap gap-1">
          {isMany2many ? (
            // a many2many links records that exist (Odoo's "Add a line" opens a picker)
            <Button variant="ghost" size="sm" onClick={() => setPicking(true)}>
              <Plus aria-hidden />
              {t("addLine")}
            </Button>
          ) : controls.length ? (
            controls.map((c, i) => (
              <Button key={i} variant="ghost" size="sm" onClick={() => void add(c)}>
                <Plus aria-hidden />
                {c.string}
              </Button>
            ))
          ) : (
            <Button variant="ghost" size="sm" onClick={() => void add()}>
              <Plus aria-hidden />
              {t("addLine")}
            </Button>
          )}
        </div>
      ) : null}
      {picking ? (
        <PickRecords
          model={list.relation}
          title={label ?? ""}
          exclude={list.records.map((r) => r.id).filter((id): id is number => typeof id === "number")}
          domain={record.fieldDomain(node)}
          onClose={() => setPicking(false)}
          onPick={(rows) => {
            setPicking(false);
            for (const row of rows) list.link(row);
          }}
        />
      ) : null}
      {opened && lineForm ? (
        <Dialog open onOpenChange={(open) => !open && closeLine()}>
          <DialogContent size="xl">
            <DialogTitle>{label}</DialogTitle>
            <FormView
              record={opened}
              schema={lineForm}
              onButton={() => undefined}
              showErrors={checkLine}
              onError={onError}
            />
            <DialogFooter>
              {canDelete ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    list.remove(opened);
                    setOpened(null);
                  }}
                >
                  {t("removeLine")}
                </Button>
              ) : null}
              <Button variant="primary" onClick={closeLine}>
                {t("done")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

/** One cell of a line edited in place: its fields through their widgets, Odoo's `<column>` stacked. */
function LineCell({
  line,
  node,
  fields,
  context,
}: {
  line: OdooRecord;
  node: Column;
  fields: ListSchema["fields"];
  context: Record<string, unknown>;
}): ReactNode {
  if (node.type === "button") return <ReadCell record={line} node={node} fields={fields} context={context} />;
  if (node.type === "column")
    return (
      <div className="grid gap-1">
        {node.children.map((child, i) =>
          child.type === "field" ? (
            <LineCell key={i} line={line} node={child} fields={fields} context={context} />
          ) : null,
        )}
      </div>
    );
  return <FieldSlot node={node} line={line} />;
}

/** A button of the view; with stat fields inside, a smart-button chip (count + label). */
function ActionButton({ node }: { node: ButtonNode }) {
  const { onButton } = useForm();
  const t = useT();
  const stat = node.children?.length;
  // Odoo labels a dialog's save and cancel buttons itself when the view gives no text
  const label =
    node.string ??
    (node.special === "cancel" ? t("discard") : node.special === "save" ? t("save") : node.name);
  return (
    <Button
      type="button"
      variant={node.primary ? "primary" : node.link ? "ghost" : "secondary"}
      size="sm"
      title={node.help}
      className={cn(
        stat && "h-auto min-h-8 py-1",
        node.link && "px-1 text-primary underline-offset-2 hover:underline",
      )}
      onClick={() => onButton(node)}
    >
      {stat ? <StatContent nodes={node.children!} /> : label}
    </Button>
  );
}

function StatContent({ nodes }: { nodes: readonly FormNode[] }) {
  const { record } = useForm();
  return (
    <span className="flex items-baseline gap-1.5">
      {nodes.map((n, i) => {
        if (n.type === "text") return <span key={i}>{n.text}</span>;
        if (record.isInvisible(n)) return null;
        if (n.type === "field") {
          const meta = record.fields[n.name];
          if (!meta) return null;
          const W = fieldRegistry.resolve(
            meta.type,
            n.widget === "statinfo" ? undefined : n.widget,
          ).component;
          return (
            <Fragment key={i}>
              <span className="font-semibold tabular-nums">
                <W
                  name={n.name}
                  value={record.values[n.name]}
                  meta={meta}
                  options={n.options ?? {}}
                  mode="read"
                  readonly
                  required={false}
                  context={record.evalContext()}
                  onChange={() => undefined}
                />
              </span>
              {n.widget === "statinfo" && !n.nolabel ? (
                <span className="text-text-muted">{n.string ?? meta.string}</span>
              ) : null}
            </Fragment>
          );
        }
        return n.type === "markup" ? <StatContent key={i} nodes={n.children} /> : null;
      })}
    </span>
  );
}

function Markup({ node }: { node: MarkupNode }) {
  const { record } = useForm();
  switch (node.hint) {
    case "buttonBox": {
      const buttons = node.children.filter((c) => c.type !== "text" && !record.isInvisible(c));
      return buttons.length ? (
        <div className="flex flex-wrap gap-2">
          <Nodes nodes={buttons} />
        </div>
      ) : null;
    }
    case "title":
      return (
        <div className="grid gap-1 text-2xl font-semibold [&_input]:h-11 [&_input]:text-2xl [&_input]:font-semibold">
          <Nodes nodes={node.children} />
        </div>
      );
    case "avatar":
      return <AvatarSlot node={node} />;
    case "alert":
      return (
        <div role="status" className="rounded-md border border-info bg-surface-sunken px-4 py-3 text-sm">
          <Nodes nodes={node.children} />
        </div>
      );
    case "row":
    case "inline":
      return (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Nodes nodes={node.children} />
        </div>
      );
    case "muted":
    case "help":
      return (
        <div className="text-sm text-text-muted">
          <Nodes nodes={node.children} />
        </div>
      );
  }
  if (node.tag === "a" && node.href && /^(https?:|mailto:|\/)/.test(node.href))
    return (
      <a href={node.href} target="_blank" rel="noreferrer" className="text-primary underline">
        <Nodes nodes={node.children} />
      </a>
    );
  if (/^h[1-6]$/.test(node.tag))
    return (
      <div className="font-semibold">
        <Nodes nodes={node.children} />
      </div>
    );
  return ["span", "b", "strong", "i", "em", "small"].includes(node.tag) ? (
    <span>
      <Nodes nodes={node.children} />
    </span>
  ) : (
    <div className="grid min-w-0 gap-2">
      <Nodes nodes={node.children} />
    </div>
  );
}

/** The record's image, or its initials; served by Odoo's `/web/image` route. */
function AvatarSlot({ node }: { node: MarkupNode }) {
  const { record, readonly: formReadonly } = useForm();
  const field = findField(node.children, (n) =>
    ["image", "binary"].includes(record.fields[n.name]?.type ?? ""),
  );
  if (!field) return <Nodes nodes={node.children} />;
  // editable: the picture with its upload (the image widget); else the round avatar
  if (!record.isInvisible(field) && !record.isReadonly(field) && !formReadonly)
    return (
      <div className="float-end ms-4">
        <FieldSlot node={field} />
      </div>
    );
  const value = record.values[field.name] as BinaryValue;
  const stamp = encodeURIComponent(binaryStamp(value));
  return (
    <div className="float-end ms-4">
      <Avatar
        size="xl"
        name={String(record.values.display_name ?? record.values.name ?? "")}
        src={
          value && record.id
            ? `/web/image/${record.config.model}/${record.id}/${field.name}?unique=${stamp}`
            : undefined
        }
      />
    </div>
  );
}

const findField = (nodes: readonly FormNode[], match: (n: FieldNode) => boolean): FieldNode | undefined => {
  for (const n of nodes) {
    if (n.type === "field" && match(n)) return n;
    const kids = "children" in n && Array.isArray(n.children) ? (n.children as FormNode[]) : [];
    const found = findField(kids, match);
    if (found) return found;
  }
  return undefined;
};

/** Settings screens: app → section, block → card of settings, setting → one option with help. */
function Settings({ node }: { node: SettingsNode }) {
  if (node.type === "app")
    return (
      <section className="grid gap-4">
        {node.string ? <h2 className="text-lg font-semibold">{node.string}</h2> : null}
        <Nodes nodes={node.children} />
      </section>
    );
  if (node.type === "block")
    return (
      <section className="grid gap-3 rounded-lg border border-border p-4">
        {node.string ? <h3 className="font-semibold">{node.string}</h3> : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Nodes nodes={node.children} />
        </div>
      </section>
    );
  return (
    <div className="grid content-start gap-1">
      {node.string ? <span className="text-sm font-medium">{node.string}</span> : null}
      <Nodes nodes={node.children} />
      {node.help ? <p className="text-sm text-text-muted">{node.help}</p> : null}
    </div>
  );
}

/** `{'default_display_type': 'line_section'}` → `{display_type: 'line_section'}` (a new line's start). */
function defaultsFrom(context: string, ctx: Record<string, unknown>): Record<string, unknown> {
  const v = safeEvaluate(context, { ...ctx, parent: ctx as never } as never, {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(v && typeof v === "object" ? v : {})
      .filter(([k]) => k.startsWith("default_"))
      .map(([k, x]) => [k.slice("default_".length), x]),
  );
}

const holdsExpr = (m: boolean | string | undefined, ctx: Record<string, unknown>) =>
  typeof m === "string" ? truthy(safeEvaluate(m, { ...ctx, parent: ctx as never } as never, false)) : !!m;
