CREATE TYPE "TicketStatus" AS ENUM ('PENDING','PREPARING','READY');
CREATE TABLE "KitchenTicket" (
 "id" UUID PRIMARY KEY,"tableNumber" INTEGER NOT NULL CHECK ("tableNumber" BETWEEN 1 AND 999),
 "fulfillment" VARCHAR(12) NOT NULL CHECK ("fulfillment" IN ('DINE_IN','TAKEAWAY')),
 "status" "TicketStatus" NOT NULL,"orderStatus" VARCHAR(12) NOT NULL,"orderVersion" INTEGER NOT NULL CHECK ("orderVersion">=0),
 "active" BOOLEAN NOT NULL DEFAULT TRUE,"notes" VARCHAR(300) NOT NULL,"items" JSONB NOT NULL,
 "orderedAt" TIMESTAMPTZ(3) NOT NULL,"updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "KitchenTicket_active_status_orderedAt_idx" ON "KitchenTicket"("active","status","orderedAt");
CREATE TABLE "InboxEvent" ("id" UUID PRIMARY KEY,"orderId" UUID NOT NULL,"receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "InboxEvent_orderId_idx" ON "InboxEvent"("orderId");
