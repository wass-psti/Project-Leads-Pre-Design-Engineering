-- Nullable index preserves historical file metadata.
ALTER TABLE "stored_files" ADD COLUMN "extractedText" TEXT;
