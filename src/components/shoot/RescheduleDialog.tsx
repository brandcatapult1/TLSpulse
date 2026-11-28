"use client";

import { CalendarClock, History } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtLong, fmtTimeRange, plusHour, ymd } from "@/lib/dates";
import { canMoveToPast } from "@/lib/permissions";
import type { ConflictReport, ShootDTO } from "@/lib/types";
import { useToast } from "../Toast";
import { Button, FormError, Input, Label, Textarea } from "../ui";
import { DateConflictNote, ResourceConflictNotes } from "./ConflictNotes";
import { MiniCalendar } from "./MiniCalendar";

export type NewSlot = { date: string; startTime: string | null; endTime: string | null };

/**
 * Pick a new date/time for a shoot. mode "save" reschedules right away (shoot details);
 * mode "apply" hands the new slot back to the edit form, which saves it with the other changes;
 * mode "request" sends it to an Admin to approve.
 */
export function RescheduleDialog({
  shoot,
  mode,
  isAdmin,
  savedDate,
  onClose,
  onSaved,
  onApply,
  onRequested,
}: {
  shoot: ShootDTO;
  mode: "save" | "apply" | "request";
  onRequested?: () => void;
  isAdmin: boolean;
  /** The booking's stored date, when `shoot` carries unsaved form values. */
  savedDate?: string;
  onClose: () => void;
  onSaved?: (s: ShootDTO) => void;
  onApply?: (slot: NewSlot) => void;
}) {
  const toast = useToast();
  const [date, setDate] = useState(shoot.date);
  const [start, setStart] = useState(shoot.startTime ?? "");
  const [end, setEnd] = useState(shoot.endTime ?? "");
  const [report, setReport] = useState<ConflictReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  const crew = shoot.resources.map((r) => r.id);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api<ConflictReport>("/api/conflicts/check", {
        body: {
          date,
          startTime: start || null,
          endTime: end || null,
          resourceIds: crew,
          excludeShootId: shoot.id,
          brandId: shoot.brandId,
          shootType: shoot.shootType,
          location: shoot.location,
          locationPlaceId: shoot.locationPlaceId ?? null,
        },
      })
        .then((r) => live && setReport(r))
        .catch(() => {});
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [date, start, end]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const today = ymd(new Date());
  const request = mode === "request";
  const wasPast = (savedDate ?? shoot.date) < today;
  // A past booking can be corrected to a past date by an Admin, directly or by approving a request.
  const allowPast = request ? wasPast : canMoveToPast(isAdmin ? "ADMIN" : "USER", savedDate ?? shoot.date, today);
  const backdating = !request && isAdmin && wasPast && shoot.status !== "DATE_HOLD";
  const Icon = backdating ? History : CalendarClock;
  const pastDate = !allowPast && date < today;
  const unchanged = date === shoot.date && (start || null) === shoot.startTime && (end || null) === shoot.endTime;
  const clash = (report?.resourceConflicts ?? []).some((c) => c.severity === "clash");
  const timeError = end && !start ? "Add a start time, or clear the end time." : start && end && end <= start ? "End time must be after start time." : null;
  const badTimes = !!timeError;

  async function confirm() {
    const slot = { date, startTime: start || null, endTime: end || null };
    if (mode === "apply") {
      onApply?.(slot);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (request) {
        await api("/api/reschedule-requests", { body: { shootId: shoot.id, ...slot, reason } });
        toast("Request sent for approval");
        onRequested?.();
        return;
      }
      const { shoot: s } = await api<{ shoot: ShootDTO }>(`/api/shoots/${shoot.id}`, { method: "PATCH", body: { ...slot, reschedule: true, status: shoot.status === "DATE_HOLD" ? "DATE_HOLD" : "RESCHEDULED" } });
      toast(`${s.brandName} ${s.status === "BACKDATED_RESCHEDULED" ? "back dated rescheduled" : "rescheduled"} to ${fmtLong(s.date)}${s.startTime ? `, ${fmtTimeRange(s.startTime, s.endTime)}` : ""}`);
      onSaved?.(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[65] grid place-items-center p-3">
      <div className="anim-fade absolute inset-0 bg-black/40" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={request ? "Request reschedule" : "Reschedule shoot"} className="anim-rise relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Icon size={18} className={backdating ? "text-backdated" : undefined} /> {request ? "Request reschedule:" : backdating ? "Back Dated Reschedule" : "Reschedule"} {shoot.brandName}
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          Currently {fmtLong(shoot.date)}
          {shoot.startTime ? ` · ${fmtTimeRange(shoot.startTime, shoot.endTime)}` : " · no time set"}
        </p>

        {backdating && <p className="mt-2 rounded-lg bg-backdated/10 px-3 py-2 text-xs text-backdated">This booking&apos;s date has passed. It will be marked Back Dated Rescheduled.</p>}

        <div className="mt-4 rounded-xl border border-line p-3">
          <MiniCalendar value={date} onChange={setDate} original={shoot.date} minDate={allowPast ? undefined : today} />
        </div>

        <div className="mt-4">
          <Label>
            New time <span className="font-normal text-muted">(optional)</span>
          </Label>
          <div className="flex items-center gap-2">
            <Input
              type="time"
              step={900}
              aria-label="New start time"
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                if (e.target.value && end && end <= e.target.value) setEnd(plusHour(e.target.value));
              }}
            />
            <span className="text-muted">—</span>
            <Input type="time" step={900} aria-label="New end time" min={start || undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          {timeError && <p className="mt-1 text-xs text-danger">{timeError}</p>}
        </div>

        <ResourceConflictNotes report={report} selected={crew} date={date} />
        <DateConflictNote report={report} date={date} />
        {request && (
          <div className="mt-4">
            <Label htmlFor="reason" required>
              Reason
            </Label>
            <Textarea id="reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Why does this booking need to move?" />
          </div>
        )}
        <FormError message={error} />

        <div className="mt-5 flex items-center justify-between gap-2">
          <p className="text-xs text-muted">{unchanged ? "Pick a new date or time." : `New: ${fmtLong(date)}${start ? ` · ${fmtTimeRange(start, end || null)}` : ""}`}</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={confirm} disabled={busy || unchanged || clash || badTimes || pastDate || !report || (request && !reason.trim())}>
              {request ? "Send request" : mode === "apply" ? "Use new date" : backdating ? "Back Date Reschedule" : "Reschedule"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
