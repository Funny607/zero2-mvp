import { Injectable } from '@nestjs/common';
import { ClinicalOneSyncExecution } from '@prisma/client';
import { lstat, readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import {
  controlledClinicalOneApprovedSubjectUatState,
  controlledClinicalOneUatState,
} from '../common/config/clinical-one-uat.config';
import {
  customerProfileSafetyViolations,
  getZero2DeploymentProfile,
  type Zero2DeploymentProfile,
} from '../common/config/deployment-profile.config';
import { ClinicalOneSyncError } from './clinical-one.errors';
import {
  ClinicalOneUatAcceptanceDocument,
  clinicalOneUatDocumentFingerprint,
  parseClinicalOneUatAcceptanceDocument,
} from './clinical-one-uat-acceptance';
import { ClinicalOneSyncJobPayload } from './clinical-one-sync.types';
import { CLINICAL_ONE_STAGE1_UAT_MAPPING } from './clinical-one-uat-report';

const ZERO2_STUDY_ID = '6CB2D67E502542918EEE047B62361193';
const ACCEPTANCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,99}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MAX_ACCEPTANCE_BYTES = 64 * 1024;

export const CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY = resolve(
  process.cwd(),
  'config',
  'clinical-one',
  'uat-acceptance',
);

export interface ClinicalOneUatAcceptanceState {
  executionPolicy: Zero2DeploymentProfile;
  accepted: boolean;
  controlledUat: boolean;
  acceptanceId: string | null;
  fingerprint: string | null;
  reason: string | null;
  authorizations: {
    manualIncrementalTestSync: boolean;
    manualFullTestSync: boolean;
    manualReprocessTestSync: boolean;
    automaticTestSync: boolean;
    productionSync: boolean;
  };
}

const noAuthorizations = Object.freeze({
  manualIncrementalTestSync: false,
  manualFullTestSync: false,
  manualReprocessTestSync: false,
  automaticTestSync: false,
  productionSync: false,
});

const controlledAuthorizations = Object.freeze({
  manualIncrementalTestSync: true,
  manualFullTestSync: false,
  manualReprocessTestSync: false,
  automaticTestSync: false,
  productionSync: false,
});

const approvedSubjectAuthorizations = Object.freeze({
  manualIncrementalTestSync: false,
  manualFullTestSync: false,
  manualReprocessTestSync: true,
  automaticTestSync: false,
  productionSync: false,
});

function selected(environment: NodeJS.ProcessEnv, name: string): string {
  return environment[name]?.trim() ?? '';
}

function rejected(
  reason: string,
  executionPolicy: Zero2DeploymentProfile = 'UAT',
): ClinicalOneUatAcceptanceState {
  return {
    executionPolicy,
    accepted: false,
    controlledUat: false,
    acceptanceId: null,
    fingerprint: null,
    reason,
    authorizations: { ...noAuthorizations },
  };
}

export async function loadClinicalOneUatAcceptance(
  acceptanceId: string,
  expectedFingerprint: string,
  directory = CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY,
): Promise<{
  document: ClinicalOneUatAcceptanceDocument;
  fingerprint: string;
}> {
  if (!SHA256_PATTERN.test(expectedFingerprint)) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  const inspected = await inspectClinicalOneUatAcceptance(
    acceptanceId,
    directory,
  );
  if (inspected.fingerprint !== expectedFingerprint) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  return inspected;
}

export async function inspectClinicalOneUatAcceptance(
  acceptanceId: string,
  directory = CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY,
): Promise<{
  document: ClinicalOneUatAcceptanceDocument;
  fingerprint: string;
}> {
  if (!ACCEPTANCE_ID_PATTERN.test(acceptanceId)) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  const path = resolve(directory, `${acceptanceId}.json`);
  if (!path.startsWith(`${resolve(directory)}${sep}`)) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  const metadata = await lstat(path);
  if (
    metadata.isSymbolicLink() ||
    !metadata.isFile() ||
    metadata.size < 2 ||
    metadata.size > MAX_ACCEPTANCE_BYTES
  ) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  const raw = await readFile(path, 'utf8');
  const value: unknown = JSON.parse(raw);
  const document = parseClinicalOneUatAcceptanceDocument(value);
  const fingerprint = clinicalOneUatDocumentFingerprint(value);
  if (document.acceptanceId !== acceptanceId) {
    throw new Error('UAT_ACCEPTANCE_INVALID');
  }
  return { document, fingerprint };
}

@Injectable()
export class ClinicalOneUatAcceptanceProvider {
  async state(
    environment: NodeJS.ProcessEnv = process.env,
    directory = CLINICAL_ONE_UAT_ACCEPTANCE_DIRECTORY,
  ): Promise<ClinicalOneUatAcceptanceState> {
    const executionPolicy = getZero2DeploymentProfile(environment);
    if (executionPolicy === 'CUSTOMER') {
      const violations = customerProfileSafetyViolations(environment);
      if (violations.length > 0) {
        return rejected('CUSTOMER_PROFILE_CONFIGURATION_INVALID', 'CUSTOMER');
      }
      return {
        executionPolicy: 'CUSTOMER',
        accepted: true,
        controlledUat: false,
        acceptanceId: null,
        fingerprint: null,
        reason: null,
        authorizations: {
          manualIncrementalTestSync: true,
          manualFullTestSync: true,
          manualReprocessTestSync: true,
          automaticTestSync: true,
          productionSync: true,
        },
      };
    }

    const approvedSubject =
      controlledClinicalOneApprovedSubjectUatState(environment);
    if (approvedSubject.requested) {
      if (!approvedSubject.valid) {
        return rejected(
          approvedSubject.reason ??
            'APPROVED_SUBJECT_UAT_CONFIGURATION_INVALID',
          executionPolicy,
        );
      }
      return {
        executionPolicy,
        accepted: true,
        controlledUat: true,
        acceptanceId: null,
        fingerprint: null,
        reason: null,
        authorizations: { ...approvedSubjectAuthorizations },
      };
    }
    const controlled = controlledClinicalOneUatState(environment);
    if (controlled.requested) {
      if (!controlled.valid) {
        return rejected(
          controlled.reason ?? 'CONTROLLED_UAT_CONFIGURATION_INVALID',
          executionPolicy,
        );
      }
      return {
        executionPolicy,
        accepted: true,
        controlledUat: true,
        acceptanceId: null,
        fingerprint: null,
        reason: null,
        authorizations: { ...controlledAuthorizations },
      };
    }

    const acceptanceId = selected(environment, 'C1_SYNC_UAT_ACCEPTANCE_ID');
    const expectedFingerprint = selected(
      environment,
      'C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT',
    );
    if (!acceptanceId && !expectedFingerprint) {
      return rejected('UAT_ACCEPTANCE_NOT_CONFIGURED', executionPolicy);
    }
    if (!acceptanceId || !expectedFingerprint) {
      return rejected('UAT_ACCEPTANCE_INVALID', executionPolicy);
    }

    try {
      const loaded = await loadClinicalOneUatAcceptance(
        acceptanceId,
        expectedFingerprint,
        directory,
      );
      return {
        executionPolicy,
        accepted: true,
        controlledUat: false,
        acceptanceId: loaded.document.acceptanceId,
        fingerprint: loaded.fingerprint,
        reason: null,
        authorizations: { ...loaded.document.authorizations },
      };
    } catch {
      return rejected('UAT_ACCEPTANCE_INVALID', executionPolicy);
    }
  }

  async assertAuthorized(payload: ClinicalOneSyncJobPayload): Promise<void> {
    const state = await this.state();
    if (!state.accepted) {
      throw new ClinicalOneSyncError(
        state.reason ?? 'UAT_ACCEPTANCE_NOT_CONFIGURED',
      );
    }
    if (state.executionPolicy === 'CUSTOMER') {
      if (
        payload.trigger === 'SCHEDULED' &&
        payload.execution !== ClinicalOneSyncExecution.INCREMENTAL
      ) {
        throw new ClinicalOneSyncError('AUTOMATIC_SCHEDULE_INVALID_EXECUTION');
      }
      return;
    }
    if (
      payload.studyId !== ZERO2_STUDY_ID ||
      payload.mode !== 'test' ||
      payload.mappingVersion !== CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion
    ) {
      throw new ClinicalOneSyncError('UAT_ACCEPTANCE_INVALID');
    }
    if (payload.trigger === 'SCHEDULED') {
      if (
        payload.execution !== ClinicalOneSyncExecution.INCREMENTAL ||
        !state.authorizations.automaticTestSync
      ) {
        throw new ClinicalOneSyncError('AUTOMATIC_SCHEDULE_NOT_APPROVED');
      }
      return;
    }
    const executionAuthorized =
      (payload.execution === ClinicalOneSyncExecution.INCREMENTAL &&
        state.authorizations.manualIncrementalTestSync) ||
      (payload.execution === ClinicalOneSyncExecution.FULL &&
        state.authorizations.manualFullTestSync) ||
      (payload.execution === ClinicalOneSyncExecution.REPROCESS &&
        state.authorizations.manualReprocessTestSync);
    if (!executionAuthorized) {
      throw new ClinicalOneSyncError('SYNC_EXECUTION_NOT_ACCEPTED');
    }
  }
}
