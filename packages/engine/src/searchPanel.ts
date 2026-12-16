/**
 * The search panel (P2.12.6), headless: the left sidebar a search view may declare
 * (`<searchpanel>`). Categories (`select="one"`) narrow to one value, a many2one with a parent
 * field narrowing to the value and its children (`child_of`); filters (`select="multi"`) keep
 * the checked values (`in`). Values and counts come from Odoo, as its own client asks:
 * `search_panel_select_range` (categories: the search domain and the other categories) and
 * `search_panel_select_multi_range` (filters: the categories and the other filters).
 */
import type { OdooContext } from "@novi/odoo-client";
import { Domain, type EvalContext, type PyValue } from "@novi/odoo-expr";
import type { SearchPanelSection, SearchSchema } from "@novi/odoo-meta";

import type { Rpc } from "./model/observable.js";

export type PanelValueId = number | string;

export interface PanelValue {
  id: PanelValueId;
  label: string;
  /** Records with this value in the current search (when the section counts them). */
  count?: number;
  /** Categories with a parent field: the parent value, for the tree. */
  parentId?: PanelValueId;
}

export interface PanelSectionData {
  section: SearchPanelSection;
  /** The heading: the arch's `string`, else the field's label. */
  label: string;
  values: PanelValue[];
  /** The comodel's parent field (categories shown as a tree, narrowed with `child_of`). */
  parentField: string | false;
  /** Odoo's message when the section has more values than its limit. */
  error?: string;
}

export interface SearchPanelData {
  sections: PanelSectionData[];
  /** The panel's conditions, to AND with the search's. */
  domain: PyValue[];
}

/** The chosen values per section field; absent: the action's `searchpanel_default_*`. */
export type PanelState = Record<string, PanelValueId[]>;

/** The starting choice: `searchpanel_default_<field>` keys of the action's context. */
export function defaultPanel(search: SearchSchema | undefined, context: OdooContext): PanelState {
  const out: PanelState = {};
  for (const s of search?.panel ?? []) {
    const v = context[`searchpanel_default_${s.name}`];
    if (v === undefined || v === false) continue;
    out[s.name] = (Array.isArray(v) ? v : [v]) as PanelValueId[];
  }
  return out;
}

type RawValue = { id: PanelValueId; display_name?: string; name?: string; __count?: number } & Record<
  string,
  unknown
>;

export async function loadSearchPanel(
  rpc: Rpc,
  model: string,
  search: SearchSchema,
  state: PanelState,
  searchDomain: PyValue[],
  context: OdooContext,
  evalContext: EvalContext,
): Promise<SearchPanelData> {
  const categories = search.panel.filter((s) => s.select !== "multi");
  const filters = search.panel.filter((s) => s.select === "multi");
  const parents = new Map<string, string | false>();
  const fields = search.fields;

  const categoryDomain = (except?: string): PyValue[] =>
    categories.flatMap((c) => {
      const v = state[c.name]?.[0];
      if (c.name === except || v === undefined) return [];
      const op = fields[c.name]?.type === "many2one" && parents.get(c.name) ? "child_of" : "=";
      return [[c.name, op, v] as PyValue];
    });
  const filterDomain = (except?: string): PyValue[] =>
    filters.flatMap((f) => {
      const ids = state[f.name] ?? [];
      return f.name === except || !ids.length ? [] : [[f.name, "in", ids] as PyValue];
    });

  type CatResult = { parent_field?: string | false; values?: RawValue[]; error_msg?: string };
  const fetchCategory = (c: SearchPanelSection, narrowing: PyValue[]) =>
    rpc<CatResult>(model, "search_panel_select_range", {
      kwargs: {
        field_name: c.name,
        category_domain: narrowing,
        enable_counters: !!c.enableCounters,
        expand: !!c.expand,
        filter_domain: filterDomain(),
        hierarchize: c.hierarchize !== false,
        limit: c.limit ?? 200,
        search_domain: searchDomain,
        context,
      },
    });
  // each category is narrowed by the others; whether that is `child_of` depends on a parent
  // field only Odoo's answer tells, so a category is asked again if its narrowing changed
  const asked = categories.map((c) => categoryDomain(c.name));
  const catResults = await Promise.all(categories.map((c, i) => fetchCategory(c, asked[i]!)));
  categories.forEach((c, i) => parents.set(c.name, catResults[i]?.parent_field ?? false));
  await Promise.all(
    categories.map(async (c, i) => {
      const now = categoryDomain(c.name);
      if (JSON.stringify(now) !== JSON.stringify(asked[i])) catResults[i] = await fetchCategory(c, now);
    }),
  );
  const sections: PanelSectionData[] = categories.map((c, i) => {
    const r = catResults[i]!;
    const parentField = r.parent_field ?? false;
    const raw = r.values ?? [];
    // the parent is a many2one pair, an id, or (Documents' folders) an id written as text: always
    // the id of the value it names
    const byKey = new Map(raw.map((v) => [String(v.id), v.id]));
    const parentOf = (v: RawValue): PanelValueId | undefined => {
      if (!parentField) return undefined;
      const p = v[parentField];
      const id = (Array.isArray(p) ? (p as [PanelValueId])[0] : (p as PanelValueId | undefined)) || undefined;
      return id === undefined ? undefined : (byKey.get(String(id)) ?? id);
    };
    return {
      section: c,
      label: c.string ?? fields[c.name]?.string ?? c.name,
      parentField,
      error: r.error_msg,
      values: raw.map((v) => ({
        id: v.id,
        label: String(v.display_name ?? v.name ?? v.id),
        count: typeof v.__count === "number" ? v.__count : undefined,
        parentId: parentOf(v),
      })),
    };
  });

  const comodelContext: EvalContext = { ...evalContext };
  for (const c of categories) comodelContext[c.name] = (state[c.name]?.[0] ?? false) as PyValue;
  const filterResults = await Promise.all(
    filters.map((f) =>
      rpc<{ values?: RawValue[]; error_msg?: string }>(model, "search_panel_select_multi_range", {
        kwargs: {
          field_name: f.name,
          category_domain: categoryDomain(),
          comodel_domain: f.domain ? Domain.parse(f.domain, comodelContext).toList() : [],
          enable_counters: !!f.enableCounters,
          expand: !!f.expand,
          filter_domain: filterDomain(f.name),
          group_by: f.groupby ?? false,
          limit: f.limit ?? 200,
          search_domain: searchDomain,
          context,
        },
      }),
    ),
  );
  filters.forEach((f, i) => {
    const r = filterResults[i]!;
    sections.push({
      section: f,
      label: f.string ?? fields[f.name]?.string ?? f.name,
      parentField: false,
      error: r.error_msg,
      values: (r.values ?? []).map((v) => ({
        id: v.id,
        label: String(v.display_name ?? v.name ?? v.id),
        count: typeof v.__count === "number" ? v.__count : undefined,
      })),
    });
  });
  // the panel's sections in the order the view declares them
  sections.sort((a, b) => search.panel.indexOf(a.section) - search.panel.indexOf(b.section));
  return { sections, domain: [...categoryDomain(), ...filterDomain()] };
}
