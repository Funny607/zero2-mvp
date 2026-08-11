\set ON_ERROR_STOP on

BEGIN;

UPDATE "ClinicalOneSyncConfiguration"
SET
  "scheduleEnabled" = false,
  "nextRunAt" = NULL,
  "lastScheduledAt" = NULL,
  "lastEnqueuedJobId" = NULL,
  "lastScheduleErrorCode" = NULL;

DELETE FROM "BackgroundJob"
WHERE
  type = 'C1_INCREMENTAL_SYNC'
  AND status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

DELETE FROM "AuditLog"
WHERE "subjectId" IS NOT NULL;

DELETE FROM "ClinicalOneSubjectSnapshot";
DELETE FROM "Subject";

DELETE FROM "ClinicalOneSyncCursor";

COMMIT;

SELECT json_build_object(
  'subjects', (SELECT COUNT(*) FROM "Subject"),
  'snapshots', (SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot"),
  'snapshotObservations', (SELECT COUNT(*) FROM "ClinicalOneSnapshotObservation"),
  'configurationProfiles', (SELECT COUNT(*) FROM "ConfigurationProfile"),
  'configurationVersions', (SELECT COUNT(*) FROM "ConfigurationVersion"),
  'filterDefinitions', (SELECT COUNT(*) FROM "FilterDefinition"),
  'savedSubjectFilters', (SELECT COUNT(*) FROM "SavedSubjectFilter"),
  'defaultConfigurationProfiles', (
    SELECT COUNT(*)
    FROM "ConfigurationProfile"
    WHERE key = 'subject-dashboard'
  ),
  'defaultActiveVersions', (
    SELECT COUNT(*)
    FROM "ConfigurationProfile" AS profile
    JOIN "ConfigurationVersion" AS version
      ON version.id = profile."activeVersionId"
    WHERE
      profile.key = 'subject-dashboard'
      AND version.status = 'ACTIVE'
  ),
  'defaultActiveFilterDefinitions', (
    SELECT COUNT(*)
    FROM "ConfigurationProfile" AS profile
    JOIN "FilterDefinition" AS filter
      ON filter."versionId" = profile."activeVersionId"
    WHERE profile.key = 'subject-dashboard'
  ),
  'activeClinicalOneJobs', (
    SELECT COUNT(*)
    FROM "BackgroundJob"
    WHERE
      type = 'C1_INCREMENTAL_SYNC'
      AND status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  )
)::text;
