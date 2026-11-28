import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtShort, fromDbDate } from "@/lib/dates";
import { bad, readJson } from "@/lib/http";
import { updateShoot } from "@/lib/shoot-update";
import { firstError, RescheduleDecision } from "@/lib/validators";

/** Admin approves (moves the booking) or rejects (leaves it unchanged). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireAdmin();
  if (g.error) return g.error;
  const parsed = RescheduleDecision.safeParse(await readJson(req));
  if (!parsed.success) return bad(firstError(parsed.error));
  const { decision, note } = parsed.data;
  const { id } = await params;

  const request = await db.rescheduleRequest.findUnique({
    where: { id },
    include: { shoot: { select: { status: true, deletedAt: true, brand: { select: { name: true } } } } },
  });
  if (!request || request.shoot.deletedAt) return bad("Request not found", 404);
  if (decision === "APPROVE" && request.shoot.status === "CANCELLED") return bad("This booking has been cancelled, so the request can only be rejected");

  // Claim the request first, so two Admins can't both act on it.
  const claimed = await db.rescheduleRequest.updateMany({
    where: { id, status: "PENDING" },
    data: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: g.user.id, decidedAt: new Date(), decisionNote: note },
  });
  if (!claimed.count) return bad("This request has already been decided", 409);

  const requester = (await db.user.findUnique({ where: { id: request.requestedById }, select: { name: true } }))?.name ?? "Someone";
  if (decision === "REJECT") {
    await writeAudit({
      actorId: g.user.id,
      action: "RESCHEDULE_REJECTED",
      entity: "shoot",
      entityId: request.shootId,
      summary: `${g.user.name} rejected ${requester}'s request to move ${request.shoot.brand.name} shoot to ${fmtShort(fromDbDate(request.toDate))}`,
    });
    return NextResponse.json({ ok: true });
  }

  // If the booking can't be moved (e.g. a crew clash), the request goes back to waiting.
  const reopen = () => db.rescheduleRequest.update({ where: { id }, data: { status: "PENDING", decidedById: null, decidedAt: null, decisionNote: null } });
  try {
    const result = await updateShoot(
      g.user,
      request.shootId,
      {
        date: fromDbDate(request.toDate),
        startTime: request.toStartTime,
        endTime: request.toEndTime,
        status: request.shoot.status === "DATE_HOLD" ? "DATE_HOLD" : "RESCHEDULED",
        reschedule: true,
      },
      { requestedBy: requester },
    );
    if (!result.ok) {
      await reopen();
      return NextResponse.json(result.body, { status: result.status });
    }
  } catch (e) {
    await reopen();
    throw e;
  }
  return NextResponse.json({ ok: true });
}
