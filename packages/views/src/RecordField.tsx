/**
 * One field of a record, edited through its widget (L4 helper): value, Odoo's modifiers
 * (readonly / required), the field's domain and options, errors, and changes back into the
 * record. Forms, form lines and editable lists all render fields with it (one place).
 */
import type { OdooRecord } from "@novi/engine";
import { fieldRegistry } from "@novi/fields";
import { safeEvaluate } from "@novi/odoo-expr";
import type { FieldNode } from "@novi/odoo-meta";
import { useT } from "@novi/ui";

import { decorationTone } from "./decorations.js";

/**
 * A field's value as widgets take it: an x2many as its records' values (with their ids: tags
 * read `display_name` and their colour), anything else as the record holds it.
 */
export function fieldValue(record: OdooRecord, name: string): unknown {
  const type = record.fields[name]?.type;
  return type === "one2many" || type === "many2many"
    ? record.list(name).records.map((r) => ({ ...r.values, id: r.id }))
    : record.values[name];
}

export function RecordField({
  record,
  node,
  invalid = false,
  labelled = false,
  mode = "edit",
  onCall,
}: {
  record: OdooRecord;
  node: FieldNode;
  /** Mark it as missing (after a refused save). */
  invalid?: boolean;
  /** A visible label names it already (else the widget gets an accessible name). */
  labelled?: boolean;
  /** `read` when the user may not edit the record (P2.15). */
  mode?: "read" | "edit";
  /** Runs a method of the record for the widget (forms only). */
  onCall?(method: string, kwargs?: Record<string, unknown>): void;
}) {
  const t = useT();
  if (record.isInvisible(node)) return null;
  const fieldMeta = record.fields[node.name];
  if (!fieldMeta) return null;
  // the view's own decimals win over the field's (Odoo's `digits` attribute)
  const meta = node.digits ? { ...fieldMeta, digits: node.digits } : fieldMeta;
  const isX2m = meta.type === "one2many" || meta.type === "many2many";
  const ctx = record.evalContext();
  const parsed = node.optionsExpr
    ? (safeEvaluate(node.optionsExpr, ctx, {}) as Record<string, unknown>)
    : (node.options ?? {});
  // `create="expr"` that doesn't hold: no creating from the widget, as Odoo's `no_create`
  const options =
    node.create !== undefined && !safeEvaluate(node.create, ctx, true)
      ? { ...parsed, no_create: true }
      : parsed;
  const W = fieldRegistry.resolve(meta.type, node.widget).component;
  const relational = ["many2one", "many2many", "one2many"].includes(meta.type);
  return (
    <W
      name={node.name}
      value={fieldValue(record, node.name)}
      meta={meta}
      options={options}
      mode={mode}
      readonly={record.isReadonly(node)}
      required={record.isRequired(node)}
      invalid={record.fieldError(node.name) ?? (invalid ? t("requiredField") : undefined)}
      context={ctx}
      domain={relational ? record.fieldDomain(node) : undefined}
      fieldContext={relational || node.context ? record.fieldContext(node) : undefined}
      placeholder={node.placeholder}
      decoration={decorationTone(node.decorations, ctx)}
      values={record.values}
      label={labelled ? undefined : (node.string ?? meta.string)}
      onChange={(v) =>
        isX2m
          ? record.list(node.name).replaceWith(v as { id: number; display_name?: string }[])
          : record.update({ [node.name]: v })
      }
      owner={{ model: record.config.model, id: record.id }}
      onInvalid={(m) => record.markInvalid(node.name, m)}
      onChangeValues={(values) => record.update(values)}
      onCall={record.id ? onCall : undefined}
      {...(node.filename
        ? {
            fileName: (record.values[node.filename] as string | false) || undefined,
            onChangeFile: (content: string | false, name: string | false) =>
              record.update({ [node.name]: content, [node.filename!]: name }),
          }
        : {})}
    />
  );
}
