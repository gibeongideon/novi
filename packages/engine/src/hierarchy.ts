/**
 * A hierarchy view (P6.5.1, an org chart), headless: records level by level, as Odoo's client
 * shows them. The first level is the records at the top (no parent) that match the search; a
 * record unfolds into its children as the next level, one unfolded record per level. Opened for
 * a record (`hierarchy_res_id`, the employee form's org chart link), the chain from the top down
 * to it is unfolded, and so are its own children.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { EvalContext } from "@novi/odoo-expr";
import { buildSpec, type HierarchySchema, type SearchSchema } from "@novi/odoo-meta";

import type { WindowAction } from "./actions.js";
import { loadSearchedView, type ToolbarItem } from "./listView.js";
import { Observable, type Rpc } from "./model/observable.js";
import type { Favorite, SearchState } from "./search.js";
import type { SearchPanelData } from "./searchPanel.js";

export interface HierarchyNode {
  id: number;
  values: Record<string, unknown>;
  /** How many children it has (unfolds when > 0). */
  children: number;
}

export interface HierarchyLevel {
  /** The record this level unfolds (none for the top). */
  parentId?: number;
  nodes: HierarchyNode[];
}

export interface HierarchyConfig {
  model: string;
  domain: unknown[];
  context: OdooContext;
  parentField: string;
  childField?: string;
  /** The fields a box shows (the view's lines), as a web_search_read specification. */
  specification: Record<string, unknown>;
}

/** Odoo's client's page per level. */
const LIMIT = 80;

export class HierarchyTree extends Observable {
  levels: HierarchyLevel[] = [];
  loading = false;

  constructor(
    readonly rpc: Rpc,
    readonly config: HierarchyConfig,
  ) {
    super();
  }

  private get spec() {
    const { specification, parentField, childField } = this.config;
    return {
      ...specification,
      [parentField]: { fields: { display_name: {} } },
      ...(childField ? { [childField]: {} } : {}),
    };
  }

  private async read(domain: unknown[]): Promise<HierarchyNode[]> {
    const { model, context, childField, parentField } = this.config;
    const res = await this.rpc<{ records: Record<string, unknown>[] }>(model, "web_search_read", {
      kwargs: { domain, specification: this.spec, limit: LIMIT, context },
    });
    const nodes = res.records.map((r) => ({
      id: r.id as number,
      values: r,
      children: childField ? ((r[childField] as number[] | undefined)?.length ?? 0) : -1,
    }));
    if (childField) return nodes;
    // no child field named: count the children by their parent
    const ids = nodes.map((n) => n.id);
    if (!ids.length) return nodes;
    const groups = await this.rpc<{ groups: { [k: string]: unknown; __count: number }[] }>(
      model,
      "formatted_read_group",
      {
        kwargs: {
          domain: [[parentField, "in", ids]],
          groupby: [parentField],
          aggregates: ["__count"],
          context,
        },
      },
    );
    const counts = new Map(
      groups.groups.map((g) => [((g[parentField] as [number, string] | false) || [0])[0], g.__count]),
    );
    return nodes.map((n) => ({ ...n, children: counts.get(n.id) ?? 0 }));
  }

  /** The top level (or the path down to `hierarchy_res_id`, when the screen was opened for one). */
  async load(): Promise<this> {
    this.loading = true;
    this.notify();
    const { domain, parentField, context } = this.config;
    let top = await this.read([...domain, [parentField, "=", false]]);
    // a search that matches no top record: its matches are the top
    if (!top.length && domain.length) top = await this.read(domain);
    this.levels = [{ nodes: top }];
    const focus = Number(context.hierarchy_res_id);
    if (focus) await this.unfoldPathTo(focus);
    this.loading = false;
    this.notify();
    return this;
  }

  private async unfoldPathTo(id: number): Promise<void> {
    const { model, parentField, context } = this.config;
    const chain = [id];
    for (let guard = 0; guard < 50; guard++) {
      const [row] = await this.rpc<Record<string, unknown>[]>(model, "read", {
        ids: [chain[0]!],
        kwargs: { fields: [parentField], context },
      });
      const parent = (row?.[parentField] as [number, string] | false | undefined) || undefined;
      if (!parent) break;
      chain.unshift(parent[0]);
    }
    // the top is where the chain starts; the top level shows that record if the search hid it
    if (!this.levels[0]!.nodes.some((n) => n.id === chain[0])) {
      this.levels = [{ nodes: await this.read([["id", "=", chain[0]]]) }];
    }
    for (let i = 0; i < chain.length; i++) await this.unfold(i, chain[i]!, false);
  }

  /** Unfolds a record of a level: its children become the next level (deeper levels close). */
  async unfold(level: number, id: number, notify = true): Promise<void> {
    const children = await this.read([[this.config.parentField, "=", id]]);
    this.levels = [...this.levels.slice(0, level + 1), { parentId: id, nodes: children }];
    if (notify) this.notify();
  }

  /** Folds a level back: what it unfolded closes. */
  fold(level: number): void {
    this.levels = this.levels.slice(0, level + 1);
    this.notify();
  }

  /** The record a level unfolded, if any. */
  unfolded(level: number): number | undefined {
    return this.levels[level + 1]?.parentId;
  }
}

export interface HierarchyViewData {
  action: WindowAction;
  schema: HierarchySchema;
  search?: SearchSchema;
  state: SearchState;
  favorites: Favorite[];
  panel?: SearchPanelData;
  evalContext: EvalContext;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  hierarchy: HierarchyTree;
}

/** Loads an action's hierarchy view (P6.5.1) with the user's search; null when it has none. */
export async function loadHierarchyView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  requested?: SearchState,
): Promise<HierarchyViewData | null> {
  const loaded = await loadSearchedView<HierarchySchema>(rpc, action, base, "hierarchy", requested);
  if (!loaded) return null;
  const { schema } = loaded;
  const hierarchy = new HierarchyTree(rpc, {
    model: action.model,
    domain: loaded.domain,
    context: loaded.context,
    parentField: schema.parentField,
    childField: schema.childField,
    specification: buildSpec(schema, { evalContext: loaded.evalContext }),
  });
  await hierarchy.load();
  return {
    action,
    schema,
    search: loaded.search,
    state: loaded.state,
    favorites: loaded.favorites,
    panel: loaded.panel,
    evalContext: loaded.evalContext,
    toolbar: loaded.toolbar,
    hierarchy,
  };
}
