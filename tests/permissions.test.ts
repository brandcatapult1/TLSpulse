import { describe, expect, it } from "vitest";
import { canMoveToPast } from "@/lib/permissions";

const today = "2026-11-27";

describe("moving a booking to a past date", () => {
  it("lets an Admin correct a booking that is already past", () => {
    expect(canMoveToPast("ADMIN", "2026-11-26", today)).toBe(true);
  });
  it("keeps today's and future bookings out of the past, even for Admin", () => {
    expect(canMoveToPast("ADMIN", today, today)).toBe(false);
    expect(canMoveToPast("ADMIN", "2026-12-01", today)).toBe(false);
  });
  it("never allows Users or crew", () => {
    expect(canMoveToPast("USER", "2026-11-01", today)).toBe(false);
    expect(canMoveToPast("CREW", "2026-11-01", today)).toBe(false);
  });
});
