/**
 * Check in and out (P6.7.1, D-100): the signed-in user's attendance through Odoo's own check-in
 * routes (approved endpoints): `/hr_attendance/attendance_user_data` reads the state and today's
 * attendances, and `/hr_attendance/systray_check_in_out` checks in or out with Odoo's rules (who
 * may, the company's location and photo settings, overtime). No coordinates are sent: Odoo falls
 * back to the request's location, as for a browser that shares none.
 */
import type { ExportTransport } from "./export.js";

export interface AttendanceLine {
  id: number;
  /** UTC "YYYY-MM-DD HH:MM:SS". */
  checkIn: string;
  checkOut?: string;
  /** Hours (decimal). */
  worked: number;
}

export interface AttendanceState {
  /** The user's employee; undefined when the user has none (no check-in). */
  employee?: { id: number; name: string };
  checkedIn: boolean;
  /** When the current (or last) attendance started (UTC). */
  since?: string;
  hoursToday: number;
  today: AttendanceLine[];
}

interface Raw {
  id?: number;
  name?: string;
  attendance_state?: "checked_in" | "checked_out";
  last_check_in?: string | false;
  hours_today?: number;
  today_attendance_ids?: { id: number; check_in: string; check_out: string | false; worked_hours: number }[];
}

const state = (r: Raw): AttendanceState => ({
  employee: r.id ? { id: r.id, name: String(r.name ?? "") } : undefined,
  checkedIn: r.attendance_state === "checked_in",
  since: r.last_check_in || undefined,
  hoursToday: Number(r.hours_today ?? 0),
  today: (r.today_attendance_ids ?? []).map((a) => ({
    id: a.id,
    checkIn: a.check_in,
    checkOut: a.check_out || undefined,
    worked: Number(a.worked_hours ?? 0),
  })),
});

/** The user's attendance state now. */
export async function loadAttendance(t: Pick<ExportTransport, "route">): Promise<AttendanceState> {
  return state(await t.route<Raw>("/hr_attendance/attendance_user_data", {}));
}

/** Checks the user in, or out when checked in; the state after it. */
export async function checkInOut(t: Pick<ExportTransport, "route">): Promise<AttendanceState> {
  return state(await t.route<Raw>("/hr_attendance/systray_check_in_out", {}));
}
