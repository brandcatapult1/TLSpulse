import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { requireAdmin, requireUser, shootScope } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtShort, fromDbDate } from "@/lib/dates";
import { logRejected, reject } from "@/lib/reject-log";
import { updateShoot } from "@/lib/shoot-update";
import { getShoot, toShootDTO } from "@/lib/shoots";
import { firstError, ShootPatch } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const g = await requireUser("shoot.view");
  if (g.error) return g.error;
  const { id } = await params;
  const shoot = await getShoot(id, shootScope(g.user));
  if (!shoot) return NextResponse.json({ error: "Shoot not found" }, { status: 404 });

  const [history, people] = await Promise.all([
    db.auditLog.findMany({ where: { entity: "shoot", entityId: id }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.user.findMany({ where: { id: { in: [shoot.createdById, shoot.updatedById] } }, select: { id: true, name: true } }),
  ]);
  // A waiting request is shown to the people who can act on it or sent it.
  const pending =
    g.user.role === "ADMIN" || g.user.role === "REQUESTER"
      ? await db.rescheduleRequest.findFirst({ where: { shootId: id, status: "PENDING" }, select: { id: true, toDate: true, toStartTime: true, toEndTime: true, reason: true } })
      : null;
  const nameOf = (uid: string) => people.find((p) => p.id === uid)?.name ?? "Someone";
  return NextResponse.json({
    pendingRequest: pending && { id: pending.id, date: fromDbDate(pending.toDate), startTime: pending.toStartTime, endTime: pending.toEndTime, reason: pending.reason },
    shoot: toShootDTO(shoot),
    meta: {
      createdBy: nameOf(shoot.createdById),
      createdAt: shoot.createdAt,
      updatedBy: nameOf(shoot.updatedById),
      updatedAt: shoot.updatedAt,
    },
    history: history.map((h) => ({ id: h.id, summary: h.summary, at: h.createdAt })),
  });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = await requireUser("shoot.edit");
  if (g.error) return g.error;
  const { id } = await params;
  const parsed = ShootPatch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reject(g.user, "edit", firstError(parsed.error), 400);
  const result = await updateShoot(g.user, id, parsed.data);
  if (!result.ok) logRejected(g.user, "edit", result.body.error, result.status, parsed.data.date);
  return NextResponse.json(result.body, { status: result.status });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const g = await requireAdmin();
  if (g.error) return g.error;
  const { id } = await params;
  const shoot = await getShoot(id);
  if (!shoot) return NextResponse.json({ error: "Shoot not found" }, { status: 404 });
  await db.shoot.update({ where: { id }, data: { deletedAt: new Date(), updatedById: g.user.id } });
  await writeAudit({
    actorId: g.user.id,
    action: "SHOOT_DELETED",
    entity: "shoot",
    entityId: id,
    summary: `${g.user.name} deleted ${shoot.brand.name} shoot — ${fmtShort(fromDbDate(shoot.date))}`,
  });
  return NextResponse.json({ ok: true });
}
