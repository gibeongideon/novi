/**
 * An action's list, loaded the way Odoo's own client loads it (P2.9; parameters checked against
 * the client's captured requests): `get_views` for the list and search views (with the toolbar),
 * the search view's default filters (`search_default_*` in the action context, P2.12 first
 * slice), the view's default order, 80 rows per page, count limit 10001, and grouping when the
 * action or the defaults ask for it.
 */
import type { OdooContext } from "@novi/odoo-client";
import { Domain, type EvalContext, type PyValue } from "@novi/odoo-expr";
import {
  buildSpec,
  type KanbanSchema,
  type ListSchema,
  type ModelsInfo,
  normalizeOrder,
  parseView,
  type SearchSchema,
  type ViewSchema,
} from "@novi/odoo-meta";

import type { WindowAction } from "./actions.js";
import { GroupedList, type ListConfig, RecordList } from "./model/lists.js";
import type { Rpc } from "./model/observable.js";
import { defaultState, EMPTY_SEARCH, type Favorite, searchQuery, type SearchState } from "./search.js";
import { loadSearchPanel, type SearchPanelData } from "./searchPanel.js";

/** Totalled on group rows by their aggregator (amounts only when the arch asks: currencies may differ). */
const NUMERIC = new Set(["integer", "float"]);

/** An entry of the "Action" / "Print" menus (`get_views` toolbar). */
export interface ToolbarItem {
  id: number;
  name: string;
  type?: string;
}

export interface RecordsViewData<S extends ListSchema | KanbanSchema> {
  action: WindowAction;
  schema: S;
  search?: SearchSchema;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  list: RecordList | GroupedList;
  /** User + action context and uid: what list-level expressions are evaluated with. */
  evalContext: EvalContext;
  /** The search applied (P2.12): the user's, or the action's defaults. */
  state: SearchState;
  /** The user's saved searches for this action (`ir.filters`). */
  favorites: Favorite[];
  /** The search panel's sections and values, when the search view has one (P2.12.6). */
  panel?: SearchPanelData;
}
export type ListViewData = RecordsViewData<ListSchema>;
export type KanbanViewData = RecordsViewData<KanbanSchema>;

export const LIST_LIMIT = 80;
export const COUNT_LIMIT = 10001;

/** What an action's expressions are evaluated with: the base, the active record(s), its context. */
export function actionEvalContext(context: OdooContext, base: EvalContext): EvalContext {
  return {
    ...base,
    ...Object.fromEntries(
      ["active_id", "active_ids", "active_model"]
        .filter((k) => k in context)
        .map((k) => [k, context[k] as PyValue]),
    ),
    context: context as never,
  };
}

/** The context reads are sent with: the action's, without the search defaults (as Odoo's client sends it). */
export function readContext(context: OdooContext): OdooContext {
  return Object.fromEntries(
    Object.entries(context).filter(
      ([k]) => !k.startsWith("search_default_") && !k.startsWith("searchpanel_default_"),
    ),
  );
}

/** A view's default order: its `default_order`, else its drag handle then id (as Odoo's client). */
function viewOrder(schema: ListSchema | KanbanSchema): string | undefined {
  if (schema.defaultOrder) return normalizeOrder(schema.defaultOrder);
  const nodes =
    schema.viewType === "list"
      ? schema.columns
      : [...schema.card.main, ...schema.card.aside, ...schema.card.footer];
  const handle =
    (schema.viewType === "kanban" ? schema.handle : undefined) ??
    (nodes.find((n) => n.type === "field" && n.widget === "handle") as { name: string } | undefined)?.name;
  return handle ? normalizeOrder(`${handle}, id`) : undefined;
}

/** A domain as Odoo's client sends it: no filter at all is `[]`, not the TRUE leaf. */
function noFilter(d: Domain): PyValue[] {
  return d.isTrue() ? [] : d.toList();
}

/** `group_by` in a context: a field, a list of fields, or nothing. */
export function contextGroupBy(context: OdooContext): string[] {
  const g = context.group_by;
  return typeof g === "string" && g
    ? [g]
    : Array.isArray(g)
      ? g.filter((x): x is string => typeof x === "string")
      : [];
}

/** Loads an action's list view and builds its (grouped) list; null when the action has no list view. */
export function loadListView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  state?: SearchState,
): Promise<ListViewData | null> {
  return loadRecordsView(rpc, action, base, "list", state) as Promise<ListViewData | null>;
}

/**
 * Loads an action's kanban view (P2.11): the same list, grouped by the view's `default_group_by`
 * unless the search asks otherwise, with every column opened at once (`auto_unfold`), empty
 * columns kept (`read_group_expand`) and the progress bar's sum per column, as Odoo's client.
 */
export function loadKanbanView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  state?: SearchState,
): Promise<KanbanViewData | null> {
  return loadRecordsView(rpc, action, base, "kanban", state) as Promise<KanbanViewData | null>;
}

/**
 * What every searchable view shares (list, kanban, pivot, graph): its arch and the search view,
 * the user's search (or the action's defaults, or the default favourite), the search panel, and
 * the resulting domain and context — loaded the way Odoo's client loads them.
 */
export async function loadSearchedView<S extends ViewSchema>(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  viewType: string,
  requested?: SearchState,
) {
  // a list the action doesn't name is the model's default one (a pivot's drill-down, as Odoo)
  const view =
    action.views.find(([, type]) => type === viewType) ??
    (viewType === "list" ? ([false, "list"] as const) : undefined);
  if (!view) return null;
  const views = await rpc<{
    views: Record<string, { arch: string; toolbar?: ListViewData["toolbar"]; filters?: Favorite[] }>;
    models: ModelsInfo;
  }>(action.model, "get_views", {
    kwargs: {
      views: [
        [view[0], viewType],
        [action.searchViewId, "search"],
      ],
      options: { action_id: action.id ?? false, toolbar: true, load_filters: true },
      context: action.context,
    },
  });
  const schema = parseView({
    arch: views.views[viewType]!.arch,
    model: action.model,
    models: views.models,
  }) as S;
  const search = views.views.search
    ? (parseView({
        arch: views.views.search.arch,
        model: action.model,
        models: views.models,
      }) as SearchSchema)
    : undefined;
  const evalContext = actionEvalContext(action.context, base);
  const favorites = views.views.search?.filters ?? [];
  // the user's search (from the URL), else the action's defaults, else the default favourite
  const hasDefaults = Object.keys(action.context).some((k) => k.startsWith("search_default_"));
  const fallback = favorites.find((f) => f.is_default);
  const state =
    requested ??
    (!hasDefaults && fallback
      ? { ...EMPTY_SEARCH, favorite: fallback.id }
      : defaultState(search, action.context));
  const query = searchQuery(search, state, evalContext, favorites);
  const context = { ...readContext(action.context), ...query.context };
  // the search panel narrows what the search found (its values are counted within the search)
  const searchDomain = noFilter(Domain.and([action.domain, query.domain]));
  // shown on the views it names, list and kanban by default (Odoo's client)
  const panel =
    search?.panel.length && (search.panelViews ?? ["kanban", "list"]).includes(viewType)
      ? await loadSearchPanel(
          rpc,
          action.model,
          search,
          state.panel ?? {},
          searchDomain,
          context,
          evalContext,
        )
      : undefined;
  const toolbar = views.views[viewType]!.toolbar;
  return {
    models: views.models,
    modelFields: views.models[action.model]?.fields ?? {},
    schema,
    search,
    state,
    query,
    favorites,
    panel,
    evalContext,
    context,
    domain: noFilter(Domain.and([searchDomain, panel?.domain ?? []])),
    toolbar: { action: toolbar?.action ?? [], print: toolbar?.print ?? [] },
  };
}

async function loadRecordsView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  viewType: "list" | "kanban",
  requested?: SearchState,
): Promise<RecordsViewData<ListSchema | KanbanSchema> | null> {
  const loaded = await loadSearchedView<ListSchema | KanbanSchema>(rpc, action, base, viewType, requested);
  if (!loaded) return null;
  const { schema, search, state, query, favorites, panel, evalContext, context, modelFields, toolbar } =
    loaded;
  const config: ListConfig = {
    model: action.model,
    models: loaded.models,
    spec: buildSpec(schema, { evalContext }),
    schema,
    domain: loaded.domain,
    context,
    evalContext,
    order: viewOrder(schema),
    limit: action.limit ?? ("limit" in schema ? schema.limit : undefined) ?? LIST_LIMIT,
    countLimit: COUNT_LIMIT,
  };
  // the user's search decides the grouping; without one, the action's context may group too
  let groupBy = (requested ? [...query.groupBy] : [...contextGroupBy(action.context), ...query.groupBy]).map(
    (g) => withGranularity(g, modelFields),
  );
  let list: RecordList | GroupedList;
  if (schema.viewType === "kanban") {
    // a kanban is grouped by its default unless the search groups it; one level of columns
    if (!groupBy.length && schema.defaultGroupBy) groupBy = [schema.defaultGroupBy];
    groupBy = groupBy.slice(0, 1);
    list = groupBy.length
      ? new GroupedList(rpc, {
          ...config,
          limit: undefined,
          context: { ...context, read_group_expand: true },
          groupBy,
          aggregates: kanbanAggregates(schema),
          autoUnfold: true,
          unfoldLimit: LIST_LIMIT,
          progressbar: schema.progressbar,
        })
      : new RecordList(rpc, config);
  } else {
    // a list's own default grouping (`default_group_by`) when nothing else groups it
    if (!groupBy.length && !requested && schema.defaultGroupBy)
      groupBy = schema.defaultGroupBy.split(",").map((g) => withGranularity(g.trim(), modelFields));
    // group rows total the columns the arch asks to (`sum`/`avg`) and, as Odoo's client does, every
    // numeric column whose field has an aggregator; only stored fields can be totalled by Odoo's database
    const aggregates = schema.columns.flatMap((c) => {
      if (c.type !== "field") return [];
      const f = modelFields[c.name] as { aggregator?: string; store?: boolean; type?: string } | undefined;
      if (!f || f.store === false) return [];
      if (c.sum || c.avg) return [`${c.name}:${c.sum ? "sum" : "avg"}`];
      return f.aggregator && NUMERIC.has(f.type ?? "") ? [`${c.name}:${f.aggregator}`] : [];
    });
    list = groupBy.length
      ? new GroupedList(rpc, { ...config, groupBy, aggregates })
      : new RecordList(rpc, config);
  }
  await list.load();
  return {
    action,
    schema,
    search,
    toolbar,
    list,
    evalContext,
    state,
    favorites,
    panel,
  };
}

/** Grouping by a date needs a granularity; Odoo's client uses the month by default. */
export function withGranularity(groupBy: string, fields: Record<string, { type: string }>): string {
  const [name] = groupBy.split(":");
  const type = fields[name!]?.type;
  return !groupBy.includes(":") && (type === "date" || type === "datetime") ? `${groupBy}:month` : groupBy;
}

/**
 * A kanban column's figures: the progress bar's sum, and for an amount its currencies and the sum
 * in the company currency, as Odoo 20's client asks.
 */
function kanbanAggregates(schema: KanbanSchema): string[] {
  const sum = schema.progressbar?.sumField;
  if (!sum) return [];
  const currency = schema.fields[sum]?.currency_field;
  return typeof currency === "string" && schema.fields[sum]?.type === "monetary"
    ? [`${sum}:sum`, `${currency}:array_agg_distinct`, `${sum}:sum_currency`]
    : [`${sum}:sum`];
}
