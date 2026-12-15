/**
 * The activity view (P3.4), headless: the model's records that have activities against the activity
 * types, read as Odoo 20's client reads them — Odoo's own `get_activity_data` (types, records in
 * urgency order, each cell's activities with their state and date) beside one `web_search_read` of
 * the same records for their names and the pager. Planning and editing an activity use Odoo's own
 * forms (the schedule wizard, the activity form) as dialogs; marking done and cancelling are calls.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { EvalContext, PyValue } from "@novi/odoo-expr";
import type { ActivitySchema, SearchSchema } from "@novi/odoo-meta";

import type { RawAction, WindowAction } from "./actions.js";
import { loadSearchedView, type ToolbarItem } from "./listView.js";
import { Observable, type Rpc } from "./model/observable.js";
import type { Favorite, SearchState } from "./search.js";
import type { SearchPanelData } from "./searchPanel.js";

/** Odoo's states, most urgent first. */
export type ActivityState = "overdue" | "today" | "planned" | "done";

export interface ActivityType {
  id: number;
  name: string;
}

/** The activities of one record of one type, as Odoo sums them up. */
export interface ActivityCell {
  ids: number[];
  /** The most urgent state among them. */
  state: ActivityState;
  countByState: Partial<Record<ActivityState, number>>;
  /** The oldest deadline of those still to do, else the last done date ("YYYY-MM-DD"). */
  date: string | null;
  summaries: string[];
}

/** One activity, as listed in a cell. */
export interface ActivityItem {
  id: number;
  summary: string;
  /** HTML (Odoo's note). */
  note: string;
  deadline: string;
  state: ActivityState;
  user?: string;
  type?: string;
  canWrite: boolean;
}

export interface ActivityConfig {
  model: string;
  domain: PyValue[];
  context: OdooContext;
  limit: number;
}

interface ActivityData {
  activity_types: { id: number; name: string }[];
  activity_res_ids: number[];
  grouped_activities: Record<
    string,
    Record<
      string,
      {
        ids: number[];
        state: ActivityState;
        count_by_state: Partial<Record<ActivityState, number>>;
        reporting_date: string | null;
        summaries?: string[];
      }
    >
  >;
}

const name = (v: unknown) => (Array.isArray(v) ? String(v[1] ?? "") : undefined);

export class ActivityMatrix extends Observable {
  types: ActivityType[] = [];
  /** The records, most urgent first: id and name. */
  rows: { id: number; name: string }[] = [];
  /** Records matching the search (the pager's total). */
  length = 0;
  offset = 0;
  loading = false;
  private grouped: ActivityData["grouped_activities"] = {};

  constructor(
    readonly rpc: Rpc,
    readonly config: ActivityConfig,
  ) {
    super();
  }

  get limit(): number {
    return this.config.limit;
  }

  async load(): Promise<this> {
    this.loading = true;
    this.notify();
    const { model, context, limit } = this.config;
    // only records with an activity, done (archived) or not, as Odoo's client asks
    const domain = [...this.config.domain, ["activity_ids.active", "in", [true, false]]];
    const [data, records] = await Promise.all([
      this.rpc<ActivityData>("mail.activity", "get_activity_data", {
        kwargs: { res_model: model, domain, limit, offset: this.offset, fetch_done: false, context },
      }),
      this.rpc<{ records: { id: number; display_name: string }[]; length: number }>(
        model,
        "web_search_read",
        {
          kwargs: { domain, specification: { display_name: {} }, offset: this.offset, limit, context },
        },
      ),
    ]);
    const names = new Map(records.records.map((r) => [r.id, r.display_name]));
    this.types = data.activity_types.map(({ id, name }) => ({ id, name }));
    this.grouped = data.grouped_activities;
    this.rows = data.activity_res_ids
      .filter((id) => names.has(id))
      .map((id) => ({ id, name: names.get(id)! }));
    this.length = records.length;
    this.loading = false;
    this.notify();
    return this;
  }

  cell(resId: number, typeId: number): ActivityCell | undefined {
    const c = this.grouped[resId]?.[typeId];
    if (!c) return undefined;
    return {
      ids: c.ids,
      state: c.state,
      countByState: c.count_by_state,
      date: c.reporting_date,
      summaries: c.summaries ?? [],
    };
  }

  /** The activities of a cell, as the user reads them before acting on one. */
  async activities(cell: ActivityCell): Promise<ActivityItem[]> {
    const read = await this.rpc<Record<string, unknown>[]>("mail.activity", "web_read", {
      ids: cell.ids,
      kwargs: {
        specification: {
          summary: {},
          note: {},
          date_deadline: {},
          state: {},
          can_write: {},
          user_id: { fields: { display_name: {} } },
          activity_type_id: { fields: { display_name: {} } },
        },
        context: { ...this.config.context, active_test: false },
      },
    });
    const label = (v: unknown) =>
      v && typeof v === "object" ? String((v as { display_name?: string }).display_name ?? "") : name(v);
    return read.map((a) => ({
      id: Number(a.id),
      summary: String(a.summary || ""),
      note: String(a.note || ""),
      deadline: String(a.date_deadline || ""),
      state: (a.state || "done") as ActivityState,
      user: label(a.user_id) || undefined,
      type: label(a.activity_type_id) || undefined,
      canWrite: a.can_write !== false,
    }));
  }

  /** Marks an activity done, with what came of it (Odoo posts it on the record), and reloads. */
  async markDone(id: number, feedback?: string): Promise<this> {
    await markActivityDone(this.rpc, id, feedback, this.config.context);
    return this.load();
  }

  /** Cancels (deletes) an activity, and reloads. */
  async cancel(id: number): Promise<this> {
    await cancelActivity(this.rpc, id, this.config.context);
    return this.load();
  }

  /** Odoo's schedule wizard for a record (a type preselected), opened as a dialog. */
  scheduleAction(resId: number, typeId?: number): RawAction {
    return scheduleActivityAction(this.config.model, resId, typeId);
  }

  /** Odoo's activity form for one activity, opened as a dialog. */
  editAction(id: number): RawAction {
    return editActivityAction(id);
  }

  async page(offset: number): Promise<this> {
    this.offset = Math.max(0, offset);
    return this.load();
  }
}

export interface ActivityViewData {
  action: WindowAction;
  schema: ActivitySchema;
  search?: SearchSchema;
  state: SearchState;
  favorites: Favorite[];
  panel?: SearchPanelData;
  evalContext: EvalContext;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  activity: ActivityMatrix;
}

/** Loads an action's activity view (P3.4) with the user's search; null when the action has none. */
export async function loadActivityView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  requested?: SearchState,
): Promise<ActivityViewData | null> {
  const loaded = await loadSearchedView<ActivitySchema>(rpc, action, base, "activity", requested);
  if (!loaded) return null;
  const activity = new ActivityMatrix(rpc, {
    model: action.model,
    domain: loaded.domain,
    context: loaded.context,
    limit: 100, // Odoo's client's page
  });
  await activity.load();
  return {
    action,
    schema: loaded.schema,
    search: loaded.search,
    state: loaded.state,
    favorites: loaded.favorites,
    panel: loaded.panel,
    evalContext: loaded.evalContext,
    toolbar: loaded.toolbar,
    activity,
  };
}

/** One line of the "My activities" menu (P3.4.3): a model (or Odoo's special group) with its counts. */
export interface ActivityGroup {
  /** Odoo's group: an activity model, "Other activities" (`mail.activity`) or today's meetings. */
  type: string;
  name: string;
  model: string;
  domain: PyValue[];
  viewType: string;
  overdue: number;
  today: number;
  planned: number;
  activityIds: number[];
}

export interface MyActivities {
  /** The user's activities to do (Odoo's counter: overdue and today, plus today's meetings). */
  counter: number;
  groups: ActivityGroup[];
}

/** The filters a group opens with, as Odoo's activity menu names them. */
export type ActivityFilter = "all" | "overdue" | "today" | "upcoming_all";

type Route = <T>(path: string, params: Record<string, unknown>) => Promise<T>;

/** The user's activities by model, from Odoo's own `/mail/store` (what its activity menu reads). */
export async function loadMyActivities(route: Route): Promise<MyActivities> {
  const { Store: s } = await route<{ Store: Record<string, unknown> }>("/mail/store", {
    fetch_params: ["systray_get_activities"],
  });
  const groups = ((s.activity_groups as Record<string, unknown>[] | undefined) ?? []).map((g) => ({
    type: String(g.type ?? "activity"),
    name: String(g.name ?? ""),
    model: String(g.model ?? ""),
    domain: (g.domain as PyValue[] | undefined) ?? [],
    viewType: String(g.view_type ?? "list"),
    overdue: Number(g.overdue_count ?? 0),
    today: Number(g.today_count ?? 0),
    planned: Number(g.planned_count ?? 0),
    activityIds: (g.activity_ids as number[] | undefined) ?? [],
  }));
  return { counter: Number(s.activityCounter ?? 0), groups };
}

/**
 * The screen a group opens, as Odoo's activity menu builds it: the model's records with the user's
 * activities (its search's "My activities" filter and the chosen one). Odoo's two special groups
 * open their own actions, loaded by `load`, with the group's context. The action has no id, so the
 * ActionManager stashes it for the URL; resolve it with `context`.
 */
export async function activityGroupAction(
  group: ActivityGroup,
  filter: ActivityFilter,
  load: (xmlId: string) => Promise<RawAction>,
): Promise<{ action: RawAction; context: OdooContext }> {
  const own = async (xmlId: string, context: OdooContext) => ({
    action: { ...(await load(xmlId)), id: undefined, xml_id: undefined },
    context,
  });
  if (group.type === "meeting")
    return own("calendar.action_calendar_event", { search_default_mymeetings: 1 });
  const context: OdooContext = {
    // activity_ids is auto_join: duplicates would fake the count without it
    force_search_count: 1,
    search_default_filter_activities_my: 1,
    ...(filter === "all"
      ? { search_default_activities_overdue: 1, search_default_activities_today: 1 }
      : { [`search_default_activities_${filter}`]: 1 }),
    ...(group.model === "project.task" ? { activity_action: true } : {}),
  };
  if (group.model === "mail.activity")
    return own("mail.mail_activity_without_access_action", {
      ...context,
      active_ids: group.activityIds,
      active_model: "mail.activity",
    });
  return {
    action: {
      type: "ir.actions.act_window",
      name: group.name,
      res_model: group.model,
      domain: group.domain,
      search_view_id: [false],
      views: [
        [false, "kanban"],
        [false, "list"],
        [false, "form"],
        [false, "activity"],
      ],
    },
    context,
  };
}

/** Marks an activity done, with what came of it: Odoo posts it on the record. */
export async function markActivityDone(rpc: Rpc, id: number, feedback?: string, context: OdooContext = {}) {
  await rpc("mail.activity", "action_feedback", {
    ids: [id],
    kwargs: { feedback: feedback || false, context },
  });
}

/** Cancels (deletes) an activity. */
export async function cancelActivity(rpc: Rpc, id: number, context: OdooContext = {}) {
  await rpc("mail.activity", "unlink", { ids: [id], kwargs: { context } });
}

/** Odoo's schedule wizard for a record (a type preselected), opened as a dialog. */
export function scheduleActivityAction(model: string, resId: number, typeId?: number): RawAction {
  return {
    type: "ir.actions.act_window",
    name: "",
    res_model: "mail.activity.schedule",
    views: [[false, "form"]],
    target: "new",
    context: {
      active_model: model,
      active_ids: [resId],
      active_id: resId,
      ...(typeId ? { default_activity_type_id: typeId } : {}),
    },
  };
}

/** Odoo's activity form for one activity, opened as a dialog. */
export function editActivityAction(id: number): RawAction {
  return {
    type: "ir.actions.act_window",
    name: "",
    res_model: "mail.activity",
    res_id: id,
    views: [[false, "form"]],
    target: "new",
    context: {},
  };
}
