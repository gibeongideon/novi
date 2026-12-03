/**
 * The custom filter builder (P2.12.3, L4): conditions on any searchable field of the model
 * (field, operator, value), all or any of them. The operators and value inputs follow the
 * field's type; the result is one custom facet. Field labels and choices are Odoo's.
 */
import {
  type Condition,
  type ConditionOperator,
  conditionsDomain,
  type CustomFilter,
  operatorsFor,
} from "@novi/engine";
import type { FieldMeta } from "@novi/odoo-meta";
import { Button, Dialog, DialogContent, DialogFooter, DialogTitle, Input, Select, useT } from "@novi/ui";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

const NO_VALUE: ConditionOperator[] = ["set", "not set", "is true", "is false"];

export function CustomFilterDialog({
  fields,
  onApply,
  onClose,
}: {
  fields: Record<string, FieldMeta>;
  onApply(filter: CustomFilter): void;
  onClose(): void;
}) {
  const t = useT();
  const options = Object.entries(fields)
    .filter(
      ([name, f]) =>
        f.searchable !== false && name !== "id" && !["binary", "json", "properties"].includes(f.type),
    )
    .sort(([, a], [, b]) => String(a.string).localeCompare(String(b.string)));
  const first = options[0]?.[0] ?? "id";
  const fresh = (field: string): Condition => ({
    field,
    operator: operatorsFor(fields[field]?.type ?? "")[0]!,
  });
  const [rows, setRows] = useState<Condition[]>([fresh(first)]);
  const [any, setAny] = useState(false);
  const update = (i: number, patch: Partial<Condition>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const opLabel = (op: ConditionOperator) => t(`op.${op}` as never);
  const describe = (c: Condition) => {
    const f = fields[c.field];
    const v = f?.type === "selection" ? (f.selection?.find(([k]) => k === c.value)?.[1] ?? c.value) : c.value;
    return [f?.string ?? c.field, opLabel(c.operator), NO_VALUE.includes(c.operator) ? "" : String(v ?? "")]
      .filter(Boolean)
      .join(" ");
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg">
        <DialogTitle>{t("customFilter")}</DialogTitle>
        <label className="flex items-center gap-2 text-sm">
          {t("matchRecords")}
          <Select
            aria-label={t("matchRecords")}
            className="w-auto"
            value={any ? "any" : "all"}
            onChange={(e) => setAny(e.target.value === "any")}
          >
            <option value="all">{t("matchAll")}</option>
            <option value="any">{t("matchAny")}</option>
          </Select>
        </label>
        <div className="grid gap-2">
          {rows.map((c, i) => {
            const meta = fields[c.field];
            const type = meta?.type ?? "char";
            return (
              <div
                key={i}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto] items-center gap-2"
              >
                <Select
                  aria-label={t("field")}
                  value={c.field}
                  onChange={(e) => update(i, fresh(e.target.value))}
                >
                  {options.map(([name, f]) => (
                    <option key={name} value={name}>
                      {f.string}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label={t("operator")}
                  value={c.operator}
                  onChange={(e) => update(i, { operator: e.target.value as ConditionOperator })}
                >
                  {operatorsFor(type).map((op) => (
                    <option key={op} value={op}>
                      {opLabel(op)}
                    </option>
                  ))}
                </Select>
                {NO_VALUE.includes(c.operator) ? (
                  <span />
                ) : type === "selection" ? (
                  <Select
                    aria-label={t("value")}
                    value={String(c.value ?? "")}
                    onChange={(e) => update(i, { value: e.target.value })}
                  >
                    <option value="" />
                    {(meta?.selection ?? []).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    aria-label={t("value")}
                    type={
                      type === "date"
                        ? "date"
                        : type === "datetime"
                          ? "datetime-local"
                          : ["integer", "float", "monetary"].includes(type)
                            ? "number"
                            : "text"
                    }
                    value={String(c.value ?? "")}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const value = ["integer", "float", "monetary"].includes(type)
                        ? Number(raw)
                        : type === "datetime" && raw
                          ? `${raw.replace("T", " ")}:00`
                          : raw;
                      update(i, { value });
                    }}
                  />
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeCondition")}
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            );
          })}
        </div>
        <div>
          <Button variant="ghost" size="sm" onClick={() => setRows([...rows, fresh(first)])}>
            <Plus aria-hidden />
            {t("addCondition")}
          </Button>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              onApply({
                domain: conditionsDomain(rows, any),
                label: rows.map(describe).join(` ${t(any ? "or" : "and")} `),
              })
            }
          >
            {t("apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
