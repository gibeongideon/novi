/**
 * Time-off balances (P6.6.1, D-97): what Odoo's time-off dashboard shows above "My Time Off",
 * from `hr.employee.get_time_off_dashboard_data`. A type that needs an allocation shows what is
 * left of it (counting requests not yet approved, Odoo's "virtual" figures); one that doesn't
 * shows what was taken. Every figure is Odoo's.
 */
import type { OdooContext } from "@novi/odoo-client";

import type { Rpc } from "./model/observable.js";

export interface TimeOffBalance {
  /** The time type (`hr.work.entry.type`). */
  typeId: number;
  name: string;
  requiresAllocation: boolean;
  /** Left (a type with allocations) or taken (without). */
  value: number;
  /** Allocated in all (a type with allocations). */
  allocated: number;
  /** Approved, and waiting for approval. */
  approved: number;
  pending: number;
  unit: "hour" | "day";
  /** The closest allocation's expiry, when one expires (Odoo formats it in the user's language). */
  expires?: string;
  /** The type's colour index. */
  color: number;
}

export interface TimeOffSummary {
  balances: TimeOffBalance[];
  /** Allocation requests waiting for approval. */
  pendingAllocations: number;
  /** Some allocation accrues or starts later: the balance on a later day differs (P6.6.3). */
  changesLater: boolean;
}

interface Raw {
  allocation_data: [string, Record<string, unknown>, boolean, number][] | Record<string, never>;
  allocations_number?: number;
  has_accrual_allocation?: boolean;
  has_future_allocation?: boolean;
}

/** The balances of the signed-in user (or the employee in `context.employee_id`) on `date`. */
export async function loadTimeOffSummary(
  rpc: Rpc,
  date: string,
  context: OdooContext = {},
): Promise<TimeOffSummary> {
  const raw = await rpc<Raw>("hr.employee", "get_time_off_dashboard_data", {
    kwargs: { target_date: date, context: { ...context, from_dashboard: true } },
  });
  const rows = Array.isArray(raw.allocation_data) ? raw.allocation_data : [];
  return {
    pendingAllocations: Number(raw.allocations_number ?? 0),
    changesLater: !!raw.has_accrual_allocation || !!raw.has_future_allocation,
    balances: rows.map(([name, d, requiresAllocation, typeId]) => ({
      typeId,
      name,
      requiresAllocation,
      value: Number((requiresAllocation ? d.virtual_remaining_leaves : d.virtual_leaves_taken) ?? 0),
      allocated: Number(d.max_leaves ?? 0),
      approved: Number(d.leaves_approved ?? 0),
      pending: Number(d.leaves_requested ?? 0),
      unit: d.unit_of_measure === "hour" ? "hour" : "day",
      expires:
        requiresAllocation && typeof d.closest_allocation_expire === "string"
          ? d.closest_allocation_expire
          : undefined,
      color: Number(d.color ?? 0),
    })),
  };
}
