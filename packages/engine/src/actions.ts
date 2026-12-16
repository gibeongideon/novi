/**
 * ActionManager (P2.8): turns any Odoo action into a plain descriptor the shell knows how to show,
 * and runs buttons. Headless: no React, no router.
 *   window       ir.actions.act_window: open a view (current, dialog, fullscreen), domain/context evaluated
 *   url          ir.actions.act_url: open a link (new tab / same tab)
 *   report       ir.actions.report: a PDF/HTML/text URL to preview or download
 *   client       ir.actions.client: NOVI's own screen for the tag, else Odoo's screen embedded
 *   notification Odoo's `display_notification` client action, with the action to run after
 *   reload       Odoo's `soft_reload` (the screen), `reload` / `reload_context` (`full`: the app)
 *   close        ir.actions.act_window_close: close the dialog, reload what opened it
 *   none         nothing to do (a button returned False)
 * Server actions run on the server; whatever they return is resolved in turn.
 */
import {
  AccessDenied,
  AccessError,
  MissingError,
  NetworkError,
  type OdooContext,
  OdooError,
  RedirectWarning,
  SessionExpiredError,
  UserError,
  ValidationError,
} from "@novi/odoo-client";
import { Domain, type EvalContext, evaluate, ExprError, type PyValue } from "@novi/odoo-expr";
import type { ButtonNode } from "@novi/odoo-meta";

import type { OdooRecord } from "./model/record.js";

export type RawAction = Record<string, unknown> & { type?: string; id?: number };

export interface WindowAction {
  id?: number;
  /** The action's xml id (`sale.action_orders`), when it has one: overrides may target it. */
  xmlId?: string;
  name: string;
  model: string;
  /** Open this record (form) instead of a list. */
  resId?: number;
  views: [number | false, string][];
  /** The action's search view (filters, group-bys, defaults). */
  searchViewId: number | false;
  /** First view type to show. */
  viewType: string;
  domain: PyValue[];
  context: OdooContext;
  /** current: the main area; new: a dialog (wizards); fullscreen/main: the main area without the dialog stack. */
  target: "current" | "new" | "fullscreen" | "main";
  limit?: number;
  /** An action without an id (a button's or a menu's dict): its key in the tab's stash, for the URL. */
  ref?: string;
}

export type ActionDescriptor =
  | { kind: "window"; action: WindowAction }
  | { kind: "url"; url: string; target: "new" | "self" | "download" }
  | {
      kind: "report";
      /** Odoo's report URL (`/report/pdf/<name>/<ids>`, or with `options` and `context`). */
      url: string;
      reportType: string;
      name: string;
      /** The user's context (language, companies) the report is rendered with. */
      context: OdooContext;
    }
  | {
      kind: "client";
      tag: string;
      params: Record<string, unknown>;
      /** Where its screen opens: its id, or a stash key when Odoo gave it params (P5.4.5). */
      ref?: number | string;
      fallbackUrl?: string;
    }
  | {
      kind: "notification";
      title?: string;
      message: string;
      type: string;
      sticky: boolean;
      next?: ActionDescriptor;
    }
  | { kind: "reload"; full?: boolean }
  | { kind: "close"; infos?: unknown }
  | { kind: "none" };

/** What the manager needs from the transport (the engine's session transport implements it). */
export interface ActionTransport {
  loadAction<T = RawAction>(actionId: number | string, context?: OdooContext): Promise<T>;
  runAction<T = unknown>(actionId: number | string, context?: OdooContext): Promise<T>;
  callButton<T = unknown>(model: string, method: string, ids: number[], context?: OdooContext): Promise<T>;
}

export interface ResolveOptions {
  /** The record the action is run from (Odoo's active_id / active_ids / active_model). */
  activeModel?: string;
  activeIds?: number[];
  /** Extra context (a button's context, evaluated). */
  context?: OdooContext;
}

const STASH = "novi:action:";
const stash = new Map<string, RawAction>();

/** A stashed action's key (`~…`), as it appears in the URL. */
export const isStashed = (ref: unknown): ref is string => typeof ref === "string" && ref.startsWith("~");

/**
 * Keeps an action that exists only in the browser (no id) for this tab, as Odoo's client keeps it
 * in sessionStorage, so its screen has a URL that survives a reload. Returns its key.
 */
export function stashAction(raw: RawAction): string {
  const json = JSON.stringify(raw);
  let h = 0;
  for (let i = 0; i < json.length; i++) h = (Math.imul(31, h) + json.charCodeAt(i)) | 0;
  const key = `~${(h >>> 0).toString(36)}`;
  stash.set(key, raw);
  try {
    globalThis.sessionStorage?.setItem(STASH + key, json);
  } catch {
    // storage full or blocked: this page still works, a reload won't
  }
  return key;
}

/** Loads an action by id, xmlid or stash key: the one place NOVI reads an action's definition. */
export async function loadRawAction<T = RawAction>(
  transport: Pick<ActionTransport, "loadAction">,
  ref: number | string,
  context?: OdooContext,
): Promise<T> {
  if (!isStashed(ref)) return transport.loadAction<T>(ref, context);
  let raw = stash.get(ref);
  if (!raw) {
    const json = globalThis.sessionStorage?.getItem(STASH + ref);
    raw = json ? (JSON.parse(json) as RawAction) : undefined;
  }
  // opened in another tab or session: like a deleted action
  if (!raw) throw new MissingError("This screen was opened elsewhere. Open it again from its menu.");
  return raw as T;
}

/** Client action tags that only open a window action (with the extra context Odoo's client adds). */
const FORWARDING_TAGS: Record<string, { action: string; context: OdooContext }> = {
  document_action_preference: {
    action: "documents.document_action",
    context: { skip_res_field_check: true },
  },
};

export class ActionManager {
  constructor(
    private readonly transport: ActionTransport,
    /** User context + uid + companies (engine `baseEvalContext`). */
    private readonly base: () => EvalContext,
  ) {}

  private contextFor(opts: ResolveOptions): OdooContext {
    const user = (this.base().context ?? {}) as OdooContext;
    const active: OdooContext = opts.activeIds?.length
      ? { active_id: opts.activeIds[0], active_ids: opts.activeIds, active_model: opts.activeModel }
      : {};
    return { ...user, ...active, ...opts.context };
  }

  /** Any action: an id or xmlid (loaded), an action dict (from a button or a server action), or False. */
  async resolve(
    action: number | string | RawAction | boolean | null | undefined,
    opts: ResolveOptions = {},
  ): Promise<ActionDescriptor> {
    if (action === false || action === null || action === undefined || action === true)
      return { kind: "none" };
    const context = this.contextFor(opts);
    const raw = typeof action === "object" ? action : await loadRawAction(this.transport, action, context);
    switch (raw.type) {
      case "ir.actions.act_window": {
        const w = this.windowAction(raw, context);
        if (isStashed(action)) w.ref = action;
        // an action a method returned carries its own domain and context (a dashboard's "late"
        // invoices): kept as it came, even when it has an id (reloading it by id would lose them)
        else if (typeof action === "object" && w.target !== "new")
          w.ref = stashAction({ ...raw, domain: w.domain, context: w.context });
        return { kind: "window", action: w };
      }
      case "ir.actions.server": {
        const next = await this.transport.runAction<RawAction | false>(raw.id!, {
          ...context,
          ...asContext(raw.context, this.evalContext(context)),
        });
        return this.resolve(next, opts);
      }
      case "ir.actions.report":
        return this.report(raw, context);
      case "ir.actions.act_url": {
        const target = raw.target === "self" ? "self" : raw.target === "download" ? "download" : "new";
        return { kind: "url", url: String(raw.url), target };
      }
      case "ir.actions.client":
        return this.client(raw, opts);
      case "ir.actions.act_window_close":
        return { kind: "close", infos: raw.infos };
      default:
        throw new Error(`Unknown action type ${String(raw.type)}`);
    }
  }

  /**
   * Runs a button of a view on a record (P2.8.7): saves the record first (as Odoo does), then calls
   * the model method (`type="object"`) or resolves the action (`type="action"`), with the button's
   * context evaluated on the record. The record is reloaded unless a new screen opens. Asking for
   * confirmation (`button.confirm`) is the screen's job before calling this.
   */
  /** The signed-in user's preferences: Odoo's own form (`res.users.action_get`), as a dialog (P2.10.9). */
  async preferences(): Promise<ActionDescriptor> {
    const uid = Number(this.base().uid) || 0;
    const raw = await this.transport.callButton<RawAction>(
      "res.users",
      "action_get",
      [uid],
      this.contextFor({}),
    );
    return this.resolve({ ...raw, res_id: uid });
  }

  async executeButton(record: OdooRecord, button: ButtonNode): Promise<ActionDescriptor> {
    if (button.special === "cancel") return { kind: "close" };
    if (!(await record.save())) throw new InvalidRecordError(record.invalidFields());
    if (button.special === "save") return { kind: "close" };
    const ctx = button.context ? asContext(button.context, record.evalContext()) : {};
    const result = await this.runButton(
      record.config.model,
      [record.id!],
      button,
      ctx,
      record.config.context,
    );
    if (result.kind !== "window" || result.action.target === "new") await record.reload();
    return result;
  }

  /**
   * A list header button (P5.8.1): Odoo runs it on the selected records — the button's method
   * on all their ids at once, or its action with them as the active records.
   */
  executeSelectionButton(model: string, ids: number[], button: ButtonNode, context: OdooContext = {}) {
    const ctx = button.context ? asContext(button.context, { ...this.base(), context } as EvalContext) : {};
    return this.runButton(model, ids, button, ctx, context);
  }

  private async runButton(
    model: string,
    ids: number[],
    button: ButtonNode,
    /** The button's own context: the method gets it, and so does the action it opens. */
    ctx: OdooContext,
    /** The screen's context: the method's only. */
    screen: OdooContext = {},
  ): Promise<ActionDescriptor> {
    const opts = { activeModel: model, activeIds: ids, context: ctx };
    if (button.kind === "object" && button.name) {
      const raw = await this.transport.callButton<RawAction | false>(model, button.name, ids, {
        ...this.contextFor({}),
        ...screen,
        ...ctx,
      });
      return this.resolve(raw, opts);
    }
    if (button.kind === "action" && button.name)
      return this.resolve(/^\d+$/.test(button.name) ? Number(button.name) : button.name, opts);
    return { kind: "none" };
  }

  /**
   * Runs a method of a record for a widget (Odoo's own widgets call some, with named arguments):
   * saved first like a button, then the action Odoo returns, if any.
   */
  async callMethod(
    record: OdooRecord,
    method: string,
    kwargs: Record<string, unknown> = {},
  ): Promise<ActionDescriptor> {
    if (!(await record.save())) throw new InvalidRecordError(record.invalidFields());
    const raw = await record.rpc<RawAction | false | null>(record.config.model, method, {
      ids: [record.id!],
      kwargs: { ...kwargs, context: { ...this.contextFor({}), ...record.config.context } },
    });
    const opts = { activeModel: record.config.model, activeIds: [record.id!] };
    return raw && typeof raw === "object" && "type" in raw ? this.resolve(raw, opts) : { kind: "none" };
  }

  private evalContext(context: OdooContext): EvalContext {
    const active = Object.fromEntries(
      ["active_id", "active_ids", "active_model"].filter((k) => k in context).map((k) => [k, context[k]]),
    );
    return { ...this.base(), ...active, context: context as never } as EvalContext;
  }

  /**
   * An action opened without the record it is meant for: its domain or context reads a name
   * nobody gave (`active_id`…). Odoo's own client can't open it either; NOVI says why.
   */
  private windowAction(raw: RawAction, context: OdooContext): WindowAction {
    try {
      return this.buildWindowAction(raw, context);
    } catch (e) {
      const missing =
        e instanceof ExprError ? /name '([^']+)' is not defined/.exec(e.message)?.[1] : undefined;
      if (missing) throw new NeedsRecordError(String(raw.name ?? ""), missing);
      throw e;
    }
  }

  private buildWindowAction(raw: RawAction, context: OdooContext): WindowAction {
    const ctx = { ...context, ...asContext(raw.context, this.evalContext(context)) };
    const evalCtx = this.evalContext(ctx);
    const views = ((raw.views as [number | false, string][] | undefined) ?? []).filter(
      ([, t]) => t !== "search",
    );
    const resId = typeof raw.res_id === "number" && raw.res_id ? raw.res_id : undefined;
    const viewType = resId ? "form" : (views[0]?.[1] ?? "list");
    const target =
      raw.target === "new" || raw.target === "fullscreen" || raw.target === "main" ? raw.target : "current";
    return {
      id: typeof raw.id === "number" ? raw.id : undefined,
      xmlId: typeof raw.xml_id === "string" && raw.xml_id ? raw.xml_id : undefined,
      name: String(raw.name ?? ""),
      model: String(raw.res_model),
      resId,
      views: views.length ? views : [[false, viewType]],
      searchViewId: Array.isArray(raw.search_view_id)
        ? (raw.search_view_id[0] as number)
        : typeof raw.search_view_id === "number"
          ? raw.search_view_id
          : false,
      viewType,
      domain: Domain.parse(
        ((raw.domain as string | PyValue[] | false) || []) as string | PyValue[],
        evalCtx,
      ).toList(),
      context: ctx,
      target,
      limit: typeof raw.limit === "number" ? raw.limit : undefined,
    };
  }

  /** The report's URL, built as Odoo's client builds it (`getReportUrl`). */
  private report(raw: RawAction, context: OdooContext): ActionDescriptor {
    const reportType = String(raw.report_type ?? "qweb-pdf");
    const name = String(raw.report_name);
    const kind = reportType === "qweb-html" ? "html" : reportType === "qweb-text" ? "text" : "pdf";
    const actionContext = { ...context, ...((raw.context as OdooContext | undefined) ?? {}) };
    const q = (v: unknown) => encodeURIComponent(JSON.stringify(v));
    let url = `/report/${kind}/${name}`;
    if (raw.data && JSON.stringify(raw.data) !== "{}")
      // a wizard's options: the records come with the context
      url += `?options=${q(raw.data)}&context=${q(actionContext)}`;
    else {
      const ids = (actionContext.active_ids ?? []) as number[];
      if (ids.length) url += `/${ids.join(",")}`;
      if (kind === "html") url += `?context=${q(context)}`;
    }
    return { kind: "report", url, reportType, name: String(raw.name ?? name), context };
  }

  private async client(raw: RawAction, opts: ResolveOptions): Promise<ActionDescriptor> {
    const tag = String(raw.tag);
    const params = (raw.params as Record<string, unknown> | undefined) ?? {};
    if (tag === "display_notification") {
      return {
        kind: "notification",
        title: params.title as string | undefined,
        message: String(params.message ?? ""),
        type: String(params.type ?? "info"),
        sticky: !!params.sticky,
        next: params.next ? await this.resolve(params.next as RawAction, opts) : undefined,
      };
    }
    if (tag === "soft_reload") return { kind: "reload" };
    // a client action that only forwards to a window action with the caller's domain and context
    // (Odoo's client does the same in JavaScript): an employee's Documents button
    const forward = FORWARDING_TAGS[tag];
    if (forward) {
      const next = await loadRawAction(this.transport, forward.action, this.contextFor(opts));
      return this.resolve(
        {
          ...next,
          context: { ...asContext(raw.context, this.evalContext(this.contextFor(opts))), ...forward.context },
          ...(raw.domain ? { domain: raw.domain } : {}),
        },
        opts,
      );
    }
    // the user's language or companies changed: the whole app starts again (Odoo's client too)
    if (tag === "reload" || tag === "reload_context") return { kind: "reload", full: true };
    // opened from a record (a product's Forecasted button): its screen gets the record in its
    // context, as Odoo's client gives it
    const active = opts.activeIds?.length
      ? { active_id: opts.activeIds[0], active_ids: opts.activeIds, active_model: opts.activeModel }
      : undefined;
    const kept = active
      ? { ...raw, context: { ...asContext(raw.context, this.evalContext(this.contextFor(opts))), ...active } }
      : raw;
    return {
      kind: "client",
      tag,
      params,
      // params are the screen's state (a report's options), the record its subject: kept with the
      // action, as Odoo's client does
      ref:
        Object.keys(params).length || active
          ? stashAction(kept)
          : typeof raw.id === "number"
            ? raw.id
            : undefined,
      fallbackUrl: typeof raw.id === "number" ? `/odoo/action-${raw.id}` : undefined,
    };
  }
}

/** A button couldn't run because the record isn't valid yet (required values missing). */
/** An action that opens from a record (its domain reads `active_id`…), opened without one. */
export class NeedsRecordError extends Error {
  constructor(
    readonly action: string,
    readonly missing: string,
  ) {
    super(`"${action}" opens from a record (it needs ${missing})`);
    this.name = "NeedsRecordError";
  }
}

export class InvalidRecordError extends Error {
  constructor(readonly fields: string[]) {
    super(`Required values missing: ${fields.join(", ")}`);
    this.name = "InvalidRecordError";
  }
}

/** A context as Odoo writes it (Python dict text or a dict), evaluated; {} when it can't be. */
export function asContext(value: unknown, ctx: EvalContext = {}): OdooContext {
  if (value && typeof value === "object") return value as OdooContext;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const v = evaluate(value, ctx);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as OdooContext) : {};
  } catch {
    return {};
  }
}

/** What the error dialog shows for an error raised by a user action (P2.8.9). */
export interface ErrorInfo {
  /** Picks the dialog's title (translated by the UI). */
  kind:
    "user" | "validation" | "access" | "missing" | "invalid" | "context" | "session" | "network" | "internal";
  /** Odoo's own message, as sent (already in the user's language). */
  message: string;
  /** RedirectWarning: the button that opens Odoo's suggested action. */
  redirect?: { action: unknown; buttonText?: string; context?: OdooContext };
  /** Server traceback, for "technical details" on internal errors. */
  debug?: string;
}

export function describeError(err: unknown): ErrorInfo {
  if (err instanceof InvalidRecordError) return { kind: "invalid", message: err.fields.join(", ") };
  if (err instanceof NeedsRecordError) return { kind: "context", message: err.action };
  if (err instanceof RedirectWarning)
    return {
      kind: "user",
      message: err.message,
      redirect: { action: err.action, buttonText: err.buttonText, context: err.additionalContext },
    };
  if (err instanceof ValidationError) return { kind: "validation", message: err.message };
  if (err instanceof AccessError || err instanceof AccessDenied)
    return { kind: "access", message: err.message };
  if (err instanceof MissingError) return { kind: "missing", message: err.message };
  if (err instanceof UserError) return { kind: "user", message: err.message };
  if (err instanceof SessionExpiredError) return { kind: "session", message: err.message };
  if (err instanceof NetworkError) return { kind: "network", message: err.message };
  if (err instanceof OdooError) return { kind: "internal", message: err.message, debug: err.debug };
  return { kind: "internal", message: err instanceof Error ? err.message : String(err) };
}

/** One step of the action stack (breadcrumbs, P2.8.8): an action, optionally one of its records. */
export interface StackEntry {
  action: number | string;
  resId?: number | "new";
}

/** `[{action: 12, resId: 42}, {action: 30}]` → `/action/12/42/action/30` (restorable on reload). */
export function encodeStack(entries: StackEntry[]): string {
  return entries
    .map(
      (e) => `/action/${encodeURIComponent(String(e.action))}${e.resId !== undefined ? `/${e.resId}` : ""}`,
    )
    .join("");
}

/** The inverse of `encodeStack`; unknown segments are ignored. */
export function decodeStack(path: string): StackEntry[] {
  const parts = path.split("/").filter(Boolean);
  const out: StackEntry[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== "action" || parts[i + 1] === undefined) continue;
    const raw = decodeURIComponent(parts[++i]!);
    const entry: StackEntry = { action: /^\d+$/.test(raw) ? Number(raw) : raw };
    const next = parts[i + 1];
    if (next === "new" || (next && /^\d+$/.test(next))) {
      entry.resId = next === "new" ? "new" : Number(next);
      i++;
    }
    out.push(entry);
  }
  return out;
}
