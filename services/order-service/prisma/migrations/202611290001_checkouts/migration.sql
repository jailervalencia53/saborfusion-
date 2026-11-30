CREATE TYPE "CheckoutMethod" AS ENUM ('DEMO_DIGITAL','CASH');
CREATE TYPE "CheckoutStatus" AS ENUM ('PENDING','PAID','CANCELLED','EXPIRED');
CREATE TABLE "Checkout" (
 "id" UUID PRIMARY KEY, "clientGrantId" UUID NOT NULL, "diningSessionId" UUID NOT NULL,
 "tableId" UUID NOT NULL, "tableNumber" INTEGER NOT NULL,
 "method" "CheckoutMethod" NOT NULL, "status" "CheckoutStatus" NOT NULL DEFAULT 'PENDING',
 "isDemo" BOOLEAN NOT NULL DEFAULT true CHECK ("isDemo" = true),
 "totalCents" BIGINT NOT NULL CHECK ("totalCents" > 0 AND "totalCents" <= 9007199254740991),
 "receivedCents" BIGINT, "changeCents" BIGINT,
 "request" JSONB NOT NULL, "snapshot" JSONB NOT NULL, "requestHash" CHAR(64) NOT NULL,
 "idempotencyKey" UUID NOT NULL, "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "paidAt" TIMESTAMPTZ(3),
 "orderId" UUID UNIQUE REFERENCES "Order"("id") ON DELETE RESTRICT,
 UNIQUE ("clientGrantId","idempotencyKey"),
 CHECK (("status" = 'PAID') = ("orderId" IS NOT NULL AND "paidAt" IS NOT NULL)),
 CHECK ("receivedCents" IS NULL OR ("receivedCents" >= "totalCents" AND "changeCents" = "receivedCents" - "totalCents"))
);
CREATE INDEX "Checkout_tableId_status_expiresAt_idx" ON "Checkout"("tableId","status","expiresAt");
CREATE INDEX "Checkout_diningSessionId_status_idx" ON "Checkout"("diningSessionId","status");
CREATE TABLE "SessionCheckoutGate" ("sessionId" UUID PRIMARY KEY,"blocked" BOOLEAN NOT NULL DEFAULT false);
