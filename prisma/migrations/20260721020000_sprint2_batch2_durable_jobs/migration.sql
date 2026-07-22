-- Extend the existing status enum for durable retry and cancellation states.
ALTER TYPE "JobStatus" ADD VALUE IF NOT EXISTS 'RETRY_WAIT';
ALTER TYPE "JobStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

CREATE TYPE "BackgroundJobType" AS ENUM ('IMPORT_CSV');

CREATE TABLE "StoredFile" (
    "id" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BackgroundJob" (
    "id" TEXT NOT NULL,
    "type" "BackgroundJobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "payloadJson" JSONB NOT NULL,
    "progressTotal" INTEGER NOT NULL DEFAULT 0,
    "progressProcessed" INTEGER NOT NULL DEFAULT 0,
    "progressFailed" INTEGER NOT NULL DEFAULT 0,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "requestedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    CONSTRAINT "BackgroundJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "JobAttempt" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "workerId" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    CONSTRAINT "JobAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RawEventObservation" (
    "id" TEXT NOT NULL,
    "importBatchId" TEXT NOT NULL,
    "rawEventId" TEXT NOT NULL,
    "sourceRowNumber" INTEGER NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RawEventObservation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ImportBatch"
ADD COLUMN "storedFileId" TEXT,
ADD COLUMN "jobId" TEXT;

CREATE UNIQUE INDEX "StoredFile_storageKey_key" ON "StoredFile"("storageKey");
CREATE INDEX "StoredFile_sha256_idx" ON "StoredFile"("sha256");
CREATE INDEX "StoredFile_createdAt_idx" ON "StoredFile"("createdAt");
CREATE INDEX "BackgroundJob_status_availableAt_priority_createdAt_idx" ON "BackgroundJob"("status", "availableAt", "priority", "createdAt");
CREATE INDEX "BackgroundJob_requestedById_idx" ON "BackgroundJob"("requestedById");
CREATE INDEX "BackgroundJob_createdAt_idx" ON "BackgroundJob"("createdAt");
CREATE UNIQUE INDEX "JobAttempt_jobId_attemptNumber_key" ON "JobAttempt"("jobId", "attemptNumber");
CREATE INDEX "JobAttempt_status_heartbeatAt_idx" ON "JobAttempt"("status", "heartbeatAt");
CREATE UNIQUE INDEX "RawEventObservation_importBatchId_rawEventId_sourceRowNumber_key" ON "RawEventObservation"("importBatchId", "rawEventId", "sourceRowNumber");
CREATE INDEX "RawEventObservation_importBatchId_sourceRowNumber_idx" ON "RawEventObservation"("importBatchId", "sourceRowNumber");
CREATE INDEX "RawEventObservation_rawEventId_idx" ON "RawEventObservation"("rawEventId");
CREATE UNIQUE INDEX "ImportBatch_jobId_key" ON "ImportBatch"("jobId");
CREATE INDEX "ImportBatch_storedFileId_idx" ON "ImportBatch"("storedFileId");
CREATE INDEX "ImportBatch_status_startedAt_idx" ON "ImportBatch"("status", "startedAt");

ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BackgroundJob" ADD CONSTRAINT "BackgroundJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "JobAttempt" ADD CONSTRAINT "JobAttempt_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BackgroundJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RawEventObservation" ADD CONSTRAINT "RawEventObservation_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RawEventObservation" ADD CONSTRAINT "RawEventObservation_rawEventId_fkey" FOREIGN KEY ("rawEventId") REFERENCES "RawC1Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BackgroundJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
