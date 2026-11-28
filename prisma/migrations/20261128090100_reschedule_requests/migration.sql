-- Reschedule requests, approved or rejected by an Admin.
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "RescheduleRequest" (
    "id" TEXT NOT NULL,
    "shootId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "fromDate" DATE NOT NULL,
    "fromStartTime" TEXT,
    "fromEndTime" TEXT,
    "toDate" DATE NOT NULL,
    "toStartTime" TEXT,
    "toEndTime" TEXT,
    "reason" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RescheduleRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RescheduleRequest_shootId_idx" ON "RescheduleRequest"("shootId");
CREATE INDEX "RescheduleRequest_status_idx" ON "RescheduleRequest"("status");
-- Only one request can be waiting per booking.
CREATE UNIQUE INDEX "RescheduleRequest_one_pending_per_shoot" ON "RescheduleRequest"("shootId") WHERE "status" = 'PENDING';

ALTER TABLE "RescheduleRequest" ADD CONSTRAINT "RescheduleRequest_shootId_fkey" FOREIGN KEY ("shootId") REFERENCES "Shoot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
