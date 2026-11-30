CREATE TABLE "CustomerReview" (
 id uuid PRIMARY KEY, "grantId" uuid NOT NULL, "sessionId" uuid NOT NULL,
 kind varchar(16) NOT NULL CHECK(kind IN ('EXPERIENCE','PRODUCT')), "scopeId" uuid NOT NULL,
 "orderId" uuid NOT NULL REFERENCES "Order"(id) ON DELETE RESTRICT,
 "itemId" uuid REFERENCES "OrderItem"(id) ON DELETE RESTRICT, "productId" uuid,
 stars integer NOT NULL CHECK(stars BETWEEN 1 AND 5), comment varchar(1000) NOT NULL DEFAULT '',
 status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','HIDDEN')),
 "idempotencyKey" uuid NOT NULL, "requestHash" char(64) NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 UNIQUE("grantId",kind,"scopeId"), UNIQUE("grantId","idempotencyKey"),
 CHECK((kind='EXPERIENCE' AND "scopeId"="sessionId" AND "itemId" IS NULL AND "productId" IS NULL)
 OR (kind='PRODUCT' AND "scopeId"="itemId" AND "itemId" IS NOT NULL AND "productId" IS NOT NULL))
);
CREATE INDEX "CustomerReview_productId_status_idx" ON "CustomerReview"("productId",status);
CREATE INDEX "CustomerReview_status_createdAt_idx" ON "CustomerReview"(status,"createdAt");
CREATE TABLE "ReviewAudit" (
 id uuid PRIMARY KEY, "reviewId" uuid NOT NULL REFERENCES "CustomerReview"(id) ON DELETE RESTRICT,
 actor varchar(128) NOT NULL,"fromStatus" varchar(16) NOT NULL,"toStatus" varchar(16) NOT NULL,
 reason varchar(300) NOT NULL,"createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "ReviewAudit_reviewId_createdAt_idx" ON "ReviewAudit"("reviewId","createdAt");
CREATE FUNCTION review_content_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN RAISE EXCEPTION 'review content is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER review_content_immutable BEFORE UPDATE ON "CustomerReview" FOR EACH ROW EXECUTE FUNCTION review_content_immutable();
