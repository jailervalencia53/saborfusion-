ALTER TABLE "KitchenTicket" ADD COLUMN "receivedAt" TIMESTAMPTZ(3);
CREATE TABLE "ReceiptOutbox" (
 "id" UUID PRIMARY KEY,"orderId" UUID NOT NULL UNIQUE,
 "occurredAt" TIMESTAMPTZ(3) NOT NULL,"publishedAt" TIMESTAMPTZ(3),
 "attempts" INTEGER NOT NULL DEFAULT 0,
 "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ReceiptOutbox_publishedAt_nextAttemptAt_idx" ON "ReceiptOutbox"("publishedAt","nextAttemptAt");
-- Old tickets retain NULL: no invented receipt timestamp.
