ALTER TABLE "DiningSession" ADD COLUMN "guestCount" INTEGER;
ALTER TABLE "DiningSession" ADD CONSTRAINT "DiningSession_guestCount_check"
  CHECK ("guestCount" IS NULL OR "guestCount" BETWEEN 1 AND 30);
