/**
 * A calendar view (P3.1, D-97), headless: the records whose dates meet the shown range (day,
 * week, month or year), read as Odoo's client reads them (`date_start <= end` and `date_stop >=
 * start`, or a start inside the range when there is no stop). Each record becomes an event on its
 * days, in the browser's time zone as Odoo's client shows them. The side filters are the values
 * of the `filters="1"` fields among the shown records; unticking one hides its records, as Odoo's
 * filters without a stored model do. Days off come from the model's `get_unusual_days`.
 */
import type { OdooContext } from "@novi/odoo-client";
import type { EvalContext } from "@novi/odoo-expr";
import { buildSpec, type CalendarScale, type CalendarSchema, type SearchSchema } from "@novi/odoo-meta";

import type { WindowAction } from "./actions.js";
import { loadSearchedView, type ToolbarItem } from "./listView.js";
import { RecordList } from "./model/lists.js";
import { Observable, type Rpc } from "./model/observable.js";
import type { OdooRecord } from "./model/record.js";
import type { Favorite, SearchState } from "./search.js";
import type { SearchPanelData } from "./searchPanel.js";

const pad = (n: number) => String(n).padStart(2, "0");
/** A local day as "YYYY-MM-DD" (the key events and days off are filed under). */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Odoo's UTC datetime ("YYYY-MM-DD HH:MM:SS") of a local moment. */
const toUtc = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
/** An Odoo date or UTC datetime as a local moment. */
function fromOdoo(v: unknown): Date | undefined {
  if (typeof v !== "string" || !v) return undefined;
  if (v.length <= 10) {
    const [y, m, d] = v.split("-").map(Number);
    return new Date(y!, m! - 1, d!);
  }
  return new Date(`${v.replace(" ", "T")}Z`);
}

export interface CalendarEvent {
  id: number;
  record: OdooRecord;
  title: string;
  start: Date;
  /** When it ends (its start when it has no end). */
  end: Date;
  allDay: boolean;
  /** The colour it is drawn in: a colour index, or the related record's id (`color`). */
  color?: number;
}

export interface CalendarFilterValue {
  /** The value's id (a related record), or the value itself; `false` when empty. */
  key: number | string | false;
  label: string;
  color?: number;
  active: boolean;
}

export interface CalendarFilterSection {
  field: string;
  label: string;
  values: CalendarFilterValue[];
}

export interface CalendarConfig {
  schema: CalendarSchema;
  list: Omit<ConstructorParameters<typeof RecordList>[1], "domain" | "limit">;
  domain: unknown[];
}

/** A value as a filter key and label: a related record by id and name, else the value. */
function filterValue(v: unknown): { key: number | string | false; label: string } {
  if (v && typeof v === "object" && "id" in v) {
    const r = v as { id: number; display_name?: string };
    return { key: r.id, label: String(r.display_name ?? r.id) };
  }
  if (v === false || v === null || v === undefined || v === "") return { key: false, label: "" };
  return { key: v as number | string, label: String(v) };
}

export class CalendarModel extends Observable {
  scale: CalendarScale;
  /** The day the shown range is built around. */
  date: Date;
  events: CalendarEvent[] = [];
  /** Days off in the range ("YYYY-MM-DD"). */
  unusualDays = new Set<string>();
  loading = false;
  /** When the records were last read (a strip above the view refreshes with them). */
  loadedAt = 0;
  /** First day of the week, 0 = Sunday (the language's `week_start`; Monday until it is known). */
  weekStart = 1;
  /** Values unticked in the side filters, by field. */
  private readonly hidden = new Map<string, Set<string>>();
  private list: RecordList | undefined;

  constructor(
    readonly rpc: Rpc,
    readonly config: CalendarConfig,
    today = new Date(),
  ) {
    super();
    this.scale = config.schema.mode;
    this.date = startOfDay(today);
  }

  get schema(): CalendarSchema {
    return this.config.schema;
  }

  /** The first and last day shown (a month shows whole weeks). */
  get range(): { start: Date; end: Date } {
    const d = this.date;
    const weekStart = (day: Date) => addDays(day, -((day.getDay() - this.weekStart + 7) % 7));
    switch (this.scale) {
      case "day":
        return { start: d, end: d };
      case "week": {
        const start = weekStart(d);
        return { start, end: addDays(start, 6) };
      }
      case "month": {
        const start = weekStart(new Date(d.getFullYear(), d.getMonth(), 1));
        const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
        return { start, end: addDays(weekStart(last), 6) };
      }
      default:
        return { start: new Date(d.getFullYear(), 0, 1), end: new Date(d.getFullYear(), 11, 31) };
    }
  }

  private fieldType(name: string | undefined): string | undefined {
    return name ? this.schema.fields[name]?.type : undefined;
  }

  /** A local moment as the date field `name` stores it. */
  private serialize(name: string, d: Date): string {
    return this.fieldType(name) === "date" ? dayKey(d) : toUtc(d);
  }

  /** Odoo's range condition (records that meet the shown days). */
  rangeDomain(): unknown[] {
    const { dateStart, dateStop } = this.schema;
    const { start, end } = this.range;
    const first = startOfDay(start);
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
    const startsBefore = [dateStart, "<=", this.serialize(dateStart, last)];
    if (!dateStop || dateStop === dateStart)
      return [startsBefore, [dateStart, ">=", this.serialize(dateStart, first)]];
    return [
      startsBefore,
      "|",
      [dateStop, ">=", this.serialize(dateStop, first)],
      [dateStart, ">=", this.serialize(dateStart, first)],
    ];
  }

  async load(): Promise<this> {
    this.loading = true;
    this.notify();
    const { start, end } = this.range;
    // read on the clock the grid is drawn on (the browser's), as Odoo's time-off calendar does
    const context = { ...this.config.list.context, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
    const list = new RecordList(this.rpc, {
      ...this.config.list,
      context,
      domain: [...this.config.domain, ...this.rangeDomain()],
      limit: 0,
    });
    const [, unusual] = await Promise.all([
      list.load(),
      this.schema.showUnusualDays
        ? this.rpc<Record<string, boolean>>(this.schema.model, "get_unusual_days", {
            kwargs: {
              date_from: toUtc(startOfDay(start)),
              date_to: toUtc(addDays(end, 1)),
              context,
            },
          })
        : Promise.resolve({} as Record<string, boolean>),
    ]);
    this.list = list;
    this.unusualDays = new Set(Object.keys(unusual).filter((k) => unusual[k]));
    this.events = list.records.flatMap((r) => this.event(r) ?? []);
    this.loading = false;
    this.loadedAt = Date.now();
    this.notify();
    return this;
  }

  private event(record: OdooRecord): CalendarEvent | undefined {
    const { dateStart, dateStop, allDay, color } = this.schema;
    const v = record.values;
    const start = fromOdoo(v[dateStart]);
    if (!start) return undefined;
    const end = fromOdoo(dateStop ? v[dateStop] : undefined) ?? start;
    const c = color ? v[color] : undefined;
    return {
      id: record.id!,
      record,
      title: String(v.display_name ?? ""),
      start,
      end: end < start ? start : end,
      allDay: (allDay ? !!v[allDay] : false) || this.fieldType(dateStart) === "date",
      color:
        typeof c === "number"
          ? c
          : c && typeof c === "object" && "id" in c
            ? (c as { id: number }).id
            : undefined,
    };
  }

  /** The last day an event takes (an end at midnight ends the day before). */
  lastDay(e: CalendarEvent): Date {
    const atMidnight = e.end.getHours() + e.end.getMinutes() + e.end.getSeconds() === 0;
    return startOfDay(!e.allDay && e.end > e.start && atMidnight ? addDays(e.end, -1) : e.end);
  }

  /** The days an event covers. */
  days(e: CalendarEvent): string[] {
    const out: string[] = [];
    const last = this.lastDay(e);
    for (let d = startOfDay(e.start); d <= last && out.length < 400; d = addDays(d, 1)) out.push(dayKey(d));
    return out;
  }

  private keyOf(field: string, e: CalendarEvent): string {
    return String(filterValue(e.record.values[field]).key);
  }

  /** The events the side filters let through, by day. */
  byDay(): Map<string, CalendarEvent[]> {
    const out = new Map<string, CalendarEvent[]>();
    const shown = this.events.filter((e) =>
      [...this.hidden].every(([field, keys]) => !keys.has(this.keyOf(field, e))),
    );
    for (const e of shown.sort((a, b) => +a.start - +b.start))
      for (const day of this.days(e)) out.set(day, [...(out.get(day) ?? []), e]);
    return out;
  }

  /** The side filters: each `filters="1"` field's values among the loaded records. */
  get filters(): CalendarFilterSection[] {
    return this.schema.filters.map((field) => {
      const values = new Map<string, CalendarFilterValue>();
      for (const e of this.events) {
        const { key, label } = filterValue(e.record.values[field]);
        if (!values.has(String(key)))
          values.set(String(key), {
            key,
            label,
            color: this.schema.color === field && typeof key === "number" ? key : undefined,
            active: !this.hidden.get(field)?.has(String(key)),
          });
      }
      return {
        field,
        label: this.schema.fields[field]?.string ?? field,
        values: [...values.values()].sort((a, b) => a.label.localeCompare(b.label)),
      };
    });
  }

  toggleFilter(field: string, key: CalendarFilterValue["key"]): void {
    const keys = this.hidden.get(field) ?? new Set<string>();
    if (!keys.delete(String(key))) keys.add(String(key));
    this.hidden.set(field, keys);
    this.notify();
  }

  /** The language's first day of the week (Odoo's 1 = Monday … 7 = Sunday); reads again if it changes. */
  async setWeekStart(odooWeekStart: number | undefined): Promise<void> {
    const next = (odooWeekStart ?? 1) % 7;
    if (next === this.weekStart) return;
    this.weekStart = next;
    await this.load();
  }

  /** Shows another scale or day (and reads its records). */
  async show(scale: CalendarScale, date = this.date): Promise<void> {
    this.scale = scale;
    this.date = startOfDay(date);
    await this.load();
  }

  /** The previous (-1) or next (1) range, or today (0). */
  async step(direction: -1 | 0 | 1): Promise<void> {
    const d = this.date;
    const next =
      direction === 0
        ? new Date()
        : this.scale === "day"
          ? addDays(d, direction)
          : this.scale === "week"
            ? addDays(d, 7 * direction)
            : this.scale === "month"
              ? new Date(d.getFullYear(), d.getMonth() + direction, 1)
              : new Date(d.getFullYear() + direction, d.getMonth(), 1);
    await this.show(this.scale, next);
  }

  /**
   * What a new record created on `day` starts with (Odoo's `default_*` keys): that whole day. A
   * datetime without an all-day field takes the working part of it (07:00–19:00, as Odoo).
   */
  createContext(day: Date): OdooContext {
    const { dateStart, dateStop, allDay } = this.schema;
    const byDate = !!allDay || this.fieldType(dateStart) === "date";
    const start = byDate ? startOfDay(day) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 7);
    const end = byDate ? startOfDay(day) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 19);
    const out: OdooContext = { ...this.config.list.context };
    const put = (name: string, d: Date) =>
      (out[`default_${name}`] = byDate && allDay ? dayKey(d) : this.serialize(name, d));
    put(dateStart, start);
    if (dateStop) put(dateStop, end);
    if (allDay) out[`default_${allDay}`] = true;
    return out;
  }

  /** Moves an event to another day, keeping its times and length, and saves it. */
  async move(e: CalendarEvent, day: Date): Promise<boolean> {
    const delta = Math.round((+startOfDay(day) - +startOfDay(e.start)) / 86_400_000);
    if (!delta) return true;
    const { dateStart, dateStop } = this.schema;
    const shift = (d: Date) =>
      new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate() + delta,
        d.getHours(),
        d.getMinutes(),
        d.getSeconds(),
      );
    e.record.update({
      [dateStart]: this.serialize(dateStart, shift(e.start)),
      ...(dateStop && dateStop !== dateStart ? { [dateStop]: this.serialize(dateStop, shift(e.end)) } : {}),
    });
    const ok = await e.record.save();
    await this.load();
    return ok;
  }

  /** Deletes an event's record. */
  async remove(e: CalendarEvent): Promise<void> {
    await e.record.delete();
    await this.load();
  }

  /** The records shown, as loaded (for the screen's other uses). */
  get records(): OdooRecord[] {
    return this.list?.records ?? [];
  }
}

export interface CalendarViewData {
  action: WindowAction;
  schema: CalendarSchema;
  search?: SearchSchema;
  state: SearchState;
  favorites: Favorite[];
  panel?: SearchPanelData;
  evalContext: EvalContext;
  toolbar: { action: ToolbarItem[]; print: ToolbarItem[] };
  calendar: CalendarModel;
}

/** Loads an action's calendar view (P3.1) with the user's search; null when it has none. */
export async function loadCalendarView(
  rpc: Rpc,
  action: WindowAction,
  base: EvalContext,
  requested?: SearchState,
): Promise<CalendarViewData | null> {
  const loaded = await loadSearchedView<CalendarSchema>(rpc, action, base, "calendar", requested);
  if (!loaded) return null;
  const { schema, evalContext, context } = loaded;
  const calendar = new CalendarModel(rpc, {
    schema,
    domain: loaded.domain,
    list: {
      model: action.model,
      models: loaded.models,
      spec: buildSpec(schema, { evalContext }),
      schema,
      context,
      evalContext,
    },
  });
  await calendar.load();
  return {
    action,
    schema,
    search: loaded.search,
    state: loaded.state,
    favorites: loaded.favorites,
    panel: loaded.panel,
    evalContext,
    toolbar: loaded.toolbar,
    calendar,
  };
}
