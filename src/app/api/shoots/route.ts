import { NextResponse, type NextRequest } from "next/server";
import { writeAudit } from "@/lib/audit";
import { requireUser, shootScope } from "@/lib/auth";
import { clashMessage } from "@/lib/clash-message";
import { isClash } from "@/lib/conflicts";
import { db } from "@/lib/db";
import { fmtShort, isYmd, toDbDate, ymd } from "@/lib/dates";
import { canCreateOn } from "@/lib/permissions";
import { reject } from "@/lib/reject-log";
import { checkConflicts, listShoots, shootInclude, toShootDTO } from "@/lib/shoots";
import { firstError, ShootCreate } from "@/lib/validators";

export async function GET(req: NextRequest) {
  const g = await requireUser("calendar.view");
  if (g.error) return g.error;
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!isYmd(from) || !isYmd(to)) return NextResponse.json({ error: "from and to are required (YYYY-MM-DD)" }, { status: 400 });
  return NextResponse.json({ shoots: await listShoots(from, to, shootScope(g.user)) });
}

export async function POST(req: NextRequest) {
  const g = await requireUser("shoot.create");
  if (g.error) {
    console.warn(JSON.stringify({ event: "booking_rejected", action: "create", status: g.error.status }));
    return g.error;
  }
  const parsed = ShootCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reject(g.user, "create", firstError(parsed.error), 400);
  const input = parsed.data;

  const today = ymd(new Date());
  if (!canCreateOn(g.user.role, input.date, today)) return reject(g.user, "create", "Shoots can't be created on a past date", 400, input.date);
  const backDated = input.date < today;
  if (backDated && input.status === "DATE_HOLD") return reject(g.user, "create", "A past date can't be a date hold", 400, input.date);

  const brand = await db.brand.findUnique({ where: { id: input.brandId } });
  if (!brand) return reject(g.user, "create", "Brand not found", 400, input.date);
  const resourceIds = [...new Set(input.resourceIds)];

  // Computed before insert so the warnings describe what was already there.
  const warnings = await checkConflicts({ ...input, resourceIds });
  // Same person on overlapping times is not allowed (other conflicts only warn).
  const clashes = input.status === "CANCELLED" ? [] : warnings.resourceConflicts.filter(isClash);
  if (clashes.length) {
    return reject(g.user, "create", clashMessage(clashes, input.date), 409, input.date, { code: "RESOURCE_CLASH", clashes });
  }

  const shoot = await db.shoot.create({
    data: {
      brandId: input.brandId,
      shootType: input.shootType,
      date: toDbDate(input.date),
      startTime: input.startTime,
      endTime: input.endTime,
      location: input.location,
      // A pin only makes sense with both coordinates.
      locationLat: input.locationLat != null && input.locationLng != null ? input.locationLat : null,
      locationLng: input.locationLat != null && input.locationLng != null ? input.locationLng : null,
      locationPlaceId: input.locationPlaceId,
      notes: input.notes,
      status: input.status ?? "PLANNED",
      addedBackDated: backDated,
      createdById: g.user.id,
      updatedById: g.user.id,
      assignments: { create: resourceIds.map((resourceId) => ({ resourceId, createdById: g.user.id })) },
    },
    include: shootInclude,
  });

  const dto = toShootDTO(shoot);
  await writeAudit({
    actorId: g.user.id,
    action: backDated ? "SHOOT_BACKDATED_ADDED" : "SHOOT_CREATED",
    entity: "shoot",
    entityId: shoot.id,
    summary: `${g.user.name} ${backDated ? "added a back dated" : "created"} ${brand.name} shoot — ${fmtShort(input.date)}${dto.resources.length ? ` with ${dto.resources.map((r) => r.name).join(", ")}` : ""}`,
  });
  return NextResponse.json({ shoot: dto, warnings }, { status: 201 });
}
