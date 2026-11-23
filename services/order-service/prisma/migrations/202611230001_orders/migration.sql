CREATE TYPE "OrderStatus" AS ENUM ('PENDING','ACCEPTED','PREPARING','READY','DELIVERED','CANCELLED');
CREATE TYPE "Fulfillment" AS ENUM ('DINE_IN','TAKEAWAY');
CREATE TABLE "Order" (
 "id" UUID PRIMARY KEY,"clientGrantId" UUID NOT NULL,"diningSessionId" UUID NOT NULL,"tableId" UUID NOT NULL,"tableNumber" INTEGER NOT NULL,
 "fulfillment" "Fulfillment" NOT NULL,"status" "OrderStatus" NOT NULL DEFAULT 'PENDING',"notes" VARCHAR(300) NOT NULL DEFAULT '',
 "totalCents" BIGINT NOT NULL CHECK ("totalCents">0 AND "totalCents"<=49499999995050),"idempotencyKey" UUID NOT NULL,"requestHash" CHAR(64) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "Order_clientGrantId_idempotencyKey_key" ON "Order"("clientGrantId","idempotencyKey");
CREATE INDEX "Order_diningSessionId_createdAt_idx" ON "Order"("diningSessionId","createdAt");
CREATE TABLE "OrderItem" (
 "id" UUID PRIMARY KEY,"orderId" UUID NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,"productId" UUID NOT NULL,
 "name" VARCHAR(150) NOT NULL,"notes" VARCHAR(300) NOT NULL DEFAULT '',"quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 99),
 "unitPriceCents" BIGINT NOT NULL CHECK ("unitPriceCents" BETWEEN 1 AND 9999999999),"subtotalCents" BIGINT NOT NULL CHECK ("subtotalCents"="quantity"*"unitPriceCents")
);
CREATE UNIQUE INDEX "OrderItem_orderId_productId_key" ON "OrderItem"("orderId","productId");
CREATE TABLE "OutboxEvent" (
 "id" UUID PRIMARY KEY,"orderId" UUID NOT NULL,"type" VARCHAR(50) NOT NULL,"payload" JSONB NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"publishedAt" TIMESTAMPTZ(3),"attempts" INTEGER NOT NULL DEFAULT 0,
 "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OutboxEvent_publishedAt_nextAttemptAt_idx" ON "OutboxEvent"("publishedAt","nextAttemptAt");
