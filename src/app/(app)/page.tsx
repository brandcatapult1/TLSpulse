import { Suspense } from "react";
import { CalendarApp } from "@/components/calendar/CalendarApp";
import { requireUserPage } from "@/lib/auth";
import { can } from "@/lib/permissions";

export default async function CalendarPage() {
  const user = await requireUserPage();
  return (
    <Suspense>
      <CalendarApp isAdmin={user.role === "ADMIN"} readOnly={!can(user.role, "shoot.edit")} canRequest={can(user.role, "shoot.requestReschedule")} isCrew={user.role === "CREW"} />
    </Suspense>
  );
}
