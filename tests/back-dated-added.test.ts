import { describe, expect, it } from "vitest";
import { canCreateOn } from "@/lib/permissions";
import { buildReport, type ReportShoot } from "@/lib/reports";

const today = "2026-11-30";

describe("adding past bookings", () => {
  it("is for Admins only", () => {
    expect(canCreateOn("ADMIN", "2026-11-01", today)).toBe(true);
    for (const role of ["USER", "REQUESTER", "CREW"] as const) expect(canCreateOn(role, "2026-11-29", today)).toBe(false);
    expect(canCreateOn("USER", today, today)).toBe(true);
  });
  it("can be filtered in reports, whatever the status is now", () => {
    const base = { brandId: "b", brandName: "B", shootType: "SOCIAL_MEDIA", startTime: null, endTime: null, location: null, resources: [], date: "2026-11-02" } as const;
    const all: ReportShoot[] = [
      { ...base, id: "1", status: "PLANNED", addedBackDated: true, resources: [] },
      { ...base, id: "2", status: "BACKDATED_RESCHEDULED", addedBackDated: true, resources: [] },
      { ...base, id: "3", status: "PLANNED", resources: [] },
    ];
    expect(buildReport(all, {}).overview.added).toBe(2);
    const only = buildReport(all, { addedBackDated: true });
    expect(only.overview.total).toBe(2);
    expect(only.added.map((s) => s.id)).toEqual(["1", "2"]);
  });
});
