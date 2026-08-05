CREATE TABLE "ClinicalOneSyncConfiguration" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "source" "ClinicalOneSyncSource" NOT NULL,
    "mappingVersion" TEXT NOT NULL,
    "scheduleEnabled" BOOLEAN NOT NULL DEFAULT false,
    "intervalMinutes" INTEGER NOT NULL DEFAULT 15,
    "overlapSeconds" INTEGER NOT NULL DEFAULT 60,
    "initialLookbackMinutes" INTEGER NOT NULL DEFAULT 60,
    "nextRunAt" TIMESTAMP(3),
    "lastScheduledAt" TIMESTAMP(3),
    "lastEnqueuedJobId" TEXT,
    "lastScheduleErrorCode" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalOneSyncConfiguration_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicalOneSyncConfiguration_intervalMinutes_check"
      CHECK ("intervalMinutes" BETWEEN 1 AND 1440),
    CONSTRAINT "ClinicalOneSyncConfiguration_overlapSeconds_check"
      CHECK ("overlapSeconds" BETWEEN 0 AND 600),
    CONSTRAINT "ClinicalOneSyncConfiguration_initialLookbackMinutes_check"
      CHECK ("initialLookbackMinutes" BETWEEN 1 AND 44640)
);

CREATE UNIQUE INDEX "ClinicalOneSyncConfiguration_studyId_mode_key"
ON "ClinicalOneSyncConfiguration"("studyId", "mode");

CREATE INDEX "ClinicalOneSyncConfiguration_scheduleEnabled_nextRunAt_idx"
ON "ClinicalOneSyncConfiguration"("scheduleEnabled", "nextRunAt");

CREATE INDEX "ClinicalOneSyncConfiguration_updatedById_idx"
ON "ClinicalOneSyncConfiguration"("updatedById");

ALTER TABLE "ClinicalOneSyncConfiguration"
ADD CONSTRAINT "ClinicalOneSyncConfiguration_updatedById_fkey"
FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
