// The one place a booking is changed: used by the edit API and by reschedule-request approval.
import type { z } from "zod";
import { writeAudit } from "./audit";
import type { CurrentUser } from "./auth";
import { clashMessage } from "./clash-message";
import { clashKey, isClash } from "./conflicts";
import { db } from "./db";
import { fmtShort, fmtTimeRange, fromDbDate, toDbDate, ymd } from "./dates";
import { canMoveToPast, needsRescheduleRequest } from "./permissions";
import { resolveStatus } from "./shoot-status";
import { checkConflicts, getShoot, shootInclude, toShootDTO } from "./shoots";
import type { ShootPatch } from "./validators";

const STATUS_WORD = { PLANNED: "planned", RESCHEDULED: "rescheduled", CANCELLED: "cancelled", DATE_HOLD: "a date hold (tentative)", BACKDATED_RESCHEDULED: "back dated rescheduled" } as const;
const TYPE_WORD = { SOCIAL_MEDIA: "Social Media", REAL_TIME_VISIT: "Real Time Visit" } as const;

const fail = (error: string, status: number) => ({ ok: false as const, status, body: { error } });

export async function updateShoot(user: CurrentUser, id: string, patch: z.infer<typeof ShootPatch>, opts: { requestedBy?: string } = {}) {
  const before = await getShoot(id);
  if (!before) return fail("Shoot not found", 404);
  const prev = toShootDTO(before);
  if (needsRescheduleRequest(user.role, prev.date, ymd(new Date()))) {
    return fail("This booking's date has passed. Send a reschedule request for an Admin to approve.", 403);
  }
  // Cancelling is final: a cancelled shoot can't go back to Planned/Rescheduled.
  if (prev.status === "CANCELLED" && patch.status && patch.status !== "CANCELLED") {
    return fail("A cancelled shoot can't be restored. Create a new shoot instead.", 400);
  }

  // Resulting times must still be ordered even when only one side is patched.
  const nextStart = patch.startTime !== undefined ? patch.startTime : prev.startTime;
  const nextEnd = patch.endTime !== undefined ? patch.endTime : prev.endTime;
  if (nextStart && nextEnd && nextEnd <= nextStart) {
    return fail("End time must be after start time", 400);
  }
  if (nextEnd && !nextStart) {
    return fail("Add a start time, or clear the end time", 400);
  }

  let brandName = prev.brandName;
  if (patch.brandId && patch.brandId !== prev.brandId) {
    const brand = await db.brand.findUnique({ where: { id: patch.brandId } });
    if (!brand) return fail("Brand not found", 400);
    brandName = brand.name;
  }

  const dateChanged = patch.date !== undefined && patch.date !== prev.date;
  const today = ymd(new Date());
  if (dateChanged && patch.date! < today && !canMoveToPast(user.role, prev.date, today)) {
    return fail("A shoot can't be moved to a past date", 400);
  }
  const status = resolveStatus({
    prev: prev.status,
    requested: patch.status ?? prev.status,
    dateChanged,
    timeChanged: nextStart !== prev.startTime || nextEnd !== prev.endTime,
    usedReschedule: !!patch.reschedule,
    wasPast: prev.date < today,
    isAdmin: user.role === "ADMIN",
  });
  // Only the rule above can make a booking back dated; it can't be chosen directly.
  if (status === "BACKDATED_RESCHEDULED" && prev.status !== status && !dateChanged && !patch.reschedule) {
    return fail("That status can't be set directly", 400);
  }
  const backdated = status === "BACKDATED_RESCHEDULED" && (dateChanged || !!patch.reschedule);

  const nextResourceIds = patch.resourceIds ? [...new Set(patch.resourceIds)] : prev.resources.map((r) => r.id);
  const prevIds = new Set(prev.resources.map((r) => r.id));
  const added = nextResourceIds.filter((r) => !prevIds.has(r));
  const removed = [...prevIds].filter((r) => !nextResourceIds.includes(r));

  const nextDate = patch.date ?? prev.date;
  const warnings =
    status === "CANCELLED"
      ? { dateShoots: [], resourceConflicts: [] }
      : await checkConflicts({
          date: nextDate,
          brandId: patch.brandId ?? prev.brandId,
          shootType: patch.shootType ?? prev.shootType,
          location: patch.location !== undefined ? patch.location : prev.location,
          locationPlaceId: patch.locationPlaceId !== undefined ? patch.locationPlaceId : prev.locationPlaceId,
          startTime: nextStart,
          endTime: nextEnd,
          resourceIds: nextResourceIds,
          excludeShootId: id,
        });

  // Block only clashes this edit would create, so older overlapping data can still be
  // edited (e.g. notes) without first being untangled.
  const clashes = warnings.resourceConflicts.filter(isClash);
  if (clashes.length) {
    const existing =
      prev.status === "CANCELLED"
        ? new Set<string>()
        : new Set(
            (
              await checkConflicts({
                date: prev.date,
                brandId: prev.brandId,
                shootType: prev.shootType,
                location: prev.location,
                locationPlaceId: prev.locationPlaceId,
                startTime: prev.startTime,
                endTime: prev.endTime,
                resourceIds: prev.resources.map((r) => r.id),
                excludeShootId: id,
              })
            ).resourceConflicts
              .filter(isClash)
              .map(clashKey),
          );
    const fresh = clashes.filter((c) => !existing.has(clashKey(c)));
    if (fresh.length) {
      return { ok: false as const, status: 409, body: { error: clashMessage(fresh, nextDate), code: "RESOURCE_CLASH", clashes: fresh } };
    }
  }

  const updated = await db.$transaction(async (tx) => {
    if (removed.length) await tx.shootAssignment.deleteMany({ where: { shootId: id, resourceId: { in: removed } } });
    if (added.length) {
      await tx.shootAssignment.createMany({ data: added.map((resourceId) => ({ shootId: id, resourceId, createdById: user.id })) });
    }
    return tx.shoot.update({
      where: { id },
      data: {
        brandId: patch.brandId,
        shootType: patch.shootType,
        date: patch.date ? toDbDate(patch.date) : undefined,
        startTime: patch.startTime,
        endTime: patch.endTime,
        location: patch.location,
        locationLat: patch.locationLat,
        locationLng: patch.locationLng,
        locationPlaceId: patch.locationPlaceId,
        notes: patch.notes,
        status,
        updatedById: user.id,
      },
      include: shootInclude,
    });
  });
  const dto = toShootDTO(updated);

  // Human-readable audit lines (Handbook §8.5).
  const who = user.name;
  const label = `${brandName} shoot`;
  const lines: { action: string; summary: string; diff?: object }[] = [];
  const asked = opts.requestedBy ? ` (requested by ${opts.requestedBy})` : "";
  if (backdated) {
    const moved = dateChanged ? `${fmtShort(prev.date)} → ${fmtShort(dto.date)}` : fmtShort(dto.date);
    lines.push({ action: "SHOOT_BACKDATED", summary: `${who} back dated rescheduled ${label} — ${moved}${asked}`, diff: { from: prev.date, to: dto.date } });
  } else if (dateChanged) {
    lines.push({ action: "SHOOT_MOVED", summary: `${who} changed ${label} date — ${fmtShort(prev.date)} → ${fmtShort(dto.date)}${asked}`, diff: { from: prev.date, to: dto.date } });
  }
  if (status !== prev.status && !backdated && !(dateChanged && status === "RESCHEDULED")) {
    lines.push({
      action: "SHOOT_STATUS",
      summary:
        prev.status === "DATE_HOLD" && status !== "CANCELLED"
          ? `${who} confirmed the ${label} date — ${fmtShort(dto.date)}`
          : `${who} marked ${label} — ${fmtShort(dto.date)} as ${STATUS_WORD[status]}`,
    });
  }
  const resName = async (ids: string[]) =>
    (await db.resource.findMany({ where: { id: { in: ids } }, select: { name: true } })).map((r) => r.name).join(", ");
  if (added.length) lines.push({ action: "RESOURCE_ASSIGNED", summary: `${who} assigned ${await resName(added)} to ${label}` });
  if (removed.length) lines.push({ action: "RESOURCE_UNASSIGNED", summary: `${who} removed ${await resName(removed)} from ${label}` });
  const changed: string[] = [];
  if (brandName !== prev.brandName) changed.push(`brand ${prev.brandName} → ${brandName}`);
  if (dto.shootType !== prev.shootType) changed.push(`type → ${TYPE_WORD[dto.shootType]}`);
  if (dto.startTime !== prev.startTime || dto.endTime !== prev.endTime) changed.push(`time → ${fmtTimeRange(dto.startTime, dto.endTime) || "no time"}`);
  if (dto.location !== prev.location || dto.locationPlaceId !== prev.locationPlaceId || dto.locationLat !== prev.locationLat) changed.push("location");
  if (dto.notes !== prev.notes) changed.push("notes");
  if (changed.length) lines.push({ action: "SHOOT_UPDATED", summary: `${who} updated ${label} — ${changed.join(", ")}` });
  for (const l of lines) {
    await writeAudit({ actorId: user.id, entity: "shoot", entityId: id, action: l.action, summary: l.summary, diff: l.diff as never });
  }

  return { ok: true as const, status: 200, body: { shoot: dto, warnings, previousDate: fromDbDate(before.date) } };
}
