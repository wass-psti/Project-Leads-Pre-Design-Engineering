-- Existing historical quotations remain readable; no fabricated customer snapshots.
ALTER TABLE "quotes" ADD COLUMN "customerSnapshot" JSONB;
