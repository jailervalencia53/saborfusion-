CREATE TABLE "OrderStatusEvent" (
 "id" UUID PRIMARY KEY,
 "orderId" UUID NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT,
 "status" "OrderStatus" NOT NULL,
 "version" INTEGER NOT NULL CHECK ("version" >= 0),
 "occurredAt" TIMESTAMPTZ(3) NOT NULL,
 UNIQUE ("orderId","version")
);
-- No backfill: previous transition dates are unknown.
