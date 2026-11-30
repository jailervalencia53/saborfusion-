-- Protege también las carreras entre creaciones con distinta capitalización.
CREATE UNIQUE INDEX "Category_name_insensitive_key" ON "Category" (LOWER(BTRIM("name")));
