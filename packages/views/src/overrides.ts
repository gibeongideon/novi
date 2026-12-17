/**
 * L5 override registry (COMPONENT-ARCHITECTURE §2). Bespoke screens are registered, never wired
 * into renderers with `if (model === …)`. Prefer the smallest unit: a slot before a whole view.
 *
 *   registerOverride({ model: "crm.lead", view: "kanban", component: PipelineBoard, reason, owner });
 *   registerOverride({ model: "sale.order", view: "form", slot: "order_line", component: QuoteLines, reason, owner });
 *
 * Matching is most-specific-first: an override bound to an action beats a model-wide one.
 */
import type { KanbanViewData, ListViewData, OdooRecord } from "@novi/engine";
import type { PyValue } from "@novi/odoo-expr";
import type { ButtonNode, FieldNode, ViewType } from "@novi/odoo-meta";
import type { MessageKey } from "@novi/ui";
import type { ComponentType, ReactNode } from "react";

/** What a whole list/kanban override receives: the loaded view (same data as the generic one). */
export interface RecordsOverrideProps {
  data: ListViewData | KanbanViewData;
  onOpen(record: OdooRecord): void;
  onButton(record: OdooRecord, button: ButtonNode): void;
  /** Runs an Odoo action the screen got (a dashboard figure opens its records, P5.7). */
  onAction(action: Record<string, unknown>): void;
}

/** What a whole form override receives: the live record (save, buttons, modifiers all work). */
export interface FormOverrideProps {
  record: OdooRecord;
  readonly: boolean;
  onButton(button: ButtonNode): void;
  onSave(): void;
}

/**
 * What a slot override receives: the record and the arch node it replaces (one field), and
 * NOVI's own rendering of that field (`children`), for overrides that add around it.
 */
export interface SlotOverrideProps {
  record: OdooRecord;
  node: FieldNode;
  readonly: boolean;
  children?: ReactNode;
}

export interface OverrideTarget {
  model: string;
  view: ViewType;
  /** Restrict to one action (xml id like "crm.crm_lead_action_pipeline", or numeric id). */
  action?: string | number;
  /** Replace only one part of the view: a field name or a named arch node. */
  slot?: string;
}

export interface OverrideDefinition<P = unknown> extends OverrideTarget {
  component: ComponentType<P>;
  /** Why the generic renderer is not enough (UI-RULES §0.3). */
  reason: string;
  /** Person who owns this requirement (UI-RULES §0b: every requirement has a named owner). */
  owner: string;
}

export interface OverrideQuery {
  model: string;
  view: ViewType;
  action?: string | number;
}

const keyOf = (t: OverrideTarget) => `${t.model}|${t.view}|${t.action ?? "*"}|${t.slot ?? "*"}`;

export class OverrideRegistry {
  private readonly items = new Map<string, OverrideDefinition>();

  register<P>(def: OverrideDefinition<P>): this {
    if (!def.reason?.trim() || !def.owner?.trim()) {
      throw new Error(`Override for ${def.model}/${def.view} needs a reason and an owner`);
    }
    const key = keyOf(def);
    if (this.items.has(key)) throw new Error(`Override already registered for ${key}`);
    this.items.set(key, def as OverrideDefinition);
    return this;
  }

  /** Whole-view override for this model/view/action, if any. */
  view(q: OverrideQuery): OverrideDefinition | undefined {
    return this.lookup(q, undefined);
  }

  /** Slot override (e.g. one field or arch node), if any. */
  slot(q: OverrideQuery, slot: string): OverrideDefinition | undefined {
    return this.lookup(q, slot);
  }

  private lookup(q: OverrideQuery, slot: string | undefined): OverrideDefinition | undefined {
    const base = { model: q.model, view: q.view, slot };
    if (q.action !== undefined) {
      const specific = this.items.get(keyOf({ ...base, action: q.action }));
      if (specific) return specific;
    }
    return this.items.get(keyOf(base));
  }
}

export const overrideRegistry = new OverrideRegistry();

/** The whole-view override for a screen, trying the action by xml id, then by id, then the model. */
export function findViewOverride(
  model: string,
  view: ViewType,
  action: { id?: number; xmlId?: string } | undefined,
): OverrideDefinition | undefined {
  return (
    (action?.xmlId ? overrideRegistry.view({ model, view, action: action.xmlId }) : undefined) ??
    overrideRegistry.view({ model, view, action: action?.id })
  );
}

/**
 * What a header slot receives (`slot: "header"`): a strip above an action's view (P6.6.1's
 * time-off balances). `version` changes whenever the view reads its records again.
 */
export interface HeaderSlotProps {
  action: { id?: number; model: string; context: Record<string, unknown> };
  version: number;
  /** The records selected in the list (none in other views). */
  selected: readonly number[];
  onAction(action: Record<string, unknown>): void;
  onError(error: unknown): void;
}

/** The header slot registered for a screen (action by xml id, then id, then the model). */
export function findHeaderSlot(
  model: string,
  view: ViewType,
  action: { id?: number; xmlId?: string } | undefined,
): OverrideDefinition<HeaderSlotProps> | undefined {
  return ((action?.xmlId
    ? overrideRegistry.slot({ model, view, action: action.xmlId }, "header")
    : undefined) ?? overrideRegistry.slot({ model, view, action: action?.id }, "header")) as
    OverrideDefinition<HeaderSlotProps> | undefined;
}

export function registerOverride<P>(def: OverrideDefinition<P>): void {
  overrideRegistry.register(def);
}

/**
 * What a NOVI page receives (a screen Odoo has no view for, P4.6): its figures' records open in
 * Odoo's own action (xml id), as a list filtered by the domain, under a removable facet.
 */
export interface PageProps {
  /** Opens Odoo's action as a list, narrowed by the domain (a facet named `label`, none when
   * empty) and by Odoo's own search filters named in `filters`. */
  openRecords(action: string, domain: PyValue[], label: string, filters?: string[]): void;
  onError(error: unknown): void;
}

export interface PageDefinition {
  /** Its URL: `/page/<name>`. */
  name: string;
  /** Its title and sidebar entry (one of NOVI's own strings). */
  label: MessageKey;
  /** The apps (root menu xml ids) whose sidebar lists it, before Odoo's menus. */
  apps: string[];
  component: ComponentType<PageProps>;
  reason: string;
  owner: string;
}

const pages = new Map<string, PageDefinition>();

export function registerPage(def: PageDefinition): void {
  if (!def.reason?.trim() || !def.owner?.trim())
    throw new Error(`Page ${def.name} needs a reason and an owner`);
  if (pages.has(def.name)) throw new Error(`Page already registered: ${def.name}`);
  pages.set(def.name, def);
}

export const findPage = (name: string): PageDefinition | undefined => pages.get(name);

/** The pages an app's sidebar lists (by its root menu's xml id). */
export const pagesFor = (appXmlid: string): PageDefinition[] =>
  [...pages.values()].filter((p) => p.apps.includes(appXmlid));

/**
 * What NOVI's screen for an Odoo client action receives (P5.4): the action as Odoo loaded it
 * (its `context` and `params` say what to show), its evaluated context, and the error handler.
 */
export interface ClientActionProps {
  action: Record<string, unknown> & { id: number; name: string };
  context: Record<string, unknown>;
  /** Runs an Odoo action the screen got (a drill-down opens its records, P5.4.5). */
  onAction(action: Record<string, unknown>): void;
  onError(error: unknown): void;
}

export interface ClientActionDefinition {
  /** The action's `tag` ("account_report"). */
  tag: string;
  component: ComponentType<ClientActionProps>;
  reason: string;
  owner: string;
}

const clientActions = new Map<string, ClientActionDefinition>();

/** NOVI's own screen for a client action tag; without one, Odoo's screen is embedded. */
export function registerClientAction(def: ClientActionDefinition): void {
  if (!def.reason?.trim() || !def.owner?.trim())
    throw new Error(`Client action ${def.tag} needs a reason and an owner`);
  if (clientActions.has(def.tag)) throw new Error(`Client action already registered: ${def.tag}`);
  clientActions.set(def.tag, def);
}

export const findClientAction = (tag: unknown): ClientActionDefinition | undefined =>
  typeof tag === "string" ? clientActions.get(tag) : undefined;
