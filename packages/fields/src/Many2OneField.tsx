/**
 * many2one (P2.13.6): search as you type with Odoo's own `web_name_search` in the field's
 * domain; create the typed name at once (`name_create`) or with the related form; open the
 * chosen record. The arch's `options` turn these off (`no_create`, `no_quick_create`,
 * `no_create_edit`, `no_open`), as in Odoo.
 */
import { useNameCreate, useNameSearch } from "@novi/engine";
import { Avatar, Button, Combobox, type ComboboxAction, useT } from "@novi/ui";
import { ExternalLink } from "lucide-react";
import { useState } from "react";

import type { FieldProps } from "./contract.js";
import { FallbackField } from "./FallbackField.js";
import { useRelationalActions } from "./relational.js";

type M2O = { id: number; display_name?: string } | false;

export function Many2OneField(props: FieldProps<M2O>) {
  const { name, value, meta, mode, readonly, invalid, onChange, domain, options } = props;
  const t = useT();
  const relational = useRelationalActions();
  const nameCreate = useNameCreate();
  const [text, setText] = useState<string | null>(null);
  const model = meta.relation as string | undefined;
  const search = useNameSearch(
    meta.relation as string | undefined,
    text ?? "",
    [...(domain ?? [])],
    text !== null,
  );
  const editing = mode === "edit" && !readonly;
  const canOpen = !!relational && !!model && !!value && !options.no_open;
  const open = canOpen ? (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("openRecord", { name: value ? String(value.display_name ?? "").split("\n")[0]! : "" })}
      onClick={(e) => {
        e.stopPropagation();
        const v = value as { id: number; display_name?: string };
        relational!.open(model!, v.id, String(v.display_name ?? "").split("\n")[0]!);
      }}
    >
      <ExternalLink aria-hidden />
    </Button>
  ) : null;
  if (!editing)
    return (
      <span className="inline-flex items-center gap-1">
        <FallbackField {...props} />
        {mode === "edit" ? open : null}
      </span>
    );
  const typed = (text ?? "").trim();
  const actions: ComboboxAction[] = [];
  if (model && typed && !options.no_create && !options.no_quick_create)
    actions.push({
      key: "create",
      label: t("createNamed", { name: typed }),
      run: (name) =>
        void nameCreate(model, name.trim(), { ...props.fieldContext }).then(onChange, (e: Error) =>
          props.onInvalid?.(e.message),
        ),
    });
  if (model && relational && !options.no_create && !options.no_create_edit)
    actions.push({
      key: "create-edit",
      label: t("createAndEdit"),
      run: (name) =>
        void relational
          .createAndEdit(
            model,
            { ...props.fieldContext, ...(name.trim() ? { default_name: name.trim() } : {}) },
            props.label ?? String(meta.string ?? ""),
          )
          .then((r) => r && onChange(r)),
    });
  // a name with more lines (`show_address` context): the name in the input, the rest under it
  const [first = "", ...more] = (value ? (value.display_name ?? "") : "").split("\n");
  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1 [&>*:first-child]:flex-1">
        <Combobox
          id={name}
          aria-label={props.label}
          value={first}
          options={(search.data ?? []).map((r) => ({ id: r.id, label: r.display_name.split("\n")[0]! }))}
          loading={search.isFetching}
          invalid={invalid}
          placeholder={props.placeholder}
          onSearch={setText}
          onSelect={(o) => onChange(o ? { id: Number(o.id), display_name: o.label } : false)}
          actions={actions}
        />
        {open}
      </div>
      {more.some(Boolean) ? (
        <p className="whitespace-pre-line text-sm text-text-muted">{more.join("\n").trim()}</p>
      ) : null}
    </div>
  );
}

/** The record's picture, served by Odoo (`avatar_128`: initials when it has none). */
function RelatedAvatar({ model, value }: { model?: string; value: M2O }) {
  if (!value || !model) return null;
  return (
    <Avatar
      size="sm"
      name={String(value.display_name ?? "")}
      src={`/web/image/${model}/${value.id}/avatar_128`}
    />
  );
}

/** `many2one_avatar`, `…_user`, `…_employee`: the person's picture beside the name. */
export function Many2OneAvatarField(props: FieldProps<M2O>) {
  const model = props.meta.relation as string | undefined;
  const editing = props.mode === "edit" && !props.readonly;
  // on a card the picture alone, unless the view asks for the name too (`display_avatar_name`)
  if (props.compact && !editing && !props.options.display_avatar_name)
    return (
      <span title={props.value ? String(props.value.display_name ?? "") : undefined}>
        <RelatedAvatar model={model} value={props.value} />
      </span>
    );
  return (
    <span
      className={
        editing ? "flex items-start gap-2 [&>*:last-child]:flex-1" : "inline-flex items-center gap-2"
      }
    >
      <RelatedAvatar model={model} value={props.value} />
      {editing ? <Many2OneField {...props} /> : <FallbackField {...props} />}
    </span>
  );
}

/**
 * stock's `forced_placeholder` (replenishment's route and unit): when empty, the choice Odoo
 * will make anyway (the record's `options.placeholder_field`, a name) shows in its place, muted.
 */
export function ForcedPlaceholderField(props: FieldProps<M2O>) {
  const key = props.options.placeholder_field as string | undefined;
  const fallback = key ? String(props.values?.[key] || "") : "";
  const editing = props.mode === "edit" && !props.readonly;
  if (!props.value && fallback && !editing) return <span className="text-text-muted">{fallback}</span>;
  return <Many2OneField {...props} placeholder={fallback || props.placeholder} />;
}
