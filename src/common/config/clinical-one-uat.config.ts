const ZERO2_STUDY_ID = '6CB2D67E502542918EEE047B62361193';
const PUBLISHED_STAGE1_MAPPING = 'zero2-test-stage1-1.0.0.37-v6';
const SUBJECT_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

export interface ControlledClinicalOneUatState {
  requested: boolean;
  valid: boolean;
  reason: string | null;
}

export interface ControlledClinicalOneLiveDemoSubjectState
  extends ControlledClinicalOneUatState {
  subjectNumber: string | null;
}

function exact(environment: NodeJS.ProcessEnv, name: string): string {
  return environment[name]?.trim() ?? '';
}

function validBaseProfile(environment: NodeJS.ProcessEnv): boolean {
  const maximumWindowMinutes = Number(
    exact(environment, 'C1_SYNC_MAX_WINDOW_MINUTES'),
  );
  const acceptanceSelectionEmpty =
    !exact(environment, 'C1_SYNC_UAT_ACCEPTANCE_ID') &&
    !exact(environment, 'C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT');
  return (
    ['development', 'test'].includes(
      exact(environment, 'NODE_ENV').toLowerCase(),
    ) &&
    exact(environment, 'C1_API_SYNC_ENABLED').toLowerCase() === 'true' &&
    exact(environment, 'C1_SYNC_SOURCE').toUpperCase() === 'API' &&
    exact(environment, 'C1_SYNC_STUDY_ID') === ZERO2_STUDY_ID &&
    exact(environment, 'C1_SYNC_MODE').toLowerCase() === 'test' &&
    exact(environment, 'CLINICAL_ONE_MODE').toLowerCase() === 'test' &&
    exact(environment, 'C1_SYNC_MAPPING_VERSION') ===
      PUBLISHED_STAGE1_MAPPING &&
    exact(environment, 'C1_SYNC_SCHEDULE_ENABLED').toLowerCase() === 'false' &&
    exact(environment, 'JOB_MAX_ATTEMPTS') === '1' &&
    exact(environment, 'MAX_C1_RETRIES') === '1' &&
    Number.isSafeInteger(maximumWindowMinutes) &&
    maximumWindowMinutes >= 1 &&
    maximumWindowMinutes <= 60 &&
    acceptanceSelectionEmpty
  );
}

/**
 * The Batch 7I bypass exists only to establish the UAT evidence that the
 * normal runtime gate later consumes. It is deliberately narrower than the
 * ordinary API source: local TEST mode, published v6, one job attempt, a
 * bounded window, no persistent schedule, and no preselected acceptance.
 */
export function controlledClinicalOneUatState(
  environment: NodeJS.ProcessEnv = process.env,
): ControlledClinicalOneUatState {
  const requested = exact(environment, 'C1_UAT_ACTIVE').toLowerCase();
  if (!requested || requested === 'false') {
    return { requested: false, valid: false, reason: null };
  }
  if (requested !== 'true') {
    return {
      requested: true,
      valid: false,
      reason: 'CONTROLLED_UAT_FLAG_INVALID',
    };
  }

  const valid =
    validBaseProfile(environment) &&
    exact(environment, 'C1_APPROVED_SUBJECT_UAT_ACTIVE').toLowerCase() !==
      'true' &&
    !exact(environment, 'C1_UAT_APPROVED_SUBJECT_NUMBER');

  return {
    requested: true,
    valid,
    reason: valid ? null : 'CONTROLLED_UAT_CONFIGURATION_INVALID',
  };
}

/**
 * Batch 7K is a separate, one-subject component UAT. It authorizes one manual
 * REPROCESS job so the normal incremental cursor is never advanced. The exact
 * TEST subject number remains process-local and is never returned by this
 * configuration function or emitted in a report.
 */
export function controlledClinicalOneApprovedSubjectUatState(
  environment: NodeJS.ProcessEnv = process.env,
): ControlledClinicalOneUatState {
  const requested = exact(
    environment,
    'C1_APPROVED_SUBJECT_UAT_ACTIVE',
  ).toLowerCase();
  if (!requested || requested === 'false') {
    return { requested: false, valid: false, reason: null };
  }
  if (requested !== 'true') {
    return {
      requested: true,
      valid: false,
      reason: 'APPROVED_SUBJECT_UAT_FLAG_INVALID',
    };
  }
  const subjectNumber = exact(
    environment,
    'C1_UAT_APPROVED_SUBJECT_NUMBER',
  );
  const eventWindowMode = exact(environment, 'C1_UAT_ACTIVE').toLowerCase();
  const valid =
    validBaseProfile(environment) &&
    (!eventWindowMode || eventWindowMode === 'false') &&
    SUBJECT_NUMBER_PATTERN.test(subjectNumber);
  return {
    requested: true,
    valid,
    reason: valid ? null : 'APPROVED_SUBJECT_UAT_CONFIGURATION_INVALID',
  };
}

/**
 * Customer-authorised live demonstrations can deliberately scope every TEST
 * discovery path to one subject that has already passed the component UAT.
 * The normal immutable acceptance remains authoritative; this profile only
 * narrows discovery and can never widen it or authorize production use.
 */
export function controlledClinicalOneLiveDemoSubjectState(
  environment: NodeJS.ProcessEnv = process.env,
): ControlledClinicalOneLiveDemoSubjectState {
  const requested = exact(
    environment,
    'C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE',
  ).toLowerCase();
  if (!requested || requested === 'false') {
    return {
      requested: false,
      valid: false,
      reason: null,
      subjectNumber: null,
    };
  }
  if (requested !== 'true') {
    return {
      requested: true,
      valid: false,
      reason: 'LIVE_DEMO_SUBJECT_SCOPE_FLAG_INVALID',
      subjectNumber: null,
    };
  }

  const subjectNumber = exact(environment, 'C1_LIVE_DEMO_SUBJECT_NUMBER');
  const acceptanceId = exact(environment, 'C1_SYNC_UAT_ACCEPTANCE_ID');
  const acceptanceFingerprint = exact(
    environment,
    'C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT',
  );
  const valid =
    ['development', 'test'].includes(
      exact(environment, 'NODE_ENV').toLowerCase(),
    ) &&
    exact(environment, 'C1_API_SYNC_ENABLED').toLowerCase() === 'true' &&
    exact(environment, 'C1_SYNC_SOURCE').toUpperCase() === 'API' &&
    exact(environment, 'C1_SYNC_STUDY_ID') === ZERO2_STUDY_ID &&
    exact(environment, 'C1_SYNC_MODE').toLowerCase() === 'test' &&
    exact(environment, 'CLINICAL_ONE_MODE').toLowerCase() === 'test' &&
    exact(environment, 'C1_SYNC_MAPPING_VERSION') ===
      PUBLISHED_STAGE1_MAPPING &&
    exact(environment, 'C1_SYNC_SCHEDULE_ENABLED').toLowerCase() === 'false' &&
    exact(environment, 'C1_UAT_ACTIVE').toLowerCase() !== 'true' &&
    exact(environment, 'C1_APPROVED_SUBJECT_UAT_ACTIVE').toLowerCase() !==
      'true' &&
    !exact(environment, 'C1_UAT_APPROVED_SUBJECT_NUMBER') &&
    /^[a-z0-9][a-z0-9-]{2,99}$/.test(acceptanceId) &&
    /^[a-f0-9]{64}$/.test(acceptanceFingerprint) &&
    SUBJECT_NUMBER_PATTERN.test(subjectNumber) &&
    exact(environment, 'C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE') ===
      'LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT';

  return {
    requested: true,
    valid,
    reason: valid ? null : 'LIVE_DEMO_SUBJECT_SCOPE_CONFIGURATION_INVALID',
    subjectNumber: valid ? subjectNumber : null,
  };
}
