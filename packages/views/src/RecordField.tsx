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

export function RecordField({
  record,
  node,
  invalid = false,
  labelled = false,
}: {
  record: OdooRecord;
  node: FieldNode;
  /** Mark it as missing (after a refused save). */
  invalid?: boolean;
  /** A visible label names it already (else the widget gets an accessible name). */
  labelled?: boolean;
}) {
  const t = useT();
  if (record.isInvisible(node)) return null;
  const meta = record.fields[node.name];
  if (!meta) return null;
  const isX2m = meta.type === "one2many" || meta.type === "many2many";
  const ctx = record.evalContext();
  const options = node.optionsExpr
    ? (safeEvaluate(node.optionsExpr, ctx, {}) as Record<string, unknown>)
    : (node.options ?? {});
  const W = fieldRegistry.resolve(meta.type, node.widget).component;
  const relational = ["many2one", "many2many", "one2many"].includes(meta.type);
  return (
    <W
      name={node.name}
      value={
        isX2m
          ? record.list(node.name).records.map((r) => ({ id: r.id, display_name: r.values.display_name }))
          : record.values[node.name]
      }
      meta={meta}
      options={options}
      mode="edit"
      readonly={record.isReadonly(node)}
      required={record.isRequired(node)}
      invalid={record.fieldError(node.name) ?? (invalid ? t("requiredField") : undefined)}
      context={ctx}
      domain={relational ? record.fieldDomain(node) : undefined}
      placeholder={node.placeholder}
      label={labelled ? undefined : (node.string ?? meta.string)}
      onChange={(v) =>
        isX2m
          ? record.list(node.name).replaceWith(v as { id: number; display_name?: string }[])
          : record.update({ [node.name]: v })
      }
      owner={{ model: record.config.model, id: record.id }}
      onInvalid={(m) => record.markInvalid(node.name, m)}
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
