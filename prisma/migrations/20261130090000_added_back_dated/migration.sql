-- Marks bookings an Admin added after their date had passed.
ALTER TABLE "Shoot" ADD COLUMN "addedBackDated" BOOLEAN NOT NULL DEFAULT false;
