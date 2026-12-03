/**
 * The search panel (P2.12.6, L4): the sidebar a search view may declare. Categories pick one
 * value ("All" or one, sub-values shown as a tree when Odoo gives a parent field); filters
 * check several values. Counts are Odoo's, within the current search. Controlled: the choice
 * is part of the search state in the URL.
 */
import type { PanelSectionData, PanelState, PanelValue, PanelValueId } from "@novi/engine";
import { cn, useT } from "@novi/ui";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

export interface SearchPanelProps {
  sections: readonly PanelSectionData[];
  state: PanelState;
  onChange(state: PanelState): void;
}

export function SearchPanel({ sections, state, onChange }: SearchPanelProps) {
  return (
    <nav
      className="grid grid-cols-[minmax(0,1fr)] content-start gap-4 text-sm"
      aria-label={sections.map((s) => s.label).join(", ")}
    >
      {sections.map((s) => (
        <section key={s.section.name} className="grid grid-cols-[minmax(0,1fr)] gap-1">
          <h2 className="px-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{s.label}</h2>
          {s.error ? <p className="px-2 text-xs text-text-muted">{s.error}</p> : null}
          {s.section.select === "multi" ? (
            <Filters
              data={s}
              chosen={state[s.section.name] ?? []}
              onChange={(ids) => onChange(set(state, s.section.name, ids))}
            />
          ) : (
            <Category
              data={s}
              chosen={state[s.section.name]?.[0]}
              onChange={(id) => onChange(set(state, s.section.name, id === undefined ? [] : [id]))}
            />
          )}
        </section>
      ))}
    </nav>
  );
}

const set = (state: PanelState, field: string, ids: PanelValueId[]): PanelState => {
  const next = { ...state };
  if (ids.length) next[field] = ids;
  else delete next[field];
  return next;
};

function Count({ n }: { n?: number }) {
  return n === undefined ? null : <span className="ms-auto text-xs tabular-nums text-text-muted">{n}</span>;
}

function Category({
  data,
  chosen,
  onChange,
}: {
  data: PanelSectionData;
  chosen: PanelValueId | undefined;
  onChange(id: PanelValueId | undefined): void;
}) {
  const t = useT();
  const ids = new Set(data.values.map((v) => v.id));
  const children = new Map<PanelValueId | undefined, PanelValue[]>();
  for (const v of data.values) {
    const parent = v.parentId !== undefined && ids.has(v.parentId) ? v.parentId : undefined;
    children.set(parent, [...(children.get(parent) ?? []), v]);
  }
  // the chosen value's ancestors start open
  const ancestors = new Set<PanelValueId>();
  for (
    let v = data.values.find((x) => x.id === chosen);
    v?.parentId !== undefined;
    v = data.values.find((x) => x.id === v!.parentId)
  )
    ancestors.add(v.parentId);
  const [open, setOpen] = useState<Set<PanelValueId>>(ancestors);

  const item = (v: PanelValue | undefined, depth: number) => {
    const kids = v ? (children.get(v.id) ?? []) : [];
    const isOpen = v ? open.has(v.id) : false;
    const selected = v ? chosen === v.id : chosen === undefined;
    return (
      <li key={v ? String(v.id) : "all"}>
        <div className="flex items-center">
          {kids.length ? (
            <button
              type="button"
              aria-label={t(isOpen ? "collapse" : "expand")}
              aria-expanded={isOpen}
              className="grid size-6 shrink-0 place-items-center text-text-muted hover:text-text"
              onClick={() => {
                const next = new Set(open);
                if (isOpen) next.delete(v!.id);
                else next.add(v!.id);
                setOpen(next);
              }}
            >
              <ChevronRight
                aria-hidden
                className={cn("size-3.5 transition-transform", isOpen && "rotate-90")}
              />
            </button>
          ) : (
            <span className="size-6 shrink-0" aria-hidden />
          )}
          <button
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(v?.id)}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-start hover:bg-surface-sunken",
              selected && "bg-surface-sunken font-medium",
            )}
          >
            <span className={cn("min-w-0 truncate", depth > 0 && "ps-2")}>{v ? v.label : t("all")}</span>
            <Count n={v?.count} />
          </button>
        </div>
        {kids.length && isOpen ? (
          <ul className="ms-3 border-s border-border ps-1">{kids.map((k) => item(k, depth + 1))}</ul>
        ) : null}
      </li>
    );
  };
  return <ul>{[item(undefined, 0), ...(children.get(undefined) ?? []).map((v) => item(v, 0))]}</ul>;
}

function Filters({
  data,
  chosen,
  onChange,
}: {
  data: PanelSectionData;
  chosen: readonly PanelValueId[];
  onChange(ids: PanelValueId[]): void;
}) {
  return (
    <ul>
      {data.values.map((v) => {
        const on = chosen.includes(v.id);
        return (
          <li key={String(v.id)}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 hover:bg-surface-sunken">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={on}
                onChange={() => onChange(on ? chosen.filter((x) => x !== v.id) : [...chosen, v.id])}
              />
              <span className="min-w-0 truncate">{v.label}</span>
              <Count n={v.count} />
            </label>
          </li>
        );
      })}
    </ul>
  );
}
