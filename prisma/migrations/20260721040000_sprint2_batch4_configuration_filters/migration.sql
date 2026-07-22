CREATE TYPE "ConfigurationVersionStatus" AS ENUM (
    'DRAFT', 'VALIDATED', 'ACTIVE', 'RETIRED'
);

CREATE TYPE "FilterSourceKind" AS ENUM ('BUILTIN', 'PROJECTION');

CREATE TYPE "FilterOperator" AS ENUM (
    'EQUALS', 'CONTAINS', 'IN', 'GTE', 'LTE', 'BETWEEN'
);

CREATE TABLE "ConfigurationProfile" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "activeVersionId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConfigurationProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConfigurationVersion" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "ConfigurationVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "schemaVersion" TEXT NOT NULL DEFAULT '1.0',
    "profileName" TEXT NOT NULL,
    "profileDescription" TEXT,
    "documentJson" JSONB NOT NULL,
    "checksum" TEXT NOT NULL,
    "validationJson" JSONB,
    "validatedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConfigurationVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FilterDefinition" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "sourceKind" "FilterSourceKind" NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "stageKey" TEXT,
    "operator" "FilterOperator" NOT NULL,
    "valueType" "ValueType" NOT NULL,
    "allowedValuesJson" JSONB,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FilterDefinition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConfigurationProfile_key_key"
ON "ConfigurationProfile"("key");
CREATE UNIQUE INDEX "ConfigurationProfile_activeVersionId_key"
ON "ConfigurationProfile"("activeVersionId");
CREATE INDEX "ConfigurationProfile_createdById_idx"
ON "ConfigurationProfile"("createdById");

CREATE UNIQUE INDEX "ConfigurationVersion_profileId_versionNumber_key"
ON "ConfigurationVersion"("profileId", "versionNumber");
CREATE INDEX "ConfigurationVersion_profileId_status_idx"
ON "ConfigurationVersion"("profileId", "status");
CREATE INDEX "ConfigurationVersion_createdById_idx"
ON "ConfigurationVersion"("createdById");
CREATE UNIQUE INDEX "ConfigurationVersion_one_active_per_profile_idx"
ON "ConfigurationVersion"("profileId")
WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "FilterDefinition_versionId_key_key"
ON "FilterDefinition"("versionId", "key");
CREATE INDEX "FilterDefinition_versionId_isEnabled_displayOrder_idx"
ON "FilterDefinition"("versionId", "isEnabled", "displayOrder");
CREATE INDEX "FilterDefinition_sourceKind_stageKey_fieldKey_idx"
ON "FilterDefinition"("sourceKind", "stageKey", "fieldKey");

ALTER TABLE "ConfigurationProfile"
ADD CONSTRAINT "ConfigurationProfile_activeVersionId_fkey"
FOREIGN KEY ("activeVersionId") REFERENCES "ConfigurationVersion"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ConfigurationProfile"
ADD CONSTRAINT "ConfigurationProfile_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ConfigurationVersion"
ADD CONSTRAINT "ConfigurationVersion_profileId_fkey"
FOREIGN KEY ("profileId") REFERENCES "ConfigurationProfile"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConfigurationVersion"
ADD CONSTRAINT "ConfigurationVersion_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FilterDefinition"
ADD CONSTRAINT "FilterDefinition_versionId_fkey"
FOREIGN KEY ("versionId") REFERENCES "ConfigurationVersion"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
