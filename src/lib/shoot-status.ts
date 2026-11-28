import type { ShootStatus } from "./types";

/**
 * The status a booking ends up with after an edit. "Rescheduling" means the date changed, or the
 * Reschedule action was used to change the time. When an Admin reschedules a booking whose date has
 * already passed, it becomes Back Dated Rescheduled. Cancelled and Date hold are left as chosen.
 */
export function resolveStatus(c: {
  prev: ShootStatus;
  requested: ShootStatus;
  dateChanged: boolean;
  timeChanged: boolean;
  usedReschedule: boolean;
  wasPast: boolean;
  isAdmin: boolean;
}): ShootStatus {
  const { prev, requested } = c;
  if (requested === "CANCELLED" || requested === "DATE_HOLD") return requested;
  if (!c.dateChanged && !(c.usedReschedule && c.timeChanged)) return requested;
  if (c.wasPast && c.isAdmin) return "BACKDATED_RESCHEDULED";
  // A date move on a planned booking marks it Rescheduled (Handbook §8.3).
  if (requested === "BACKDATED_RESCHEDULED" || (prev === "PLANNED" && requested === "PLANNED")) return "RESCHEDULED";
  return requested;
}
