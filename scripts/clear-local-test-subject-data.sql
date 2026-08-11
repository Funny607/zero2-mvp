\set ON_ERROR_STOP on

BEGIN;

SELECT pg_advisory_xact_lock(
  hashtextextended('zero2-local-test-subject-data-reset', 0)
);

DO $$
DECLARE
  non_test_snapshot_count bigint;
  non_test_cursor_count bigint;
  non_test_configuration_count bigint;
  non_test_run_count bigint;
BEGIN
  SELECT COUNT(*)
  INTO non_test_snapshot_count
  FROM "ClinicalOneSubjectSnapshot"
  WHERE mode <> 'test';

  SELECT COUNT(*)
  INTO non_test_cursor_count
  FROM "ClinicalOneSyncCursor"
  WHERE mode <> 'test';

  SELECT COUNT(*)
  INTO non_test_configuration_count
  FROM "ClinicalOneSyncConfiguration"
  WHERE mode <> 'test';

  SELECT COUNT(*)
  INTO non_test_run_count
  FROM "ClinicalOneSyncRun"
  WHERE mode <> 'test';

  IF non_test_snapshot_count <> 0
     OR non_test_cursor_count <> 0
     OR non_test_configuration_count <> 0
     OR non_test_run_count <> 0 THEN
    RAISE EXCEPTION
      'LOCAL_TEST_RESET_REFUSED_NON_TEST_CLINICAL_ONE_STATE';
  END IF;
END
$$;

UPDATE "ClinicalOneSyncConfiguration"
SET
  "scheduleEnabled" = false,
  "nextRunAt" = NULL,
  "lastScheduledAt" = NULL,
  "lastEnqueuedJobId" = NULL,
  "lastScheduleErrorCode" = NULL
WHERE mode = 'test';

UPDATE "JobAttempt" AS attempt
SET
  status = 'CANCELLED',
  "finishedAt" = COALESCE(attempt."finishedAt", CURRENT_TIMESTAMP),
  "heartbeatAt" = CURRENT_TIMESTAMP,
  "errorMessage" = COALESCE(
    attempt."errorMessage",
    'Cancelled by the guarded local TEST subject-data reset.'
  )
FROM "BackgroundJob" AS job
WHERE
  attempt."jobId" = job.id
  AND attempt.status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

UPDATE "ClinicalOneSyncRun"
SET
  status = 'CANCELLED',
  "finishedAt" = COALESCE("finishedAt", CURRENT_TIMESTAMP),
  "lastErrorCode" = COALESCE(
    "lastErrorCode",
    'LOCAL_TEST_SUBJECT_DATA_RESET'
  )
WHERE
  mode = 'test'
  AND status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

UPDATE "ImportBatch"
SET
  status = 'CANCELLED',
  "finishedAt" = COALESCE("finishedAt", CURRENT_TIMESTAMP)
WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

UPDATE "SyncJob"
SET
  status = 'CANCELLED',
  "finishedAt" = COALESCE("finishedAt", CURRENT_TIMESTAMP),
  message = COALESCE(
    message,
    'Cancelled by the guarded local TEST subject-data reset.'
  )
WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

UPDATE "BackgroundJob"
SET
  status = 'CANCELLED',
  "finishedAt" = COALESCE("finishedAt", CURRENT_TIMESTAMP),
  "lockedAt" = NULL,
  "lockedBy" = NULL,
  "heartbeatAt" = NULL,
  "lastError" = COALESCE(
    "lastError",
    'Cancelled by the guarded local TEST subject-data reset.'
  )
WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT');

DELETE FROM "AuditLog"
WHERE "subjectId" IS NOT NULL;

DELETE FROM "ClinicalOneSubjectSnapshot"
WHERE mode = 'test';

DELETE FROM "Subject";

DELETE FROM "ClinicalOneSyncCursor"
WHERE mode = 'test';

COMMIT;

SELECT json_build_object(
  'subjects', (SELECT COUNT(*) FROM "Subject"),
  'monitoringValues', (SELECT COUNT(*) FROM "MonitoringValue"),
  'manualValues', (SELECT COUNT(*) FROM "ManualValue"),
  'fieldOverrides', (SELECT COUNT(*) FROM "FieldOverride"),
  'fieldProjections', (SELECT COUNT(*) FROM "SubjectFieldProjection"),
  'stageStatuses', (SELECT COUNT(*) FROM "SubjectStageStatus"),
  'reportInstances', (SELECT COUNT(*) FROM "ReportInstance"),
  'snapshots', (SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot"),
  'snapshotObservations', (
    SELECT COUNT(*) FROM "ClinicalOneSnapshotObservation"
  ),
  'subjectAuditLogs', (
    SELECT COUNT(*) FROM "AuditLog" WHERE "subjectId" IS NOT NULL
  ),
  'syncCursors', (
    SELECT COUNT(*) FROM "ClinicalOneSyncCursor" WHERE mode = 'test'
  ),
  'activeJobs', (
    SELECT COUNT(*)
    FROM "BackgroundJob"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'activeImportBatches', (
    SELECT COUNT(*)
    FROM "ImportBatch"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'activeLegacySyncJobs', (
    SELECT COUNT(*)
    FROM "SyncJob"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'configurationProfiles', (
    SELECT COUNT(*) FROM "ConfigurationProfile"
  ),
  'configurationVersions', (
    SELECT COUNT(*) FROM "ConfigurationVersion"
  ),
  'filterDefinitions', (SELECT COUNT(*) FROM "FilterDefinition"),
  'savedSubjectFilters', (SELECT COUNT(*) FROM "SavedSubjectFilter"),
  'users', (SELECT COUNT(*) FROM "User"),
  'sites', (SELECT COUNT(*) FROM "Site"),
  'monitoringFields', (SELECT COUNT(*) FROM "MonitoringField"),
  'importBatches', (SELECT COUNT(*) FROM "ImportBatch"),
  'rawEvents', (SELECT COUNT(*) FROM "RawC1Event")
)::text;
