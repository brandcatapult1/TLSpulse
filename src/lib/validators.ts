import { z } from "zod";
import { normalizeEmail, normalizePhone } from "./contact";
import { isYmd } from "./dates";
import { sanitizeNotes } from "./rich-text-sanitize";

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM")
  .nullish()
  .or(z.literal(""))
  .transform((v) => v || null);

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const coord = (min: number, max: number) => z.number().min(min).max(max).nullish().transform((v) => v ?? null);

const shootFields = {
  locationLat: coord(-90, 90),
  locationLng: coord(-180, 180),
  locationPlaceId: z
    .string()
    .max(300)
    .nullish()
    .transform((v) => v || null),
  brandId: z.string().min(1, "Pick a brand"),
  shootType: z.enum(["SOCIAL_MEDIA", "REAL_TIME_VISIT"]),
  date: z.string().refine(isYmd, "Pick a date"),
  startTime: time,
  endTime: time,
  location: optText(200),
  // Rich text (HTML) from the notes editor, cleaned before storage.
  notes: z
    .string()
    .max(20000)
    .nullish()
    .transform((v) => sanitizeNotes(v)),
  resourceIds: z.array(z.string().min(1)).max(50),
  status: z.enum(["PLANNED", "RESCHEDULED", "CANCELLED", "DATE_HOLD", "BACKDATED_RESCHEDULED"]),
};

function endAfterStart(v: { startTime?: string | null; endTime?: string | null }) {
  return !(v.startTime && v.endTime) || v.endTime > v.startTime;
}
const endMsg = { message: "End time must be after start time", path: ["endTime"] };
const needsStart = (v: { startTime?: string | null; endTime?: string | null }) => !v.endTime || !!v.startTime || v.startTime === undefined;
const needsStartMsg = { message: "Add a start time, or clear the end time", path: ["startTime"] };

export const ShootCreate = z
  .object({ ...shootFields, resourceIds: shootFields.resourceIds.default([]), status: shootFields.status.exclude(["BACKDATED_RESCHEDULED"]).optional() })
  .refine(endAfterStart, endMsg)
  .refine((v) => !v.endTime || !!v.startTime, needsStartMsg);

export const ShootPatch = z
  .object(shootFields)
  .partial()
  // Set when the Reschedule action was used, so a time-only change counts as a reschedule.
  .extend({ reschedule: z.boolean().optional() })
  .refine(endAfterStart, endMsg).refine(needsStart, needsStartMsg);

export const ConflictCheck = z.object({
  date: z.string().refine(isYmd),
  brandId: z.string().nullish(),
  location: z.string().max(200).nullish(),
  locationPlaceId: z.string().max(300).nullish(),
  shootType: z.enum(["SOCIAL_MEDIA", "REAL_TIME_VISIT"]).nullish(),
  startTime: time,
  endTime: time,
  resourceIds: z.array(z.string()).default([]),
  excludeShootId: z.string().nullish(),
});

export const RescheduleRequestCreate = z
  .object({
    shootId: z.string().min(1),
    date: shootFields.date,
    startTime: time,
    endTime: time,
    reason: z.string().trim().min(1, "Add a reason for the request").max(500, "Reason must be 500 characters or fewer"),
  })
  .refine(endAfterStart, endMsg)
  .refine((v) => !v.endTime || !!v.startTime, needsStartMsg);

export const RescheduleDecision = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  note: optText(500),
});

export const BrandInput = z.object({
  name: z.string().trim().min(1, "Brand name is required").max(120),
  companyGroup: optText(120),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export const TeamInput = z.object({
  name: z.string().trim().min(1, "Team name is required").max(80),
  type: z.enum(["INTERNAL", "EXTERNAL"], { message: "Choose Internal or External" }),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export const ResourceInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  role: z.string().trim().min(1, "Role is required").max(80),
  email: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .refine((v) => !v || !!normalizeEmail(v), "Enter a valid email")
    .transform((v) => normalizeEmail(v)),
  phone: z
    .string()
    .trim()
    .max(30)
    .nullish()
    .refine((v) => !v || !!normalizePhone(v), "Enter a valid phone number")
    .transform((v) => normalizePhone(v)),
  teamId: z.string().min(1, "Pick a team"),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export const UserCreate = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  role: z.enum(["ADMIN", "USER"]).default("USER"),
});

export const UserPatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  role: z.enum(["ADMIN", "USER"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  resetPassword: z.boolean().optional(),
});

export function firstError(e: z.ZodError) {
  return e.issues[0]?.message ?? "Invalid input";
}
