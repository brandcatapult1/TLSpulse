import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { fromDbDate } from "./dates";
import type { RescheduleRequestDTO } from "./types";

export async function listRequests(where: Prisma.RescheduleRequestWhereInput): Promise<RescheduleRequestDTO[]> {
  const rows = await db.rescheduleRequest.findMany({
    where: { ...where, shoot: { deletedAt: null } },
    include: { shoot: { select: { date: true, startTime: true, endTime: true, status: true, shootType: true, brand: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById]).filter((v): v is string => !!v))];
  const people = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Someone";
  const dtos = rows.map((r) => ({
    id: r.id,
    shootId: r.shootId,
    brandName: r.shoot.brand.name,
    shootType: r.shoot.shootType,
    from: { date: fromDbDate(r.fromDate), startTime: r.fromStartTime, endTime: r.fromEndTime },
    to: { date: fromDbDate(r.toDate), startTime: r.toStartTime, endTime: r.toEndTime },
    current: { date: fromDbDate(r.shoot.date), startTime: r.shoot.startTime, endTime: r.shoot.endTime, status: r.shoot.status },
    reason: r.reason,
    status: r.status,
    requestedBy: nameOf(r.requestedById),
    createdAt: r.createdAt.toISOString(),
    decidedBy: r.decidedById ? nameOf(r.decidedById) : null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
  }));
  // Waiting ones first, newest first within each group.
  return dtos.sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
}
