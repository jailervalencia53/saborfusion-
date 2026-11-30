BEGIN;

ALTER TYPE "CheckoutMethod" ADD VALUE 'YAPE';
ALTER TYPE "CheckoutMethod" ADD VALUE 'PLIN';
ALTER TYPE "CheckoutMethod" ADD VALUE 'CARD';

ALTER TABLE "Checkout"
  DROP CONSTRAINT "Checkout_settled_method_check",
  ADD CONSTRAINT "Checkout_settled_method_check"
    CHECK ("settledMethod" IS NULL OR "settledMethod" IN ('CASH', 'YAPE', 'PLIN', 'CARD'));

ALTER TABLE "SharedPart"
  DROP CONSTRAINT "SharedPart_method_check",
  ADD CONSTRAINT "SharedPart_method_check"
    CHECK (method IN ('CASH', 'YAPE', 'PLIN', 'CARD'));

COMMIT;
