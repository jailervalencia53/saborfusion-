CREATE TABLE "ProductStock" (
  "productId" UUID PRIMARY KEY,
  "quantity" INTEGER CHECK ("quantity" BETWEEN 0 AND 1000000),
  "version" INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX "Checkout_active_stock_holds_idx" ON "Checkout" ("expiresAt") WHERE "status" = 'PENDING';
CREATE INDEX "SharedCharge_active_stock_holds_idx" ON "SharedCharge" ("id") WHERE "status" = 'OPEN';
