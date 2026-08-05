CREATE TYPE "ClinicalOneSyncExecution" AS ENUM ('INCREMENTAL', 'REPROCESS');

ALTER TABLE "ClinicalOneSyncRun"
ADD COLUMN "execution" "ClinicalOneSyncExecution" NOT NULL DEFAULT 'INCREMENTAL';
