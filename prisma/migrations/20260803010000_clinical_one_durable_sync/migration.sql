ALTER TYPE "BackgroundJobType" ADD VALUE IF NOT EXISTS 'C1_INCREMENTAL_SYNC';

CREATE TYPE "ClinicalOneSyncSource" AS ENUM ('FIXTURE', 'API');
CREATE TYPE "ClinicalOnePrivacyTransform" AS ENUM ('NONE', 'PRESENT_BOOLEAN');

CREATE TABLE "ClinicalOneSyncRun" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "source" "ClinicalOneSyncSource" NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'MANUAL',
    "mappingVersion" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "cursorBefore" TIMESTAMP(3),
    "cursorAfter" TIMESTAMP(3),
    "discoveredSubjects" INTEGER NOT NULL DEFAULT 0,
    "processedSubjects" INTEGER NOT NULL DEFAULT 0,
    "failedSubjects" INTEGER NOT NULL DEFAULT 0,
    "changedSnapshots" INTEGER NOT NULL DEFAULT 0,
    "unchangedSnapshots" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClinicalOneSyncRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicalOneSyncRun_studyId_format" CHECK ("studyId" ~ '^[A-F0-9]{32}$'),
    CONSTRAINT "ClinicalOneSyncRun_mode_value" CHECK ("mode" IN ('active', 'test', 'training')),
    CONSTRAINT "ClinicalOneSyncRun_trigger_value" CHECK ("trigger" IN ('MANUAL', 'SCHEDULED')),
    CONSTRAINT "ClinicalOneSyncRun_mappingVersion_length" CHECK (octet_length("mappingVersion") BETWEEN 1 AND 200),
    CONSTRAINT "ClinicalOneSyncRun_window_order" CHECK ("windowEnd" >= "windowStart"),
    CONSTRAINT "ClinicalOneSyncRun_counters_nonnegative" CHECK (
        "discoveredSubjects" >= 0 AND
        "processedSubjects" >= 0 AND
        "failedSubjects" >= 0 AND
        "changedSnapshots" >= 0 AND
        "unchangedSnapshots" >= 0
    ),
    CONSTRAINT "ClinicalOneSyncRun_error_code_length" CHECK ("lastErrorCode" IS NULL OR octet_length("lastErrorCode") BETWEEN 1 AND 100)
);

CREATE TABLE "ClinicalOneSyncCursor" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "lastSuccessfulWindowEnd" TIMESTAMP(3),
    "lastSuccessfulRunId" TEXT,
    "leaseJobId" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClinicalOneSyncCursor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicalOneSyncCursor_studyId_format" CHECK ("studyId" ~ '^[A-F0-9]{32}$'),
    CONSTRAINT "ClinicalOneSyncCursor_mode_value" CHECK ("mode" IN ('active', 'test', 'training')),
    CONSTRAINT "ClinicalOneSyncCursor_lease_pair" CHECK (
        ("leaseJobId" IS NULL AND "leaseExpiresAt" IS NULL) OR
        ("leaseJobId" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL)
    )
);

CREATE TABLE "ClinicalOneSubjectSnapshot" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "c1SubjectId" TEXT NOT NULL,
    "subjectId" TEXT,
    "subjectNumber" TEXT NOT NULL,
    "screeningNumber" TEXT,
    "c1SiteId" TEXT,
    "studyVersion" TEXT NOT NULL,
    "subjectState" TEXT NOT NULL,
    "subjectStateDate" TIMESTAMP(3),
    "sourceUpdatedAt" TIMESTAMP(3),
    "snapshotChecksum" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "lastSyncRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClinicalOneSubjectSnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicalOneSubjectSnapshot_studyId_format" CHECK ("studyId" ~ '^[A-F0-9]{32}$'),
    CONSTRAINT "ClinicalOneSubjectSnapshot_mode_value" CHECK ("mode" IN ('active', 'test', 'training')),
    CONSTRAINT "ClinicalOneSubjectSnapshot_c1SubjectId_format" CHECK ("c1SubjectId" ~ '^[A-F0-9]{32}$'),
    CONSTRAINT "ClinicalOneSubjectSnapshot_c1SiteId_format" CHECK ("c1SiteId" IS NULL OR "c1SiteId" ~ '^[A-F0-9]{32}$'),
    CONSTRAINT "ClinicalOneSubjectSnapshot_subjectNumber_length" CHECK (octet_length("subjectNumber") BETWEEN 1 AND 500),
    CONSTRAINT "ClinicalOneSubjectSnapshot_studyVersion_length" CHECK (octet_length("studyVersion") BETWEEN 1 AND 100),
    CONSTRAINT "ClinicalOneSubjectSnapshot_subjectState_length" CHECK (octet_length("subjectState") BETWEEN 1 AND 100),
    CONSTRAINT "ClinicalOneSubjectSnapshot_checksum_format" CHECK ("snapshotChecksum" ~ '^[a-f0-9]{64}$')
);

CREATE TABLE "ClinicalOneSnapshotObservation" (
    "id" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "sourceEventId" TEXT,
    "sourceEventInstance" INTEGER,
    "sourceFormId" TEXT,
    "sourceFormSectionId" TEXT,
    "sourceItemId" TEXT,
    "repeatFormNumber" INTEGER,
    "repeatSequenceNumber" INTEGER,
    "valueType" "ValueType" NOT NULL,
    "isPresent" BOOLEAN NOT NULL DEFAULT true,
    "privacyTransform" "ClinicalOnePrivacyTransform" NOT NULL DEFAULT 'NONE',
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "verifiedStatus" TEXT,
    "operationType" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClinicalOneSnapshotObservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClinicalOneSnapshotObservation_sourceKey_format" CHECK ("sourceKey" ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "ClinicalOneSnapshotObservation_fieldKey_length" CHECK (octet_length("fieldKey") BETWEEN 1 AND 128),
    CONSTRAINT "ClinicalOneSnapshotObservation_source_ids_format" CHECK (
        ("sourceEventId" IS NULL OR "sourceEventId" ~ '^[A-F0-9]{32}$') AND
        ("sourceFormId" IS NULL OR "sourceFormId" ~ '^[A-F0-9]{32}$') AND
        ("sourceFormSectionId" IS NULL OR "sourceFormSectionId" ~ '^[A-F0-9]{32}$') AND
        ("sourceItemId" IS NULL OR "sourceItemId" ~ '^[A-F0-9]{32}$')
    ),
    CONSTRAINT "ClinicalOneSnapshotObservation_repeat_values" CHECK (
        ("sourceEventInstance" IS NULL OR "sourceEventInstance" >= 1) AND
        ("repeatFormNumber" IS NULL OR "repeatFormNumber" >= 1) AND
        ("repeatSequenceNumber" IS NULL OR "repeatSequenceNumber" >= 1)
    ),
    CONSTRAINT "ClinicalOneSnapshotObservation_verified_length" CHECK ("verifiedStatus" IS NULL OR octet_length("verifiedStatus") <= 100),
    CONSTRAINT "ClinicalOneSnapshotObservation_operation_length" CHECK ("operationType" IS NULL OR octet_length("operationType") <= 100),
    CONSTRAINT "ClinicalOneSnapshotObservation_typed_value" CHECK (
        (
            "isPresent" = false AND
            "valueText" IS NULL AND "valueDate" IS NULL AND
            "valueNumber" IS NULL AND "valueBoolean" IS NULL
        ) OR
        (
            "isPresent" = true AND
            (
                ("valueType" IN ('TEXT', 'STATUS') AND "valueText" IS NOT NULL AND "valueDate" IS NULL AND "valueNumber" IS NULL AND "valueBoolean" IS NULL) OR
                ("valueType" = 'DATE' AND "valueText" IS NULL AND "valueDate" IS NOT NULL AND "valueNumber" IS NULL AND "valueBoolean" IS NULL) OR
                ("valueType" = 'NUMBER' AND "valueText" IS NULL AND "valueDate" IS NULL AND "valueNumber" IS NOT NULL AND "valueBoolean" IS NULL) OR
                ("valueType" = 'BOOLEAN' AND "valueText" IS NULL AND "valueDate" IS NULL AND "valueNumber" IS NULL AND "valueBoolean" IS NOT NULL)
            )
        )
    ),
    CONSTRAINT "ClinicalOneSnapshotObservation_privacy_transform" CHECK (
        "privacyTransform" = 'NONE' OR
        (
            "privacyTransform" = 'PRESENT_BOOLEAN' AND
            "valueType" = 'BOOLEAN' AND
            "valueText" IS NULL AND "valueDate" IS NULL AND "valueNumber" IS NULL
        )
    )
);

CREATE UNIQUE INDEX "ClinicalOneSyncRun_jobId_key" ON "ClinicalOneSyncRun"("jobId");
CREATE INDEX "ClinicalOneSyncRun_studyId_mode_createdAt_idx" ON "ClinicalOneSyncRun"("studyId", "mode", "createdAt");
CREATE INDEX "ClinicalOneSyncRun_status_createdAt_idx" ON "ClinicalOneSyncRun"("status", "createdAt");

CREATE UNIQUE INDEX "ClinicalOneSyncCursor_studyId_mode_key" ON "ClinicalOneSyncCursor"("studyId", "mode");
CREATE INDEX "ClinicalOneSyncCursor_leaseExpiresAt_idx" ON "ClinicalOneSyncCursor"("leaseExpiresAt");
CREATE INDEX "ClinicalOneSyncCursor_lastSuccessfulRunId_idx" ON "ClinicalOneSyncCursor"("lastSuccessfulRunId");

CREATE UNIQUE INDEX "ClinicalOneSubjectSnapshot_studyId_mode_c1SubjectId_key" ON "ClinicalOneSubjectSnapshot"("studyId", "mode", "c1SubjectId");
CREATE INDEX "ClinicalOneSubjectSnapshot_subjectId_idx" ON "ClinicalOneSubjectSnapshot"("subjectId");
CREATE INDEX "ClinicalOneSubjectSnapshot_subjectNumber_idx" ON "ClinicalOneSubjectSnapshot"("subjectNumber");
CREATE INDEX "ClinicalOneSubjectSnapshot_lastSyncRunId_idx" ON "ClinicalOneSubjectSnapshot"("lastSyncRunId");
CREATE INDEX "ClinicalOneSubjectSnapshot_sourceUpdatedAt_idx" ON "ClinicalOneSubjectSnapshot"("sourceUpdatedAt");

CREATE UNIQUE INDEX "ClinicalOneSnapshotObservation_snapshotId_sourceKey_key" ON "ClinicalOneSnapshotObservation"("snapshotId", "sourceKey");
CREATE INDEX "ClinicalOneSnapshotObservation_fieldKey_idx" ON "ClinicalOneSnapshotObservation"("fieldKey");
CREATE INDEX "ClinicalOneSnapshotObservation_sourceItemId_idx" ON "ClinicalOneSnapshotObservation"("sourceItemId");
CREATE INDEX "ClinicalOneSnapshotObservation_sourceEventId_sourceFormId_idx" ON "ClinicalOneSnapshotObservation"("sourceEventId", "sourceFormId");

ALTER TABLE "ClinicalOneSyncRun"
ADD CONSTRAINT "ClinicalOneSyncRun_jobId_fkey"
FOREIGN KEY ("jobId") REFERENCES "BackgroundJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ClinicalOneSyncCursor"
ADD CONSTRAINT "ClinicalOneSyncCursor_lastSuccessfulRunId_fkey"
FOREIGN KEY ("lastSuccessfulRunId") REFERENCES "ClinicalOneSyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClinicalOneSubjectSnapshot"
ADD CONSTRAINT "ClinicalOneSubjectSnapshot_subjectId_fkey"
FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClinicalOneSubjectSnapshot"
ADD CONSTRAINT "ClinicalOneSubjectSnapshot_lastSyncRunId_fkey"
FOREIGN KEY ("lastSyncRunId") REFERENCES "ClinicalOneSyncRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ClinicalOneSnapshotObservation"
ADD CONSTRAINT "ClinicalOneSnapshotObservation_snapshotId_fkey"
FOREIGN KEY ("snapshotId") REFERENCES "ClinicalOneSubjectSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
