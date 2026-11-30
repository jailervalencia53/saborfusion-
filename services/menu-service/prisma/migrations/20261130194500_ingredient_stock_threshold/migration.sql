ALTER TABLE "Ingredient" ADD COLUMN "lowStockThreshold" DECIMAL(12, 3) CHECK ("lowStockThreshold" >= 0);
