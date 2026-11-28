// Single source of truth for who can do what (Handbook §7).
// UI may hide controls using this, but every API route must also check it.
import type { Role } from "./session";

/**
 * Crew logins are switched OFF for now (decided 29 Sep 2026): only Admin and User can log in.
 * The crew role, scoping and UI stay in the code; flip this to true to turn them back on.
 */
export const CREW_LOGIN_ENABLED = false;

// Crew (a resource's own login) is view-only, and every query is scoped to their shoots.
const CREW = ["calendar.view", "shoot.view", "report.view"] as const;

// The reschedule requester sees the calendar and reports, and can only ask for a booking to be moved.
const REQUESTER = [...CREW, "brand.view", "resource.view", "team.view", "conflicts.check", "shoot.requestReschedule"] as const;

const USER = [
  ...CREW,
  "conflicts.check",
  "shoot.create",
  "shoot.edit",
  "shoot.cancel",
  "shoot.assign",
  "brand.view",
  "brand.edit",
  "resource.view",
  "team.view",
] as const;

const ADMIN = [
  ...USER,
  "shoot.delete",
  "shoot.backdate", // move a past booking to any date, including another past one
  "brand.create", // Users pick existing brands only (decided 28 Sep 2026)
  "brand.deactivate",
  "resource.write",
  "team.write",
  "user.manage",
  "settings.manage",
  "audit.view",
] as const;

export type Action = (typeof ADMIN)[number] | (typeof REQUESTER)[number];

const ALLOWED: Record<Role, ReadonlySet<string>> = { CREW: new Set(CREW), REQUESTER: new Set(REQUESTER), USER: new Set(USER), ADMIN: new Set(ADMIN) };

/** The one account that sends reschedule requests instead of editing bookings. */
export const RESCHEDULE_REQUESTER_EMAIL = "medha@thelightscapestudio.com";

/** The role the app enforces. A "User" account with the requester's email is request-only. */
export function effectiveRole(role: "ADMIN" | "USER" | "CREW", email: string): Role {
  return role === "USER" && email.trim().toLowerCase() === RESCHEDULE_REQUESTER_EMAIL ? "REQUESTER" : role;
}

export function can(role: Role, action: Action): boolean {
  return ALLOWED[role].has(action);
}

/**
 * Whether a booking currently on `currentDate` may be moved to a past date: Admins only, and only
 * to correct a booking that is already in the past. Dates are "YYYY-MM-DD".
 */
export const canMoveToPast = (role: Role, currentDate: string, today: string) => can(role, "shoot.backdate") && currentDate < today;

/** Sections shown in the sidebar for each role. */
export const canSeeMasters = (role: Role) => role === "ADMIN" || role === "USER";
