-- Align persisted schedule values with the approved 10/30/60-minute contract.
-- Existing non-standard values are moved to the conservative hourly default
-- before the stricter constraint is installed.
UPDATE "ClinicalOneSyncConfiguration"
SET "intervalMinutes" = 60
WHERE "intervalMinutes" NOT IN (10, 30, 60);

ALTER TABLE "ClinicalOneSyncConfiguration"
  ALTER COLUMN "intervalMinutes" SET DEFAULT 60;

ALTER TABLE "ClinicalOneSyncConfiguration"
  DROP CONSTRAINT IF EXISTS "ClinicalOneSyncConfiguration_intervalMinutes_check";

ALTER TABLE "ClinicalOneSyncConfiguration"
  ADD CONSTRAINT "ClinicalOneSyncConfiguration_intervalMinutes_check"
  CHECK ("intervalMinutes" IN (10, 30, 60));
