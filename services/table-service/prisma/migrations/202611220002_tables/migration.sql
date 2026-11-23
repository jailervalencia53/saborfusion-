CREATE TYPE "TableStatus" AS ENUM ('AVAILABLE','OCCUPIED','OUT_OF_SERVICE');
CREATE TYPE "DiningSessionStatus" AS ENUM ('OPEN','CLOSED','EXPIRED');
CREATE TABLE "Table" (
  "id" UUID PRIMARY KEY,
  "number" INTEGER NOT NULL CHECK ("number" BETWEEN 1 AND 999),
  "capacity" INTEGER NOT NULL CHECK ("capacity" BETWEEN 1 AND 30),
  "status" "TableStatus" NOT NULL DEFAULT 'AVAILABLE',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "qrTokenHash" CHAR(64),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Table_qr_hash_format" CHECK ("qrTokenHash" IS NULL OR "qrTokenHash" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "Table_number_key" ON "Table"("number");
CREATE UNIQUE INDEX "Table_qrTokenHash_key" ON "Table"("qrTokenHash");
CREATE INDEX "Table_active_status_idx" ON "Table"("active","status");
CREATE TABLE "DiningSession" (
  "id" UUID PRIMARY KEY,
  "tableId" UUID NOT NULL REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "DiningSessionStatus" NOT NULL DEFAULT 'OPEN',
  "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMPTZ(3),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "DiningSession_time_range" CHECK ("expiresAt" > "openedAt"),
  CONSTRAINT "DiningSession_closed_consistency" CHECK (("status"='OPEN' AND "closedAt" IS NULL) OR ("status"<>'OPEN' AND "closedAt" IS NOT NULL AND "closedAt">="openedAt"))
);
CREATE INDEX "DiningSession_tableId_openedAt_idx" ON "DiningSession"("tableId","openedAt");
CREATE INDEX "DiningSession_status_expiresAt_idx" ON "DiningSession"("status","expiresAt");
-- Prisma no representa índices parciales: conservar en futuras migraciones.
CREATE UNIQUE INDEX "DiningSession_one_open_per_table" ON "DiningSession"("tableId") WHERE "status"='OPEN';
