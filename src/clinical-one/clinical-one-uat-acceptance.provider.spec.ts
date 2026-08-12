import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
} from '@prisma/client';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ClinicalOneUatAcceptanceDocument,
  clinicalOneUatDocumentFingerprint,
} from './clinical-one-uat-acceptance';
import {
  ClinicalOneUatAcceptanceProvider,
  inspectClinicalOneUatAcceptance,
} from './clinical-one-uat-acceptance.provider';

const acceptance: ClinicalOneUatAcceptanceDocument = {
  schemaVersion: 1,
  acceptanceId: 'zero2-stage1-uat-20260808',
  recordType: 'CONTROLLED_TEST_TENANT_STAGE1_UAT_ACCEPTANCE',
  decision: 'ACCEPTED',
  acceptedAt: '2026-08-08T10:20:00.000Z',
  acceptedBy: 'ZERO2_PROJECT_TEAM',
  studyId: '6CB2D67E502542918EEE047B62361193',
  mode: 'test',
  mapping: {
    mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
    fingerprint:
      '4b4f015e1ca032fc14b5595877161e54416ec0eaae785556d378a60fc0b2817b',
    status: 'PUBLISHED',
  },
  evidence: {
    evidenceType: 'NORMAL_INCREMENTAL',
    reportVersion: 1,
    reportGeneratedAt: '2026-08-08T10:10:00.000Z',
    reportFingerprint: '1'.repeat(64),
    runReference: '2'.repeat(24),
    windowDurationSeconds: 600,
    subjectsObserved: true,
  },
  verification: { allChecksPassed: true, cleanupVerified: true },
  authorizations: {
    manualIncrementalTestSync: true,
    manualFullTestSync: true,
    manualReprocessTestSync: true,
    automaticTestSync: true,
    productionSync: false,
  },
};

const payload = {
  studyId: acceptance.studyId,
  mode: 'test' as const,
  source: ClinicalOneSyncSource.API,
  execution: ClinicalOneSyncExecution.INCREMENTAL,
  trigger: 'MANUAL' as const,
  mappingVersion: acceptance.mapping.mappingVersion,
  windowStart: '2026-08-08T10:00:00.000Z',
  windowEnd: '2026-08-08T10:10:00.000Z',
};

function controlledEnvironment(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    C1_UAT_ACTIVE: 'true',
    C1_API_SYNC_ENABLED: 'true',
    C1_SYNC_SOURCE: 'API',
    C1_SYNC_STUDY_ID: acceptance.studyId,
    C1_SYNC_MODE: 'test',
    CLINICAL_ONE_MODE: 'test',
    C1_SYNC_MAPPING_VERSION: acceptance.mapping.mappingVersion,
    C1_SYNC_SCHEDULE_ENABLED: 'false',
    C1_SYNC_MAX_WINDOW_MINUTES: '60',
    JOB_MAX_ATTEMPTS: '1',
    MAX_C1_RETRIES: '1',
  };
}

function approvedSubjectEnvironment(): NodeJS.ProcessEnv {
  return {
    ...controlledEnvironment(),
    C1_UAT_ACTIVE: 'false',
    C1_APPROVED_SUBJECT_UAT_ACTIVE: 'true',
    C1_UAT_APPROVED_SUBJECT_NUMBER: 'Z08-0001',
  };
}

function customerEnvironment(): NodeJS.ProcessEnv {
  return {
    ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
    NODE_ENV: 'production',
    ENABLE_API_DOCS: 'false',
    C1_ADMIN_CREDENTIALS_ENABLED: 'true',
    C1_API_SYNC_ENABLED: 'true',
    C1_SYNC_SOURCE: 'API',
    C1_SYNC_MAPPING_VERSION: acceptance.mapping.mappingVersion,
    C1_SYNC_SCHEDULE_ENABLED: 'false',
    C1_UAT_ACTIVE: 'false',
    C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
    C1_UAT_APPROVED_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_NUMBER: '',
    C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE: '',
    C1_SYNC_UAT_ACCEPTANCE_ID: '',
    C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
    DEMO_USER_PASSWORD: '',
    CLINICAL_ONE_CLIENT_ID: '',
    CLINICAL_ONE_CLIENT_SECRET: '',
    C1_CREDENTIAL_FILE: '',
  };
}

describe('ClinicalOneUatAcceptanceProvider', () => {
  it('fails closed when no immutable acceptance is selected', async () => {
    await expect(new ClinicalOneUatAcceptanceProvider().state({})).resolves.toMatchObject({
      accepted: false,
      reason: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
    });
  });

  it('uses the customer execution policy without an Acceptance ID or UAT switch', async () => {
    const provider = new ClinicalOneUatAcceptanceProvider();
    await expect(provider.state(customerEnvironment())).resolves.toMatchObject({
      executionPolicy: 'CUSTOMER',
      accepted: true,
      controlledUat: false,
      acceptanceId: null,
      authorizations: {
        manualIncrementalTestSync: true,
        manualFullTestSync: true,
        manualReprocessTestSync: true,
        automaticTestSync: true,
      },
    });
    const original = process.env;
    process.env = customerEnvironment();
    try {
      for (const execution of [
        ClinicalOneSyncExecution.INCREMENTAL,
        ClinicalOneSyncExecution.FULL,
        ClinicalOneSyncExecution.REPROCESS,
      ]) {
        await expect(
          provider.assertAuthorized({ ...payload, execution }),
        ).resolves.toBeUndefined();
      }
      await expect(
        provider.assertAuthorized({ ...payload, trigger: 'SCHEDULED' }),
      ).resolves.toBeUndefined();
    } finally {
      process.env = original;
    }
  });

  it('allows only the narrow controlled Batch 7I evidence-establishment profile', async () => {
    const provider = new ClinicalOneUatAcceptanceProvider();
    await expect(provider.state(controlledEnvironment())).resolves.toMatchObject({
      accepted: true,
      controlledUat: true,
      authorizations: { manualIncrementalTestSync: true },
    });
    await expect(
      provider.state({
        ...controlledEnvironment(),
        C1_SYNC_SCHEDULE_ENABLED: 'true',
      }),
    ).resolves.toMatchObject({
      accepted: false,
      reason: 'CONTROLLED_UAT_CONFIGURATION_INVALID',
    });
  });

  it('authorizes only manual REPROCESS for the Batch 7K approved-subject profile', async () => {
    const provider = new ClinicalOneUatAcceptanceProvider();
    await expect(
      provider.state(approvedSubjectEnvironment()),
    ).resolves.toMatchObject({
      accepted: true,
      controlledUat: true,
      authorizations: {
        manualIncrementalTestSync: false,
        manualReprocessTestSync: true,
        automaticTestSync: false,
      },
    });
    const original = process.env;
    process.env = approvedSubjectEnvironment();
    try {
      await expect(
        provider.assertAuthorized({
          ...payload,
          execution: ClinicalOneSyncExecution.REPROCESS,
        }),
      ).resolves.toBeUndefined();
      await expect(provider.assertAuthorized(payload)).rejects.toMatchObject({
        code: 'SYNC_EXECUTION_NOT_ACCEPTED',
      });
    } finally {
      process.env = original;
    }
  });

  it('loads a selected record only when its ID and canonical fingerprint match', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zero2-uat-'));
    try {
      await writeFile(
        join(directory, `${acceptance.acceptanceId}.json`),
        `${JSON.stringify(acceptance, null, 2)}\n`,
        'utf8',
      );
      const fingerprint = clinicalOneUatDocumentFingerprint(acceptance);
      await expect(
        inspectClinicalOneUatAcceptance(acceptance.acceptanceId, directory),
      ).resolves.toMatchObject({
        document: { acceptanceId: acceptance.acceptanceId },
        fingerprint,
      });
      const environment = {
        C1_SYNC_UAT_ACCEPTANCE_ID: acceptance.acceptanceId,
        C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: fingerprint,
      };
      const provider = new ClinicalOneUatAcceptanceProvider();
      await expect(provider.state(environment, directory)).resolves.toMatchObject({
        accepted: true,
        controlledUat: false,
        acceptanceId: acceptance.acceptanceId,
        fingerprint,
      });
      await expect(
        provider.state(
          {
            ...environment,
            C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '0'.repeat(64),
          },
          directory,
        ),
      ).resolves.toMatchObject({
        accepted: false,
        reason: 'UAT_ACCEPTANCE_INVALID',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps the evidence-establishment bypass narrower than normal accepted runtime', async () => {
    const provider = new ClinicalOneUatAcceptanceProvider();
    const original = process.env;
    process.env = controlledEnvironment();
    try {
      await expect(provider.assertAuthorized(payload)).resolves.toBeUndefined();
      await expect(
        provider.assertAuthorized({ ...payload, trigger: 'SCHEDULED' }),
      ).rejects.toMatchObject({ code: 'AUTOMATIC_SCHEDULE_NOT_APPROVED' });
      for (const execution of [
        ClinicalOneSyncExecution.FULL,
        ClinicalOneSyncExecution.REPROCESS,
      ]) {
        await expect(
          provider.assertAuthorized({ ...payload, execution }),
        ).rejects.toMatchObject({ code: 'SYNC_EXECUTION_NOT_ACCEPTED' });
      }
    } finally {
      process.env = original;
    }
  });

  it('authorizes all customer-approved TEST operations from an accepted record', async () => {
    const provider = new ClinicalOneUatAcceptanceProvider();
    jest.spyOn(provider, 'state').mockResolvedValue({
      executionPolicy: 'UAT',
      accepted: true,
      controlledUat: false,
      acceptanceId: acceptance.acceptanceId,
      fingerprint: 'a'.repeat(64),
      reason: null,
      authorizations: { ...acceptance.authorizations },
    });

    for (const execution of [
      ClinicalOneSyncExecution.INCREMENTAL,
      ClinicalOneSyncExecution.FULL,
      ClinicalOneSyncExecution.REPROCESS,
    ]) {
      await expect(
        provider.assertAuthorized({ ...payload, execution }),
      ).resolves.toBeUndefined();
    }
    await expect(
      provider.assertAuthorized({ ...payload, trigger: 'SCHEDULED' }),
    ).resolves.toBeUndefined();
    await expect(
      provider.assertAuthorized({
        ...payload,
        trigger: 'SCHEDULED',
        execution: ClinicalOneSyncExecution.FULL,
      }),
    ).rejects.toMatchObject({ code: 'AUTOMATIC_SCHEDULE_NOT_APPROVED' });
  });
});
