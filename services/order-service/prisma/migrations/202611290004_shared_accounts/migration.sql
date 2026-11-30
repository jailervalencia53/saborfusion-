CREATE TABLE "SharedCharge" (
 "id" uuid PRIMARY KEY REFERENCES "Checkout"(id) ON DELETE RESTRICT,
 "sessionId" uuid NOT NULL, "tableId" uuid NOT NULL, "tableNumber" integer NOT NULL,
 "ownerGrantId" uuid NOT NULL, "totalCents" bigint NOT NULL CHECK ("totalCents">0),
 "status" varchar(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PAID','CANCELLED')),
 "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "SharedCharge_sessionId_status_idx" ON "SharedCharge"("sessionId",status);
CREATE TABLE "SharedUnit" (
 id uuid PRIMARY KEY, "chargeId" uuid NOT NULL REFERENCES "SharedCharge"(id) ON DELETE RESTRICT,
 "productId" uuid NOT NULL, name varchar(150) NOT NULL, ordinal integer NOT NULL CHECK(ordinal>0),
 "priceCents" bigint NOT NULL CHECK("priceCents">0), UNIQUE("chargeId","productId",ordinal)
);
CREATE TABLE "SharedPart" (
 id uuid PRIMARY KEY, "sessionId" uuid NOT NULL, "planId" uuid NOT NULL, "creatorGrantId" uuid NOT NULL,
 "ownerGrantId" uuid, method varchar(16) CHECK(method IN ('CASH','YAPE','CARD')),
 status varchar(16) NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','RESERVED','PAID','CANCELLED','EXPIRED')),
 "amountCents" bigint NOT NULL CHECK("amountCents">0), "expiresAt" timestamptz(3) NOT NULL,
 "paidAt" timestamptz(3), "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 CHECK((status='PAID' AND "paidAt" IS NOT NULL AND "ownerGrantId" IS NOT NULL AND method IS NOT NULL) OR (status<>'PAID' AND "paidAt" IS NULL))
);
CREATE INDEX "SharedPart_sessionId_status_expiresAt_idx" ON "SharedPart"("sessionId",status,"expiresAt");
CREATE TABLE "SharedAllocation" (
 "partId" uuid NOT NULL REFERENCES "SharedPart"(id) ON DELETE RESTRICT,
 "unitId" uuid NOT NULL REFERENCES "SharedUnit"(id) ON DELETE RESTRICT,
 "amountCents" bigint NOT NULL CHECK("amountCents">0), PRIMARY KEY("partId","unitId")
);
CREATE TABLE "SharedOperation" (
 id uuid PRIMARY KEY, "sessionId" uuid NOT NULL, actor varchar(150) NOT NULL, key uuid NOT NULL,
 hash char(64) NOT NULL, action varchar(24) NOT NULL, result jsonb NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(), UNIQUE(actor,key)
);
CREATE INDEX "SharedOperation_sessionId_createdAt_idx" ON "SharedOperation"("sessionId","createdAt");
CREATE TABLE "SharedDocumentPayment" (
 id uuid PRIMARY KEY, "documentId" uuid NOT NULL REFERENCES "DemoDocument"(id) ON DELETE RESTRICT,
 "partId" uuid NOT NULL UNIQUE REFERENCES "SharedPart"(id) ON DELETE RESTRICT,
 "amountCents" bigint NOT NULL CHECK("amountCents">0)
);
-- Defensive enforcement in addition to the per-visit application lock.
CREATE FUNCTION shared_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE price bigint; used bigint; session_id uuid; charge_status text;
BEGIN
 SELECT u."priceCents",c."sessionId",c.status INTO price,session_id,charge_status FROM "SharedUnit" u JOIN "SharedCharge" c ON c.id=u."chargeId" WHERE u.id=NEW."unitId" FOR UPDATE OF u;
 IF charge_status<>'OPEN' OR NOT EXISTS(SELECT 1 FROM "SharedPart" p WHERE p.id=NEW."partId" AND p."sessionId"=session_id AND p.status='AVAILABLE') THEN RAISE EXCEPTION 'invalid allocation'; END IF;
 SELECT COALESCE(sum(a."amountCents"),0) INTO used FROM "SharedAllocation" a JOIN "SharedPart" p ON p.id=a."partId" WHERE a."unitId"=NEW."unitId" AND p.status IN ('AVAILABLE','RESERVED','PAID');
 IF used+NEW."amountCents">price THEN RAISE EXCEPTION 'unit overallocated'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER shared_allocation_guard BEFORE INSERT ON "SharedAllocation" FOR EACH ROW EXECUTE FUNCTION shared_allocation_guard();
CREATE FUNCTION shared_payment_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF OLD.status='PAID' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'confirmed payment is immutable'; END IF; RETURN NEW; END $$;
CREATE TRIGGER shared_payment_immutable BEFORE UPDATE ON "SharedPart" FOR EACH ROW EXECUTE FUNCTION shared_payment_immutable();
