-- Add the status recalculation job type used by the independent worker.
ALTER TYPE "BackgroundJobType" ADD VALUE IF NOT EXISTS 'RECALCULATE_STATUS';

-- A nullable unique key makes scheduled jobs idempotent while allowing normal
-- user-created jobs to omit a deduplication key.
ALTER TABLE "BackgroundJob" ADD COLUMN "dedupeKey" TEXT;
CREATE UNIQUE INDEX "BackgroundJob_dedupeKey_key" ON "BackgroundJob"("dedupeKey");

CREATE TABLE "SubjectFieldProjection" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "stageKey" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "valueType" "ValueType" NOT NULL,
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "valueJson" JSONB,
    "fieldStatus" "OverallStatus",
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "isApplicable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "sourceUpdatedAt" TIMESTAMP(3),
    "projectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ruleVersion" TEXT NOT NULL,
    CONSTRAINT "SubjectFieldProjection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubjectStageStatus" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "stageKey" TEXT NOT NULL,
    "overallStatus" "OverallStatus" NOT NULL,
    "trafficLight" "TrafficLight" NOT NULL,
    "missingCount" INTEGER NOT NULL,
    "pendingCount" INTEGER NOT NULL,
    "completeCount" INTEGER NOT NULL,
    "overdueCount" INTEGER NOT NULL,
    "notApplicableCount" INTEGER NOT NULL,
    "requiredCount" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3),
    "fieldStatusesJson" JSONB NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL,
    "ruleVersion" TEXT NOT NULL,
    CONSTRAINT "SubjectStageStatus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubjectFieldProjection_subjectId_stageKey_fieldKey_key"
ON "SubjectFieldProjection"("subjectId", "stageKey", "fieldKey");
CREATE INDEX "SubjectFieldProjection_stageKey_fieldKey_valueText_idx"
ON "SubjectFieldProjection"("stageKey", "fieldKey", "valueText");
CREATE INDEX "SubjectFieldProjection_stageKey_fieldKey_valueDate_idx"
ON "SubjectFieldProjection"("stageKey", "fieldKey", "valueDate");
CREATE INDEX "SubjectFieldProjection_stageKey_fieldKey_valueNumber_idx"
ON "SubjectFieldProjection"("stageKey", "fieldKey", "valueNumber");
CREATE INDEX "SubjectFieldProjection_stageKey_fieldKey_valueBoolean_idx"
ON "SubjectFieldProjection"("stageKey", "fieldKey", "valueBoolean");
CREATE INDEX "SubjectFieldProjection_stageKey_fieldStatus_idx"
ON "SubjectFieldProjection"("stageKey", "fieldStatus");

CREATE UNIQUE INDEX "SubjectStageStatus_subjectId_stageKey_key"
ON "SubjectStageStatus"("subjectId", "stageKey");
CREATE INDEX "SubjectStageStatus_stageKey_overallStatus_idx"
ON "SubjectStageStatus"("stageKey", "overallStatus");
CREATE INDEX "SubjectStageStatus_stageKey_trafficLight_idx"
ON "SubjectStageStatus"("stageKey", "trafficLight");
CREATE INDEX "SubjectStageStatus_stageKey_calculatedAt_idx"
ON "SubjectStageStatus"("stageKey", "calculatedAt");

ALTER TABLE "SubjectFieldProjection"
ADD CONSTRAINT "SubjectFieldProjection_subjectId_fkey"
FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SubjectStageStatus"
ADD CONSTRAINT "SubjectStageStatus_subjectId_fkey"
FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
