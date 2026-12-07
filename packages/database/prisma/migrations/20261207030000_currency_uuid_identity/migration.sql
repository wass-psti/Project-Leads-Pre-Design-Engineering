-- Add the UUID identity required for currency records while preserving the
-- existing ISO 4217 code as the natural primary key used by current relations.
ALTER TABLE "currencies" ADD COLUMN "id" UUID;

UPDATE "currencies"
SET "id" = gen_random_uuid()
WHERE "id" IS NULL;

ALTER TABLE "currencies"
ALTER COLUMN "id" SET NOT NULL;

CREATE UNIQUE INDEX "currencies_id_key" ON "currencies"("id");
