-- Preserve all product IDs and references. Replace global part-number uniqueness
-- with a normalized brand + part-number identity, including the empty brand.
ALTER TABLE "products" ADD COLUMN "identityKey" VARCHAR(255);
UPDATE "products" SET "identityKey" = lower(btrim(coalesce("brand", ''))) || chr(31) || lower(btrim("partNo"));
ALTER TABLE "products" ALTER COLUMN "identityKey" SET NOT NULL;
CREATE UNIQUE INDEX "products_identityKey_key" ON "products"("identityKey");
DROP INDEX "products_partNo_key";
