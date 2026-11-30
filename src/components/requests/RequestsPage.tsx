"use client";

import clsx from "clsx";
import { ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { fmtLong, fmtTimeRange, ymd } from "@/lib/dates";
import type { RequestStatus, RescheduleRequestDTO } from "@/lib/types";
import { STATUS_META, TYPE_META } from "@/lib/ui-meta";
import { Dialog } from "../Overlay";
import { useToast } from "../Toast";
import { Button, EmptyState, Label, PageHeader, Pill, Skeleton, Textarea } from "../ui";

/** Fired after a request is sent or decided, so the sidebar count updates. */
export const REQUESTS_CHANGED = "tlsp:requests-changed";

const REQUEST_META: Record<RequestStatus, { label: string; pill: string }> = {
  PENDING: { label: "Waiting for approval", pill: "bg-warn-bg text-warn" },
  APPROVED: { label: "Approved", pill: "bg-ok/10 text-ok" },
  REJECTED: { label: "Rejected", pill: "bg-danger/10 text-danger" },
};

const slot = (s: { date: string; startTime: string | null; endTime: string | null }) =>
  `${fmtLong(s.date)}${s.startTime ? ` · ${fmtTimeRange(s.startTime, s.endTime)}` : " · no time"}`;
const same = (a: RescheduleRequestDTO["from"], b: RescheduleRequestDTO["from"]) => a.date === b.date && a.startTime === b.startTime && a.endTime === b.endTime;
const stamp = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function RequestsPage({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const [requests, setRequests] = useState<RescheduleRequestDTO[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<RescheduleRequestDTO | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(() => api<{ requests: RescheduleRequestDTO[] }>("/api/reschedule-requests").then((r) => setRequests(r.requests)), []);
  useEffect(() => {
    load().catch((e) => toast(e.message, "error"));
  }, [load, toast]);

  async function decide(r: RescheduleRequestDTO, decision: "APPROVE" | "REJECT", why?: string) {
    setBusy(r.id);
    try {
      await api(`/api/reschedule-requests/${r.id}`, { method: "PATCH", body: { decision, note: why || null } });
      toast(decision === "APPROVE" ? `${r.brandName} moved to ${slot(r.to)}` : "Request rejected");
      setRejecting(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
      await load().catch(() => {});
      window.dispatchEvent(new Event(REQUESTS_CHANGED));
    }
  }

  const waiting = requests?.filter((r) => r.status === "PENDING").length ?? 0;
  const today = ymd(new Date());

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <PageHeader
        title="Reschedule requests"
        subtitle={isAdmin ? `${waiting} waiting for your decision. Approving moves the booking.` : "Requests you've sent. To send one, open a past booking on the calendar."}
      />
      {!requests ? (
        <Skeleton className="h-48" />
      ) : requests.length === 0 ? (
        <EmptyState title="No requests yet" hint={isAdmin ? "New reschedule requests will appear here." : "Open a past booking and choose Request Reschedule."} />
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id} className={clsx("rounded-2xl border p-4", r.status === "PENDING" ? "border-warn/40" : "border-line")}>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/?m=${r.current.date.slice(0, 7)}&shoot=${r.shootId}`} className="font-semibold hover:underline">
                  {r.brandName}
                </Link>
                <Pill className={TYPE_META[r.shootType].pill}>{TYPE_META[r.shootType].short}</Pill>
                <Pill className={clsx("ml-auto", REQUEST_META[r.status].pill)}>{REQUEST_META[r.status].label}</Pill>
              </div>
              <div className="tabular mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">{slot(r.from)}</span>
                <ArrowRight size={14} className="text-muted" />
                <span className="font-medium">{slot(r.to)}</span>
              </div>
              <p className="mt-2 rounded-lg bg-soft px-3 py-2 text-sm whitespace-pre-wrap">{r.reason}</p>
              <p className="mt-2 text-xs text-muted">
                Requested by {r.requestedBy}, {stamp(r.createdAt)}
                {r.decidedAt && ` · ${r.status === "APPROVED" ? "Approved" : "Rejected"} by ${r.decidedBy}, ${stamp(r.decidedAt)}`}
              </p>
              {r.decisionNote && <p className="mt-1 text-xs">Admin note: {r.decisionNote}</p>}
              {r.status === "PENDING" && r.current.status === "CANCELLED" && <p className="mt-2 text-xs font-medium text-danger">This booking has since been cancelled.</p>}
              {r.status === "PENDING" && !same(r.from, r.current) && <p className="mt-2 text-xs font-medium text-warn">The booking has changed since this request. It is now {slot(r.current)}.</p>}
              {isAdmin && r.status === "PENDING" && (
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  {r.current.date < today && (
                    <span className={clsx("mr-auto text-xs", STATUS_META.BACKDATED_RESCHEDULED.text)}>Past booking: approving marks it Back Dated Rescheduled.</span>
                  )}
                  <Button
                    variant="outline"
                    className="text-danger"
                    disabled={busy === r.id}
                    onClick={() => {
                      setNote("");
                      setRejecting(r);
                    }}
                  >
                    <X size={15} /> Reject
                  </Button>
                  <Button disabled={busy === r.id || r.current.status === "CANCELLED"} onClick={() => decide(r, "APPROVE")}>
                    <Check size={15} /> Approve
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title="Reject this request?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              Keep it
            </Button>
            <Button variant="danger" disabled={!!busy} onClick={() => rejecting && decide(rejecting, "REJECT", note)}>
              Reject
            </Button>
          </>
        }
      >
        <Label htmlFor="note">
          Note to the requester <span className="font-normal text-muted">(optional)</span>
        </Label>
        <Textarea id="note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </Dialog>
    </div>
  );
}
