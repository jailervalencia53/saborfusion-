CREATE TYPE "IngredientUnit" AS ENUM ('KG', 'L', 'UNIT');

CREATE TABLE "Ingredient" (
  "id" UUID PRIMARY KEY,
  "name" VARCHAR(100) NOT NULL CHECK (length(trim("name")) > 0),
  "unit" "IngredientUnit" NOT NULL,
  "quantity" DECIMAL(12, 3) CHECK ("quantity" >= 0),
  "version" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE UNIQUE INDEX "Ingredient_name_ci_key" ON "Ingredient" (lower("name"));

CREATE TABLE "ProductRecipe" (
  "productId" UUID PRIMARY KEY REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "version" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "ProductIngredient" (
  "productId" UUID NOT NULL REFERENCES "ProductRecipe" ("productId") ON DELETE CASCADE ON UPDATE CASCADE,
  "ingredientId" UUID NOT NULL REFERENCES "Ingredient" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY ("productId", "ingredientId")
);

CREATE INDEX "ProductIngredient_ingredientId_idx" ON "ProductIngredient" ("ingredientId");
