import { describe, expect, it } from "vitest";
import { withWakeTimeouts } from "@/lib/db";

describe("database connection string", () => {
  it("adds longer wake-up timeouts", () => {
    const u = new URL(withWakeTimeouts("postgresql://a:b@host/db?sslmode=require")!);
    expect(u.searchParams.get("connect_timeout")).toBe("30");
    expect(u.searchParams.get("pool_timeout")).toBe("30");
    expect(u.searchParams.get("sslmode")).toBe("require");
  });
  it("keeps values that are already set", () => {
    expect(new URL(withWakeTimeouts("postgresql://h/db?connect_timeout=10")!).searchParams.get("connect_timeout")).toBe("10");
    expect(withWakeTimeouts(undefined)).toBeUndefined();
  });
});
