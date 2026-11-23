CREATE TABLE "Category" (
  "id" UUID NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(1000),
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Category_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Category_name_nonempty" CHECK (length(trim("name")) > 0)
);
CREATE TABLE "Product" (
  "id" UUID NOT NULL,
  "categoryId" UUID NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "description" VARCHAR(2000) NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "imageUrl" VARCHAR(2048),
  "available" BOOLEAN NOT NULL DEFAULT true,
  "preparationMinutes" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Product_price_positive" CHECK ("price" > 0),
  CONSTRAINT "Product_preparation_range" CHECK ("preparationMinutes" BETWEEN 1 AND 240),
  CONSTRAINT "Product_name_nonempty" CHECK (length(trim("name")) > 0),
  CONSTRAINT "Product_description_nonempty" CHECK (length(trim("description")) > 0)
);
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");
CREATE INDEX "Category_active_name_idx" ON "Category"("active", "name");
CREATE UNIQUE INDEX "Product_categoryId_name_key" ON "Product"("categoryId", "name");
CREATE INDEX "Product_categoryId_available_idx" ON "Product"("categoryId", "available");
CREATE INDEX "Product_available_name_idx" ON "Product"("available", "name");
ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
