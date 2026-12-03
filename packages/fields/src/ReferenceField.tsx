/**
 * reference (P2.13.10): a link to a record of one of several models (Odoo's `selection` of
 * models): the model, then the record searched in it (`web_name_search`). Saved as
 * "model,id" by the engine.
 */
import { useNameSearch } from "@novi/engine";
import { Combobox, Select, useT } from "@novi/ui";
import { useState } from "react";

import type { FieldProps } from "./contract.js";

type Ref = { id?: { id: number; model: string }; display_name?: string } | false;

export function ReferenceField(props: FieldProps<Ref>) {
  const { name, value, meta, mode, readonly, onChange, label, invalid } = props;
  const t = useT();
  const current = value && value.id ? value.id : undefined;
  const [model, setModel] = useState<string | undefined>(current?.model);
  const [text, setText] = useState<string | null>(null);
  const search = useNameSearch(model, text ?? "", [], !!model && text !== null);
  if (mode !== "edit" || readonly) return value ? <>{value.display_name ?? ""}</> : null;
  return (
    <div className="flex flex-wrap gap-2">
      <Select
        aria-label={`${label ?? meta.string ?? ""} ${t("model")}`.trim()}
        className="w-auto"
        value={model ?? ""}
        onChange={(e) => {
          setModel(e.target.value || undefined);
          onChange(false); // a record of the old model no longer fits
        }}
      >
        <option value="" />
        {(meta.selection ?? []).map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </Select>
      {model ? (
        <div className="min-w-48 flex-1">
          <Combobox
            id={name}
            aria-label={label ?? meta.string}
            value={value && value.id?.model === model ? (value.display_name ?? "") : ""}
            options={(search.data ?? []).map((r) => ({ id: r.id, label: r.display_name }))}
            loading={search.isFetching}
            invalid={invalid}
            onSearch={setText}
            onSelect={(o) => onChange(o ? { id: { id: Number(o.id), model }, display_name: o.label } : false)}
          />
        </div>
      ) : null}
    </div>
  );
}
