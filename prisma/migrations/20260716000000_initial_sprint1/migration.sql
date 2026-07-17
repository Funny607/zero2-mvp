-- CreateEnum
CREATE TYPE "UserRoleName" AS ENUM ('ADMIN', 'NCC_MONITOR', 'READ_ONLY');

-- CreateEnum
CREATE TYPE "OverallStatus" AS ENUM ('COMPLETE', 'PENDING', 'MISSING', 'OVERDUE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "TrafficLight" AS ENUM ('GREEN', 'AMBER', 'RED', 'GREY');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "ValueType" AS ENUM ('TEXT', 'DATE', 'NUMBER', 'BOOLEAN', 'JSON', 'STATUS');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('C1', 'CSV', 'MANUAL', 'DERIVED');

-- CreateEnum
CREATE TYPE "FileType" AS ENUM ('CSV', 'EXCEL');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRoleName" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subject" (
    "id" TEXT NOT NULL,
    "subjectNumber" TEXT NOT NULL,
    "c1SubjectId" TEXT,
    "screeningNumber" TEXT,
    "siteId" TEXT,
    "registrationDate" TIMESTAMP(3),
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "hiddenReason" TEXT,
    "overallStatus" "OverallStatus" NOT NULL DEFAULT 'PENDING',
    "trafficLight" "TrafficLight" NOT NULL DEFAULT 'AMBER',
    "missingCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 1,
    "completeCount" INTEGER NOT NULL DEFAULT 0,
    "overdueCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringField" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL,
    "valueType" "ValueType" NOT NULL,
    "isDashboardVisible" BOOLEAN NOT NULL DEFAULT true,
    "isManuallyEditable" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MonitoringField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringValue" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "valueJson" JSONB,
    "sourceRawEventId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MonitoringValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManualValue" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "valueJson" JSONB,
    "reason" TEXT,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ManualValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldOverride" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueDate" TIMESTAMP(3),
    "valueNumber" DOUBLE PRECISION,
    "valueBoolean" BOOLEAN,
    "valueJson" JSONB,
    "reason" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FieldOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileType" "FileType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "importedById" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "insertedRows" INTEGER NOT NULL DEFAULT 0,
    "updatedRows" INTEGER NOT NULL DEFAULT 0,
    "failedRows" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportError" (
    "id" TEXT NOT NULL,
    "importBatchId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "errorMessage" TEXT NOT NULL,
    "rawRow" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportError_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawC1Event" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT,
    "importBatchId" TEXT,
    "sourceSystem" TEXT NOT NULL DEFAULT 'C1_EDC',
    "sourceRowHash" TEXT,
    "site" TEXT,
    "subjectNumber" TEXT,
    "visitTitle" TEXT,
    "formTitle" TEXT,
    "questionLabel" TEXT,
    "typeOfChange" TEXT,
    "valueText" TEXT,
    "eventDateTime" TIMESTAMP(3),
    "userName" TEXT,
    "rawJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RawC1Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "subjectId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncJob" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'mock',
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "triggeredById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "message" TEXT,
    "totalEvents" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncLog" (
    "id" TEXT NOT NULL,
    "syncJobId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metaJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "Site_code_key" ON "Site"("code");
CREATE UNIQUE INDEX "Subject_subjectNumber_key" ON "Subject"("subjectNumber");
CREATE INDEX "Subject_subjectNumber_idx" ON "Subject"("subjectNumber");
CREATE INDEX "Subject_c1SubjectId_idx" ON "Subject"("c1SubjectId");
CREATE INDEX "Subject_screeningNumber_idx" ON "Subject"("screeningNumber");
CREATE INDEX "Subject_siteId_idx" ON "Subject"("siteId");
CREATE INDEX "Subject_overallStatus_idx" ON "Subject"("overallStatus");
CREATE INDEX "Subject_trafficLight_idx" ON "Subject"("trafficLight");
CREATE INDEX "Subject_isHidden_idx" ON "Subject"("isHidden");
CREATE UNIQUE INDEX "MonitoringField_key_key" ON "MonitoringField"("key");
CREATE INDEX "MonitoringValue_fieldId_idx" ON "MonitoringValue"("fieldId");
CREATE UNIQUE INDEX "MonitoringValue_subjectId_fieldId_key" ON "MonitoringValue"("subjectId", "fieldId");
CREATE UNIQUE INDEX "ManualValue_subjectId_fieldId_key" ON "ManualValue"("subjectId", "fieldId");
CREATE INDEX "FieldOverride_subjectId_fieldId_isActive_idx" ON "FieldOverride"("subjectId", "fieldId", "isActive");
CREATE UNIQUE INDEX "RawC1Event_sourceRowHash_key" ON "RawC1Event"("sourceRowHash");
CREATE INDEX "RawC1Event_subjectNumber_idx" ON "RawC1Event"("subjectNumber");
CREATE INDEX "RawC1Event_subjectId_idx" ON "RawC1Event"("subjectId");
CREATE INDEX "RawC1Event_importBatchId_idx" ON "RawC1Event"("importBatchId");
CREATE INDEX "AuditLog_subjectId_idx" ON "AuditLog"("subjectId");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "Subject" ADD CONSTRAINT "Subject_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MonitoringValue" ADD CONSTRAINT "MonitoringValue_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MonitoringValue" ADD CONSTRAINT "MonitoringValue_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "MonitoringField"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualValue" ADD CONSTRAINT "ManualValue_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ManualValue" ADD CONSTRAINT "ManualValue_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "MonitoringField"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ManualValue" ADD CONSTRAINT "ManualValue_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FieldOverride" ADD CONSTRAINT "FieldOverride_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FieldOverride" ADD CONSTRAINT "FieldOverride_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "MonitoringField"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FieldOverride" ADD CONSTRAINT "FieldOverride_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportError" ADD CONSTRAINT "ImportError_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RawC1Event" ADD CONSTRAINT "RawC1Event_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RawC1Event" ADD CONSTRAINT "RawC1Event_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SyncLog" ADD CONSTRAINT "SyncLog_syncJobId_fkey" FOREIGN KEY ("syncJobId") REFERENCES "SyncJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
