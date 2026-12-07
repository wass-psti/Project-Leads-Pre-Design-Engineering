-- FR-B3: retain a preferred language on the client master record.
-- Existing contact-level preferred language remains unchanged.
ALTER TABLE "clients"
ADD COLUMN "preferred_language" VARCHAR(20);
