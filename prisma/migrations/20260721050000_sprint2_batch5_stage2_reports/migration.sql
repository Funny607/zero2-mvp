CREATE TABLE "ReportInstance" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "sourceEventId" TEXT NOT NULL,
    "sourceFormId" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "repeatInstance" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sourceVisitTitle" TEXT,
    "sourceFormTitle" TEXT,
    "issueDate" TIMESTAMP(3),
    "sentToSiteDate" TIMESTAMP(3),
    "pendingFollowUp" BOOLEAN NOT NULL DEFAULT false,
    "overallStatus" "OverallStatus" NOT NULL DEFAULT 'PENDING',
    "trafficLight" "TrafficLight" NOT NULL DEFAULT 'AMBER',
    "sourceChecksum" TEXT NOT NULL,
    "sourceUpdatedAt" TIMESTAMP(3),
    "projectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ruleVersion" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReportInstance_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReportInstance_sourceEventId_length" CHECK (octet_length("sourceEventId") BETWEEN 1 AND 500),
    CONSTRAINT "ReportInstance_sourceFormId_length" CHECK (octet_length("sourceFormId") BETWEEN 1 AND 500),
    CONSTRAINT "ReportInstance_reportType_length" CHECK (octet_length("reportType") BETWEEN 1 AND 200),
    CONSTRAINT "ReportInstance_repeatInstance_length" CHECK (octet_length("repeatInstance") BETWEEN 1 AND 100),
    CONSTRAINT "ReportInstance_sourceKey_length" CHECK (octet_length("sourceKey") = 64),
    CONSTRAINT "ReportInstance_sourceVisitTitle_length" CHECK ("sourceVisitTitle" IS NULL OR octet_length("sourceVisitTitle") <= 1000),
    CONSTRAINT "ReportInstance_sourceFormTitle_length" CHECK ("sourceFormTitle" IS NULL OR octet_length("sourceFormTitle") <= 1000),
    CONSTRAINT "ReportInstance_sourceChecksum_length" CHECK (octet_length("sourceChecksum") = 64),
    CONSTRAINT "ReportInstance_ruleVersion_length" CHECK (octet_length("ruleVersion") BETWEEN 1 AND 100),
    CONSTRAINT "ReportInstance_revision_positive" CHECK ("revision" >= 1)
);

CREATE TABLE "ReportFieldValue" (
    "id" TEXT NOT NULL,
    "reportInstanceId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "sourceFieldId" TEXT,
    "label" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL,
    "valueType" "ValueType" NOT NULL,
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "valueJson" JSONB,
    "fieldStatus" "OverallStatus",
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "isDashboardVisible" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "sourceRawEventId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "projectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ruleVersion" TEXT NOT NULL,
    CONSTRAINT "ReportFieldValue_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReportFieldValue_fieldKey_length" CHECK (octet_length("fieldKey") BETWEEN 1 AND 128),
    CONSTRAINT "ReportFieldValue_sourceFieldId_length" CHECK ("sourceFieldId" IS NULL OR octet_length("sourceFieldId") <= 500),
    CONSTRAINT "ReportFieldValue_label_length" CHECK (octet_length("label") BETWEEN 1 AND 500),
    CONSTRAINT "ReportFieldValue_ruleVersion_length" CHECK (octet_length("ruleVersion") BETWEEN 1 AND 100)
);

CREATE UNIQUE INDEX "ReportInstance_subjectId_sourceKey_key"
ON "ReportInstance"("subjectId", "sourceKey");
CREATE UNIQUE INDEX "ReportInstance_subjectId_sourceEventId_sourceFormId_reportT_key"
ON "ReportInstance"(
    "subjectId", "sourceEventId", "sourceFormId", "reportType", "repeatInstance"
);
CREATE INDEX "ReportInstance_subjectId_reportType_idx"
ON "ReportInstance"("subjectId", "reportType");
CREATE INDEX "ReportInstance_subjectId_overallStatus_idx"
ON "ReportInstance"("subjectId", "overallStatus");
CREATE INDEX "ReportInstance_subjectId_pendingFollowUp_idx"
ON "ReportInstance"("subjectId", "pendingFollowUp");
CREATE INDEX "ReportInstance_sourceEventId_sourceFormId_idx"
ON "ReportInstance"("sourceEventId", "sourceFormId");

CREATE UNIQUE INDEX "ReportFieldValue_reportInstanceId_fieldKey_key"
ON "ReportFieldValue"("reportInstanceId", "fieldKey");
CREATE INDEX "ReportFieldValue_reportInstanceId_isDashboardVisible_displa_idx"
ON "ReportFieldValue"("reportInstanceId", "isDashboardVisible", "displayOrder");
CREATE INDEX "ReportFieldValue_fieldKey_valueDate_idx"
ON "ReportFieldValue"("fieldKey", "valueDate");
CREATE INDEX "ReportFieldValue_sourceRawEventId_idx"
ON "ReportFieldValue"("sourceRawEventId");

ALTER TABLE "ReportInstance"
ADD CONSTRAINT "ReportInstance_subjectId_fkey"
FOREIGN KEY ("subjectId") REFERENCES "Subject"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReportFieldValue"
ADD CONSTRAINT "ReportFieldValue_reportInstanceId_fkey"
FOREIGN KEY ("reportInstanceId") REFERENCES "ReportInstance"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReportFieldValue"
ADD CONSTRAINT "ReportFieldValue_sourceRawEventId_fkey"
FOREIGN KEY ("sourceRawEventId") REFERENCES "RawC1Event"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
