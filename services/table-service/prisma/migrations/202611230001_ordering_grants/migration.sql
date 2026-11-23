CREATE TABLE "OrderingGrant" (
 "id" UUID PRIMARY KEY,
 "diningSessionId" UUID NOT NULL REFERENCES "DiningSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "tokenHash" CHAR(64) NOT NULL UNIQUE CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
 "fulfillment" VARCHAR(12) NOT NULL CHECK ("fulfillment" IN ('DINE_IN','TAKEAWAY')),
 "expiresAt" TIMESTAMPTZ(3) NOT NULL,
 "revokedAt" TIMESTAMPTZ(3),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OrderingGrant_diningSessionId_idx" ON "OrderingGrant"("diningSessionId");
