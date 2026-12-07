import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtShort, toDbDate, ymd } from "@/lib/dates";
import { bad, readJson } from "@/lib/http";
import { reject } from "@/lib/reject-log";
import { needsRescheduleRequest } from "@/lib/permissions";
import { listRequests } from "@/lib/reschedule-requests";
import { getShoot, toShootDTO } from "@/lib/shoots";
import { firstError, RescheduleRequestCreate } from "@/lib/validators";

/** Admins see every request; the requester sees their own. `?count=1` returns just the number waiting. */
export async function GET(req: NextRequest) {
  const g = await requireUser();
  if (g.error) return g.error;
  if (g.user.role !== "ADMIN" && g.user.role !== "REQUESTER") return bad("Not allowed", 403);
  const where = g.user.role === "ADMIN" ? {} : { requestedById: g.user.id };
  if (req.nextUrl.searchParams.get("count")) {
    return NextResponse.json({ pending: await db.rescheduleRequest.count({ where: { ...where, status: "PENDING", shoot: { deletedAt: null } } }) });
  }
  return NextResponse.json({ requests: await listRequests(where) });
}

export async function POST(req: NextRequest) {
  const g = await requireUser("shoot.requestReschedule");
  if (g.error) return g.error;
  // Turn the request down and record why in the server log.
  const no = (error: string, status = 400) => reject(g.user, "request", error, status);
  const parsed = RescheduleRequestCreate.safeParse(await readJson(req));
  if (!parsed.success) return no(firstError(parsed.error));
  const input = parsed.data;

  const row = await getShoot(input.shootId);
  if (!row) return no("Shoot not found", 404);
  const shoot = toShootDTO(row);
  if (shoot.status === "CANCELLED") return no("A cancelled shoot can't be rescheduled");
  if (input.date === shoot.date && input.startTime === shoot.startTime && input.endTime === shoot.endTime) return no("Pick a new date or time");
  // Requests are only for past bookings; others are changed directly. The new date may be past or future.
  if (!needsRescheduleRequest(g.user.role, shoot.date, ymd(new Date()))) {
    return no("This booking's date hasn't passed, so you can edit it directly");
  }

  const waiting = "There is already a request waiting for this booking";
  if (await db.rescheduleRequest.findFirst({ where: { shootId: shoot.id, status: "PENDING" } })) return no(waiting, 409);
  try {
    await db.rescheduleRequest.create({
      data: {
        shootId: shoot.id,
        requestedById: g.user.id,
        fromDate: toDbDate(shoot.date),
        fromStartTime: shoot.startTime,
        fromEndTime: shoot.endTime,
        toDate: toDbDate(input.date),
        toStartTime: input.startTime,
        toEndTime: input.endTime,
        reason: input.reason,
      },
    });
  } catch (e) {
    // Two requests sent at once: the database allows only one waiting request per booking.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return no(waiting, 409);
    throw e;
  }
  await writeAudit({
    actorId: g.user.id,
    action: "RESCHEDULE_REQUESTED",
    entity: "shoot",
    entityId: shoot.id,
    summary: `${g.user.name} requested to reschedule ${shoot.brandName} shoot — ${fmtShort(shoot.date)} → ${fmtShort(input.date)}`,
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
