import { describe, expect, it } from "vitest";
import { can, effectiveRole } from "@/lib/permissions";
import { resolveStatus } from "@/lib/shoot-status";
import { ShootCreate } from "@/lib/validators";

const move = { prev: "PLANNED", requested: "PLANNED", dateChanged: true, timeChanged: false, usedReschedule: false, wasPast: true, isAdmin: true } as const;

describe("back dated rescheduled", () => {
  it("applies when an Admin moves a past booking", () => {
    expect(resolveStatus(move)).toBe("BACKDATED_RESCHEDULED");
    expect(resolveStatus({ ...move, prev: "RESCHEDULED", requested: "RESCHEDULED" })).toBe("BACKDATED_RESCHEDULED");
  });
  it("applies to a time-only change made with the Reschedule action, not a plain edit", () => {
    const time = { ...move, dateChanged: false, timeChanged: true };
    expect(resolveStatus({ ...time, usedReschedule: true, requested: "RESCHEDULED" })).toBe("BACKDATED_RESCHEDULED");
    expect(resolveStatus(time)).toBe("PLANNED");
  });
  it("leaves future bookings and Users as plain Rescheduled", () => {
    expect(resolveStatus({ ...move, wasPast: false })).toBe("RESCHEDULED");
    expect(resolveStatus({ ...move, isAdmin: false })).toBe("RESCHEDULED");
    expect(resolveStatus({ ...move, wasPast: false, prev: "BACKDATED_RESCHEDULED", requested: "BACKDATED_RESCHEDULED" })).toBe("RESCHEDULED");
  });
  it("keeps cancelled and date hold, and survives other edits", () => {
    expect(resolveStatus({ ...move, requested: "CANCELLED" })).toBe("CANCELLED");
    expect(resolveStatus({ ...move, prev: "DATE_HOLD", requested: "DATE_HOLD" })).toBe("DATE_HOLD");
    expect(resolveStatus({ ...move, dateChanged: false, prev: "BACKDATED_RESCHEDULED", requested: "BACKDATED_RESCHEDULED" })).toBe("BACKDATED_RESCHEDULED");
  });
  it("can't be chosen for a new booking", () => {
    const shoot = { brandId: "b", shootType: "SOCIAL_MEDIA", date: "2026-12-05" };
    expect(ShootCreate.safeParse({ ...shoot, status: "BACKDATED_RESCHEDULED" }).success).toBe(false);
  });
});

describe("reschedule requester", () => {
  it("is only the named User account", () => {
    expect(effectiveRole("USER", "Medha@TheLightscapeStudio.com")).toBe("REQUESTER");
    expect(effectiveRole("USER", "someone@thelightscapestudio.com")).toBe("USER");
    expect(effectiveRole("ADMIN", "medha@thelightscapestudio.com")).toBe("ADMIN");
  });
  it("can view and request, but not change anything", () => {
    for (const a of ["calendar.view", "report.view", "shoot.requestReschedule"] as const) expect(can("REQUESTER", a)).toBe(true);
    for (const a of ["shoot.create", "shoot.edit", "shoot.cancel", "shoot.delete", "brand.edit", "user.manage"] as const) expect(can("REQUESTER", a)).toBe(false);
    expect(can("USER", "shoot.requestReschedule")).toBe(false);
  });
});
