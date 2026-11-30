CREATE TYPE "DemoDocumentKind" AS ENUM ('BOLETA','FACTURA','PREBILL');
CREATE TYPE "DemoDocumentStatus" AS ENUM ('ISSUED','VOID');
CREATE TABLE "DemoDocument" (
 "id" UUID PRIMARY KEY, "kind" "DemoDocumentKind" NOT NULL, "series" VARCHAR(24) NOT NULL,
 "number" BIGINT NOT NULL CHECK ("number">0), "status" "DemoDocumentStatus" NOT NULL DEFAULT 'ISSUED',
 "ownerGrantId" UUID, "diningSessionId" UUID NOT NULL, "tableId" UUID NOT NULL, "tableNumber" INTEGER NOT NULL,
 "totalCents" BIGINT NOT NULL CHECK ("totalCents">=0), "paidCents" BIGINT NOT NULL CHECK ("paidCents">=0),
 "balanceCents" BIGINT NOT NULL CHECK ("balanceCents">=0 AND "balanceCents"="totalCents"-"paidCents"),
 "snapshot" JSONB NOT NULL, "issuedAt" TIMESTAMPTZ(3) NOT NULL, "actorScope" VARCHAR(150) NOT NULL,
 "idempotencyKey" UUID NOT NULL, "requestHash" CHAR(64) NOT NULL,
 CONSTRAINT "DemoDocument_paid_final" CHECK ("kind"='PREBILL' OR ("totalCents">0 AND "paidCents"="totalCents" AND "ownerGrantId" IS NOT NULL))
);
CREATE UNIQUE INDEX "DemoDocument_series_number_key" ON "DemoDocument"("series","number");
CREATE UNIQUE INDEX "DemoDocument_actorScope_idempotencyKey_key" ON "DemoDocument"("actorScope","idempotencyKey");
CREATE INDEX "DemoDocument_ownerGrantId_issuedAt_idx" ON "DemoDocument"("ownerGrantId","issuedAt");
CREATE INDEX "DemoDocument_diningSessionId_issuedAt_idx" ON "DemoDocument"("diningSessionId","issuedAt");
CREATE INDEX "DemoDocument_issuedAt_id_idx" ON "DemoDocument"("issuedAt","id");
CREATE TABLE "DocumentSequence" ("series" VARCHAR(24) PRIMARY KEY,"value" BIGINT NOT NULL DEFAULT 0 CHECK ("value">=0));
CREATE TABLE "DocumentPayment" (
 "id" UUID PRIMARY KEY,"documentId" UUID NOT NULL REFERENCES "DemoDocument"("id") ON DELETE RESTRICT,
 "checkoutId" UUID NOT NULL REFERENCES "Checkout"("id") ON DELETE RESTRICT,"amountCents" BIGINT NOT NULL CHECK ("amountCents">0)
);
CREATE UNIQUE INDEX "DocumentPayment_checkoutId_key" ON "DocumentPayment"("checkoutId");
CREATE TABLE "DocumentOrder" (
 "documentId" UUID NOT NULL REFERENCES "DemoDocument"("id") ON DELETE RESTRICT,
 "orderId" UUID NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT, PRIMARY KEY ("documentId","orderId")
);
CREATE INDEX "DocumentOrder_orderId_idx" ON "DocumentOrder"("orderId");
CREATE TABLE "DocumentAudit" (
 "id" UUID PRIMARY KEY,"documentId" UUID NOT NULL REFERENCES "DemoDocument"("id") ON DELETE RESTRICT,
 "action" VARCHAR(24) NOT NULL,"actorRole" VARCHAR(16) NOT NULL,"actorId" VARCHAR(128) NOT NULL,
 "reason" VARCHAR(300),"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DocumentAudit_documentId_createdAt_idx" ON "DocumentAudit"("documentId","createdAt");
-- Un documento emitido conserva su contenido. Solo cambia su estado por el procedimiento auditado.
CREATE FUNCTION protect_demo_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN
   RAISE EXCEPTION 'Issued document content is immutable';
 END IF;
 IF OLD.status='VOID' AND NEW.status<>'VOID' THEN RAISE EXCEPTION 'A void document cannot be reopened'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "DemoDocument_immutable" BEFORE UPDATE ON "DemoDocument" FOR EACH ROW EXECUTE FUNCTION protect_demo_document();
