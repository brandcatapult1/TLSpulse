import { NextResponse } from "next/server";
import type { CurrentUser } from "./auth";

/**
 * Turns down a booking change and records why in the server log (Hostinger runtime logs), so a
 * report like "I couldn't add a booking" can be traced. Logs no booking details beyond the date.
 */
export function logRejected(user: Pick<CurrentUser, "name" | "role">, action: string, error: string, status: number, date?: string) {
  console.warn(JSON.stringify({ event: "booking_rejected", action, user: user.name, role: user.role, status, error, date }));
}

export function reject(user: Pick<CurrentUser, "name" | "role">, action: string, error: string, status: number, date?: string, extra?: object) {
  logRejected(user, action, error, status, date);
  return NextResponse.json({ error, ...extra }, { status });
}
