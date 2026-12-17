/**
 * A calendar view (P3.1, D-97) in NOVI's own layout (D-23): a month of whole weeks, a week or a
 * day as columns, or a year of small months. Records are coloured by the view's `color` field on
 * NOVI's palette; days off are shaded. A click on a day creates a record there (Odoo's quick
 * create, through the form dialog); a record's summary shows the view's fields and opens or
 * deletes it; dragging a record to another day moves it. The side filters hide values.
 */
import type { CalendarEvent, CalendarModel } from "@novi/engine";
import { addDays, dayKey, useFormat, useModel } from "@novi/engine";
import { colorHue } from "@novi/fields";
import type { CalendarScale } from "@novi/odoo-meta";
import { Button, cn, Dialog, DialogContent, DialogTitle, Skeleton, useT } from "@novi/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";

import { RecordField } from "./RecordField.js";

export interface CalendarViewProps {
  calendar: CalendarModel;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** Creates a record with these defaults (the form, in a dialog). */
  onCreate(context: Record<string, unknown>): void;
  onOpenRecord(id: number): void;
  onError(e: unknown): void;
}

const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);

export function CalendarView({
  calendar,
  canCreate,
  canEdit,
  canDelete,
  onCreate,
  onOpenRecord,
  onError,
}: CalendarViewProps) {
  const t = useT();
  const format = useFormat();
  useModel(calendar);
  const locale = format.settings.lang.code.replace("_", "-");
  const weekStart = format.settings.lang.week_start;
  useEffect(() => {
    calendar.setWeekStart(weekStart).catch(onError);
  }, [calendar, weekStart, onError]);
  const [open, setOpen] = useState<CalendarEvent | undefined>();
  const [dragged, setDragged] = useState<CalendarEvent | undefined>();
  const { schema, scale, date } = calendar;
  const today = new Date();
  const days = calendar.byDay();
  // Odoo's `quick_create="0"` only swaps its small form for the full one: NOVI always opens the form
  const creates = canCreate;
  const limit = schema.eventLimit ?? 4;

  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o).format(d);
  const time = (d: Date) => fmt(d, { hour: "numeric", minute: "2-digit" });
  const title =
    scale === "year"
      ? String(date.getFullYear())
      : scale === "month"
        ? fmt(date, { month: "long", year: "numeric" })
        : scale === "week"
          ? `${fmt(calendar.range.start, { day: "numeric", month: "short" })} – ${fmt(calendar.range.end, { day: "numeric", month: "short", year: "numeric" })}`
          : fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const guard = (p: Promise<unknown>) => void p.catch(onError);

  /** A day's drop target and click-to-create (the day's own empty space). */
  const dayProps = (day: Date) => ({
    onDragOver: (e: React.DragEvent) => dragged && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (dragged) guard(calendar.move(dragged, day));
      setDragged(undefined);
    },
  });

  const eventButton = (e: CalendarEvent, compact = false) => (
    <button
      key={e.id}
      type="button"
      draggable={canEdit}
      onDragStart={() => setDragged(e)}
      onDragEnd={() => setDragged(undefined)}
      onClick={(ev) => {
        ev.stopPropagation();
        setOpen(e);
      }}
      data-tone={colorHue(e.color)}
      className={cn(
        "flex w-full min-w-0 items-baseline gap-1 rounded border px-1.5 py-0.5 text-start text-xs",
        colorHue(e.color) ? "novi-tag" : "border-border bg-surface-sunken",
        canEdit && "cursor-grab",
      )}
    >
      {!e.allDay && !schema.hideTime && !compact ? (
        <span className="shrink-0 tabular-nums opacity-80">{time(e.start)}</span>
      ) : null}
      <span className="truncate">{e.title}</span>
    </button>
  );

  const createButton = (day: Date) =>
    creates ? (
      <button
        type="button"
        aria-label={t("calendar.new", { date: fmt(day, { day: "numeric", month: "long" }) })}
        className="absolute inset-0 rounded-md hover:bg-surface-sunken/60"
        onClick={() => onCreate(calendar.createContext(day))}
      />
    ) : null;

  const dayNumber = (day: Date, muted: boolean) => (
    <span
      className={cn(
        "relative inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
        sameDay(day, today) && "bg-primary font-semibold text-primary-text",
        muted && !sameDay(day, today) && "text-text-subtle",
      )}
    >
      {day.getDate()}
    </span>
  );

  // the week's days from its first day (a year's range starts on 1 January, any weekday)
  const firstOfWeek = addDays(date, -((date.getDay() - calendar.weekStart + 7) % 7));
  const weekdays = Array.from({ length: 7 }, (_, i) => addDays(firstOfWeek, i));

  const month = () => {
    const cells: Date[] = [];
    for (let d = calendar.range.start; d <= calendar.range.end; d = addDays(d, 1)) cells.push(d);
    return (
      <div className="grid grid-cols-7 overflow-hidden rounded-md border border-border">
        {weekdays.map((d) => (
          <div
            key={d.getDay()}
            className="border-b border-border px-2 py-1 text-xs font-medium text-text-muted"
          >
            {fmt(d, { weekday: "short" })}
          </div>
        ))}
        {cells.map((day) => {
          const list = days.get(dayKey(day)) ?? [];
          return (
            <div
              key={dayKey(day)}
              {...dayProps(day)}
              className={cn(
                "relative grid min-h-24 content-start gap-1 border-b border-e border-border p-1 [&:nth-child(7n)]:border-e-0",
                calendar.unusualDays.has(dayKey(day)) && "bg-surface-sunken",
              )}
            >
              {createButton(day)}
              {dayNumber(day, day.getMonth() !== date.getMonth())}
              {list.slice(0, limit).map((e) => (
                <span key={e.id} className="relative">
                  {eventButton(e)}
                </span>
              ))}
              {list.length > limit ? (
                <button
                  type="button"
                  className="relative text-start text-xs text-text-muted hover:text-primary"
                  onClick={() => guard(calendar.show("day", day))}
                >
                  {t("calendar.more", { n: list.length - limit })}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  };

  const columns = () => {
    const shown = scale === "day" ? [date] : weekdays;
    return (
      <div className={cn("grid gap-2", scale === "day" ? "grid-cols-1" : "grid-cols-2 md:grid-cols-7")}>
        {shown.map((day) => {
          const list = days.get(dayKey(day)) ?? [];
          const off = calendar.unusualDays.has(dayKey(day));
          return (
            <section
              key={dayKey(day)}
              {...dayProps(day)}
              aria-label={fmt(day, { weekday: "long", day: "numeric", month: "long" })}
              className={cn(
                "relative grid min-h-48 content-start gap-1 rounded-md border border-border p-2",
                off && "bg-surface-sunken",
              )}
            >
              {createButton(day)}
              <header className="relative flex items-center gap-2 text-sm">
                <span className="text-text-muted">{fmt(day, { weekday: "short" })}</span>
                {dayNumber(day, false)}
                {off ? <span className="text-xs text-text-subtle">{t("calendar.dayOff")}</span> : null}
              </header>
              {list.map((e) => (
                <span key={e.id} className="relative">
                  {eventButton(e)}
                </span>
              ))}
            </section>
          );
        })}
      </div>
    );
  };

  const year = () => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(date.getFullYear(), m, 1);
        const lead = (first.getDay() - calendar.weekStart + 7) % 7;
        const count = new Date(date.getFullYear(), m + 1, 0).getDate();
        return (
          <section key={m} className="grid gap-1">
            <button
              type="button"
              className="text-start text-sm font-semibold hover:text-primary"
              onClick={() => guard(calendar.show("month", first))}
            >
              {fmt(first, { month: "long" })}
            </button>
            <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
              {weekdays.map((d) => (
                <span key={d.getDay()} className="text-text-subtle">
                  {fmt(d, { weekday: "narrow" })}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`lead-${i}`} />
              ))}
              {Array.from({ length: count }, (_, i) => {
                const day = new Date(date.getFullYear(), m, i + 1);
                const list = days.get(dayKey(day)) ?? [];
                const hue = list.length ? colorHue(list[0]!.color) : undefined;
                return (
                  <button
                    key={i}
                    type="button"
                    {...dayProps(day)}
                    title={list.map((e) => e.title).join("\n") || undefined}
                    data-tone={hue}
                    onClick={() => guard(calendar.show("day", day))}
                    className={cn(
                      "rounded py-0.5 tabular-nums hover:ring-1 hover:ring-primary",
                      list.length &&
                        (hue ? "novi-tag border font-semibold" : "bg-surface-sunken font-semibold"),
                      !list.length && calendar.unusualDays.has(dayKey(day)) && "text-text-subtle",
                      sameDay(day, today) && "ring-1 ring-primary",
                    )}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );

  const filters = calendar.filters.filter((f) => f.values.length);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("previous")}
            onClick={() => guard(calendar.step(-1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="secondary" size="sm" onClick={() => guard(calendar.step(0))}>
            {t("calendar.today")}
          </Button>
          <Button variant="ghost" size="icon" aria-label={t("next")} onClick={() => guard(calendar.step(1))}>
            <ChevronRight aria-hidden />
          </Button>
        </span>
        <h2 className="text-base font-semibold first-letter:uppercase">{title}</h2>
        {schema.scales.length > 1 ? (
          <span
            role="group"
            aria-label={t("calendar.scales")}
            className="ms-auto flex rounded-md border border-border"
          >
            {schema.scales.map((s: CalendarScale) => (
              <Button
                key={s}
                size="sm"
                variant={s === scale ? "secondary" : "ghost"}
                aria-pressed={s === scale}
                onClick={() => guard(calendar.show(s))}
              >
                {t(`calendar.scale.${s}`)}
              </Button>
            ))}
          </span>
        ) : null}
      </div>
      <div className={cn("grid gap-4", filters.length && "lg:grid-cols-[minmax(0,1fr)_12rem]")}>
        <div className={cn("min-w-0", calendar.loading && "opacity-60")}>
          {calendar.loading && !calendar.events.length && scale !== "year" ? (
            <Skeleton className="h-96" />
          ) : scale === "month" ? (
            month()
          ) : scale === "year" ? (
            year()
          ) : (
            columns()
          )}
        </div>
        {filters.length ? (
          <aside className="grid min-w-0 content-start gap-3">
            {filters.map((section) => (
              <fieldset key={section.field} className="grid gap-1">
                <legend className="mb-1 text-xs font-semibold uppercase text-text-muted">
                  {section.label}
                </legend>
                {section.values.map((v) => (
                  <label
                    key={String(v.key)}
                    className="flex min-w-0 items-center gap-2 text-sm"
                    title={v.label}
                  >
                    <input
                      type="checkbox"
                      checked={v.active}
                      onChange={() => calendar.toggleFilter(section.field, v.key)}
                    />
                    {colorHue(v.color) ? (
                      <span
                        aria-hidden
                        data-tone={colorHue(v.color)}
                        className="novi-tag size-3 rounded-full border bg-[var(--tag)]"
                      />
                    ) : null}
                    <span className="truncate">{v.label || t("calendar.none")}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </aside>
        ) : null}
      </div>
      {open ? (
        <EventSummary
          event={open}
          lastDay={calendar.lastDay(open)}
          hideTime={!!schema.hideTime}
          popover={schema.popover}
          canDelete={canDelete}
          time={time}
          fmt={fmt}
          onOpen={() => onOpenRecord(open.id)}
          onDelete={() => {
            setOpen(undefined);
            guard(calendar.remove(open));
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </div>
  );
}

/** A record's summary (Odoo's popover): when it is, the view's fields, open and delete. */
function EventSummary({
  event,
  lastDay,
  hideTime,
  popover,
  canDelete,
  time,
  fmt,
  onOpen,
  onDelete,
  onClose,
}: {
  event: CalendarEvent;
  lastDay: Date;
  hideTime: boolean;
  popover: CalendarModel["schema"]["popover"];
  canDelete: boolean;
  time(d: Date): string;
  fmt(d: Date, o: Intl.DateTimeFormatOptions): string;
  onOpen(): void;
  onDelete(): void;
  onClose(): void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const day = (d: Date) => fmt(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const oneDay = sameDay(event.start, lastDay);
  const when =
    event.allDay || hideTime
      ? oneDay
        ? day(event.start)
        : `${day(event.start)} – ${day(lastDay)}`
      : oneDay
        ? `${day(event.start)} · ${time(event.start)} – ${time(event.end)}`
        : `${day(event.start)} ${time(event.start)} – ${day(event.end)} ${time(event.end)}`;
  // the title is the summary's heading; fields without a label of their own are left out
  const fields = popover.filter((n) => n.name !== "display_name" && n.string !== "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogTitle>{event.title}</DialogTitle>
        <p className="text-sm text-text-muted">
          {when}
          {event.allDay && !hideTime ? ` · ${t("calendar.allDay")}` : ""}
        </p>
        {fields.length ? (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            {fields.map((node) =>
              event.record.isInvisible(node) || !event.record.fields[node.name] ? null : (
                <div key={node.name} className="contents">
                  <dt className="text-text-muted">{node.string ?? event.record.fields[node.name]!.string}</dt>
                  <dd className="min-w-0">
                    <RecordField record={event.record} node={node} mode="read" labelled />
                  </dd>
                </div>
              ),
            )}
          </dl>
        ) : null}
        <div className="flex gap-2">
          <Button variant="primary" onClick={onOpen}>
            {t("calendar.open")}
          </Button>
          {canDelete ? (
            confirming ? (
              <Button variant="danger" onClick={onDelete}>
                {t("calendar.confirmDelete")}
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                {t("delete")}
              </Button>
            )
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
