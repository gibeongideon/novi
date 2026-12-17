/**
 * Check in and out (P6.7.1, D-100) in NOVI's own layout (D-23), over Odoo's check-in routes
 * (`checkInOut`): one button that checks in or out, since when, the hours worked today and
 * today's attendances. Two sizes of one component: a strip above "My Attendances" (it reloads
 * the calendar after a change) and a kiosk-friendly page with a large, touch-sized button.
 */
import { type AttendanceState, checkInOut, loadAttendance, useFileTransport, useFormat } from "@novi/engine";
import { Button, cn, Skeleton, useT } from "@novi/ui";
import type { HeaderSlotProps, PageProps } from "@novi/views";
import { LogIn, LogOut } from "lucide-react";
import { useEffect, useState } from "react";

const local = (utc: string) => new Date(`${utc.replace(" ", "T")}Z`);

function CheckInOut({
  large = false,
  version,
  onChanged,
  onError,
}: {
  large?: boolean;
  version?: number;
  onChanged?(): void;
  onError(e: unknown): void;
}) {
  const t = useT();
  const format = useFormat();
  const files = useFileTransport();
  const [state, setState] = useState<AttendanceState | undefined>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadAttendance(files).then(setState, onError);
  }, [files, version, onError]);

  if (!state) return <Skeleton className={large ? "h-64" : "h-16"} />;
  if (!state.employee) return <p className="text-sm text-text-muted">{t("attendance.noEmployee")}</p>;
  const time = (utc: string) =>
    new Intl.DateTimeFormat(format.settings.lang.code.replace("_", "-"), {
      hour: "numeric",
      minute: "2-digit",
    }).format(local(utc));
  const press = () => {
    setBusy(true);
    checkInOut(files)
      .then((next) => {
        setState(next);
        onChanged?.();
      }, onError)
      .finally(() => setBusy(false));
  };
  const Icon = state.checkedIn ? LogOut : LogIn;

  return (
    <section
      aria-label={t("attendance.title")}
      className={cn(
        "flex gap-4 rounded-md border border-border bg-surface",
        large ? "flex-col items-center p-8 text-center" : "flex-wrap items-center p-3",
      )}
    >
      <Button
        variant={state.checkedIn ? "secondary" : "primary"}
        loading={busy}
        onClick={press}
        className={cn(large && "size-48 flex-col gap-3 rounded-full text-xl")}
      >
        <Icon aria-hidden className={cn(large && "size-10")} />
        {state.checkedIn ? t("attendance.checkOut") : t("attendance.checkIn")}
      </Button>
      <div className={cn("grid gap-0.5", large && "justify-items-center")}>
        <span className={cn("font-semibold", large && "text-2xl")}>{state.employee.name}</span>
        <span className="text-sm text-text-muted">
          {state.checkedIn && state.since
            ? t("attendance.since", { time: time(state.since) })
            : t("attendance.checkedOut")}
          {" · "}
          {t("attendance.hoursToday", { hours: format.floatTime(state.hoursToday) })}
        </span>
      </div>
      {state.today.length ? (
        <ol className={cn("flex flex-wrap gap-2 text-sm text-text-muted", !large && "ms-auto")}>
          {state.today.map((a) => (
            <li key={a.id} className="rounded border border-border px-2 py-0.5 tabular-nums">
              {time(a.checkIn)} – {a.checkOut ? time(a.checkOut) : "…"}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

/** Above "My Attendances": a change reloads the calendar (Odoo's `soft_reload`). */
export function CheckInOutStrip({ version, onAction, onError }: HeaderSlotProps) {
  return (
    <CheckInOut
      version={version}
      onError={onError}
      onChanged={() => onAction({ type: "ir.actions.client", tag: "soft_reload" })}
    />
  );
}

/** The kiosk-friendly page: the same, with a large button. */
export function CheckInOutPage({ onError }: PageProps) {
  return (
    <div className="mx-auto grid w-full max-w-xl py-8">
      <CheckInOut large onError={onError} />
    </div>
  );
}
