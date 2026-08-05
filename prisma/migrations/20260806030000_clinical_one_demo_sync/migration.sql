ALTER TYPE "ClinicalOneSyncExecution" ADD VALUE IF NOT EXISTS 'FULL' BEFORE 'INCREMENTAL';

CREATE TYPE "ClinicalOneSyncErrorPhase" AS ENUM (
  'DISCOVERY',
  'SUBJECT_LOAD',
  'SNAPSHOT_PERSIST',
  'PROJECTION',
  'HEARTBEAT',
  'RUN'
);

CREATE TABLE "ClinicalOneSyncErrorRecord" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "phase" "ClinicalOneSyncErrorPhase" NOT NULL,
  "subjectReference" TEXT,
  "errorCode" TEXT NOT NULL,
  "retryable" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ClinicalOneSyncErrorRecord_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClinicalOneSyncErrorRecord_attemptNumber_check"
    CHECK ("attemptNumber" >= 1),
  CONSTRAINT "ClinicalOneSyncErrorRecord_subjectReference_check"
    CHECK (
      "subjectReference" IS NULL OR
      "subjectReference" ~ '^[a-f0-9]{64}$'
    ),
  CONSTRAINT "ClinicalOneSyncErrorRecord_errorCode_check"
    CHECK ("errorCode" ~ '^[A-Z0-9_]{1,100}$')
);

CREATE INDEX "ClinicalOneSyncErrorRecord_runId_attemptNumber_createdAt_idx"
ON "ClinicalOneSyncErrorRecord"("runId", "attemptNumber", "createdAt");

CREATE INDEX "ClinicalOneSyncErrorRecord_errorCode_createdAt_idx"
ON "ClinicalOneSyncErrorRecord"("errorCode", "createdAt");

ALTER TABLE "ClinicalOneSyncErrorRecord"
ADD CONSTRAINT "ClinicalOneSyncErrorRecord_runId_fkey"
FOREIGN KEY ("runId") REFERENCES "ClinicalOneSyncRun"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
