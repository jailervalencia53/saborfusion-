ALTER TABLE "Checkout" ADD COLUMN "settledMethod" VARCHAR(8);
ALTER TABLE "SharedPart" ADD COLUMN "receivedCents" BIGINT, ADD COLUMN "changeCents" BIGINT;
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_settled_method_check" CHECK ("settledMethod" IS NULL OR "settledMethod" IN ('CASH', 'YAPE', 'CARD'));
ALTER TABLE "SharedPart" ADD CONSTRAINT "SharedPart_cash_amounts_check" CHECK (("receivedCents" IS NULL AND "changeCents" IS NULL) OR ("receivedCents" >= "amountCents" AND "changeCents" = "receivedCents" - "amountCents"));
