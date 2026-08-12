import {
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
} from '@prisma/client';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClinicalOneConfigError } from '../clinical-one/clinical-one.errors';
import { SyncService } from './sync.service';

const configuration = {
  id: 'configuration-1',
  studyId: '6CB2D67E502542918EEE047B62361193',
  mode: 'test',
  source: ClinicalOneSyncSource.FIXTURE,
  mappingVersion: 'fixture-v1',
  scheduleEnabled: false,
  intervalMinutes: 15,
  overlapSeconds: 60,
  initialLookbackMinutes: 60,
  nextRunAt: null,
  lastScheduledAt: null,
  lastEnqueuedJobId: null,
  lastScheduleErrorCode: null,
  updatedById: null,
  createdAt: new Date('2026-08-04T00:00:00.000Z'),
  updatedAt: new Date('2026-08-04T00:00:00.000Z'),
};

const acceptedUatState = {
  executionPolicy: 'UAT' as const,
  accepted: true,
  controlledUat: false,
  acceptanceId: 'zero2-stage1-uat-20260808',
  fingerprint: 'a'.repeat(64),
  reason: null,
  authorizations: {
    manualIncrementalTestSync: true,
    manualFullTestSync: true,
    manualReprocessTestSync: true,
    automaticTestSync: true,
    productionSync: false,
  },
};

const publishedApiConfiguration = {
  ...configuration,
  source: ClinicalOneSyncSource.API,
  mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
};

function serviceWith(overrides: Record<string, any> = {}) {
  const prisma = {
    clinicalOneSyncConfiguration: {
      upsert: jest.fn().mockResolvedValue(configuration),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    clinicalOneSyncCursor: { findUnique: jest.fn() },
    clinicalOneSyncRun: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    backgroundJob: { findFirst: jest.fn() },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn((callback: any) => callback(prisma)),
    ...overrides,
  };
  const jobs = {
    enqueueClinicalOneSync: jest.fn(),
    retry: jest.fn(),
  };
  const mappingProvider = {
    get: jest.fn(),
    list: jest.fn(),
    describe: jest.fn(),
  };
  const uatAcceptanceProvider = {
    state: jest.fn().mockResolvedValue({
      accepted: false,
      controlledUat: false,
      acceptanceId: null,
      fingerprint: null,
      reason: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
      authorizations: {
        manualIncrementalTestSync: false,
        manualFullTestSync: false,
        manualReprocessTestSync: false,
        automaticTestSync: false,
        productionSync: false,
      },
    }),
  };
  return {
    prisma,
    jobs,
    mappingProvider,
    uatAcceptanceProvider,
    service: new SyncService(
      prisma as any,
      jobs as any,
      mappingProvider as any,
      uatAcceptanceProvider as any,
    ),
  };
}

function restoreEnvironment(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('SyncService control plane', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSource = process.env.C1_SYNC_SOURCE;
  const originalApiGate = process.env.C1_API_SYNC_ENABLED;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.C1_SYNC_SOURCE = 'FIXTURE';
    process.env.C1_API_SYNC_ENABLED = 'false';
  });

  afterEach(() => {
    restoreEnvironment('NODE_ENV', originalNodeEnv);
    restoreEnvironment('C1_SYNC_SOURCE', originalSource);
    restoreEnvironment('C1_API_SYNC_ENABLED', originalApiGate);
  });

  it('returns sanitized fixture readiness, cursor, and run state', async () => {
    const { service, prisma, mappingProvider } = serviceWith();
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue({
      lastSuccessfulWindowEnd: new Date('2026-08-04T01:00:00.000Z'),
      lastSuccessfulRunId: 'run-1',
      leaseExpiresAt: null,
    });
    prisma.clinicalOneSyncRun.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'run-1', status: JobStatus.SUCCESS })
      .mockResolvedValueOnce({ id: 'run-1', status: JobStatus.SUCCESS });

    await expect(
      service.status(new Date('2026-08-04T02:00:00.000Z')),
    ).resolves.toMatchObject({
      configuration: {
        studyId: configuration.studyId,
        source: ClinicalOneSyncSource.FIXTURE,
      },
      readiness: { runnable: true, mappingStatus: 'FIXTURE', reasons: [] },
      cursor: { lastSuccessfulRunId: 'run-1', leaseActive: false },
      activeRun: null,
    });
    expect(mappingProvider.get).not.toHaveBeenCalled();
  });

  it('builds an incremental window from the cursor with the safety overlap', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue({
      lastSuccessfulWindowEnd: new Date('2026-08-04T01:00:00.000Z'),
    });
    jobs.enqueueClinicalOneSync.mockResolvedValue({
      id: 'job-1',
      status: JobStatus.PENDING,
    });
    prisma.clinicalOneSyncRun.findUnique.mockResolvedValue({ id: 'run-1' });

    await service.trigger(
      { id: 'user-1' } as any,
      { execution: ClinicalOneSyncExecution.INCREMENTAL },
      new Date('2026-08-04T01:15:00.789Z'),
    );

    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedBy: { id: 'user-1' },
        source: ClinicalOneSyncSource.FIXTURE,
        trigger: 'MANUAL',
        windowStart: new Date('2026-08-04T00:59:00.000Z'),
        windowEnd: new Date('2026-08-04T01:15:00.000Z'),
      }),
    );
  });

  it('queues a bounded full discovery with the server-owned study window', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    jobs.enqueueClinicalOneSync.mockResolvedValue({
      id: 'job-full',
      status: JobStatus.PENDING,
    });
    prisma.clinicalOneSyncRun.findUnique.mockResolvedValue({ id: 'run-full' });

    await service.trigger(
      { id: 'user-1' } as any,
      { execution: ClinicalOneSyncExecution.FULL },
      new Date('2026-08-04T01:15:00.789Z'),
    );

    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: ClinicalOneSyncExecution.FULL,
        windowStart: new Date('2023-01-01T00:00:00.000Z'),
        windowEnd: new Date('2026-08-04T01:15:00.000Z'),
      }),
    );
    expect(prisma.clinicalOneSyncCursor.findUnique).not.toHaveBeenCalled();
  });

  it('lists and atomically selects an immutable mapping version with audit', async () => {
    const { service, prisma, mappingProvider } = serviceWith();
    const summary = {
      mappingVersion: 'fixture-v2',
      fingerprint: 'f'.repeat(64),
      status: 'DRAFT',
      studyId: configuration.studyId,
      mode: configuration.mode,
      stage: 'stage1',
      studyVersions: ['fixture-1.0.0'],
      activationBlockers: ['SANDBOX_PROBE_REQUIRED'],
      sourceCount: 25,
      fieldCount: 30,
    };
    mappingProvider.list.mockResolvedValue([summary]);
    mappingProvider.describe.mockResolvedValue(summary);
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    prisma.clinicalOneSyncConfiguration.update.mockResolvedValue({
      ...configuration,
      mappingVersion: summary.mappingVersion,
      updatedById: 'user-1',
    });

    await expect(service.mappings()).resolves.toMatchObject({
      activeMappingVersion: configuration.mappingVersion,
      data: [{ mappingVersion: 'fixture-v2', selected: false }],
    });
    await expect(
      service.updateMapping(
        { id: 'user-1' } as any,
        { mappingVersion: 'fixture-v2' },
      ),
    ).resolves.toMatchObject({
      mapping: { mappingVersion: 'fixture-v2', selected: true },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'C1_SYNC_MAPPING_UPDATED',
          beforeJson: { mappingVersion: configuration.mappingVersion },
          afterJson: expect.objectContaining({
            mappingVersion: 'fixture-v2',
            fingerprint: 'f'.repeat(64),
          }),
        }),
      }),
    );
  });

  it('fixes mapping selection to the published customer mapping', async () => {
    const previousProfile = process.env.ZERO2_DEPLOYMENT_PROFILE;
    process.env.ZERO2_DEPLOYMENT_PROFILE = 'CUSTOMER';
    try {
      const { service, prisma, mappingProvider } = serviceWith();
      prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
        publishedApiConfiguration,
      );
      mappingProvider.list.mockResolvedValue([
        {
          mappingVersion: 'zero2-test-stage1-1.0.0.37-v1',
          status: 'DRAFT',
        },
        {
          mappingVersion: publishedApiConfiguration.mappingVersion,
          status: 'PUBLISHED',
        },
      ]);

      await expect(service.mappings()).resolves.toMatchObject({
        activeMappingVersion: publishedApiConfiguration.mappingVersion,
        data: [{
          mappingVersion: publishedApiConfiguration.mappingVersion,
          selected: true,
        }],
      });
      await expect(
        service.updateMapping(
          { id: 'user-1' } as any,
          { mappingVersion: 'zero2-test-stage1-1.0.0.37-v1' },
        ),
      ).rejects.toThrow('fixed by the customer deployment profile');
      expect(mappingProvider.describe).not.toHaveBeenCalled();
    } finally {
      restoreEnvironment('ZERO2_DEPLOYMENT_PROFILE', previousProfile);
    }
  });

  it('maps unregistered mapping versions to safe client errors', async () => {
    const { service, mappingProvider } = serviceWith();
    mappingProvider.describe.mockRejectedValue(
      new ClinicalOneConfigError('private path or parser detail'),
    );

    await expect(service.mapping('missing-v1')).rejects.toMatchObject({
      status: 404,
      message: 'Clinical One mapping version not found',
    });
    await expect(
      service.updateMapping(
        { id: 'user-1' } as any,
        { mappingVersion: 'missing-v1' },
      ),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Clinical One mapping version is not registered',
    });
  });

  it('returns run attempts and safe errors and retries by run id', async () => {
    const { service, prisma, jobs } = serviceWith();
    const run = {
      id: 'run-1',
      jobId: 'job-1',
      studyId: configuration.studyId,
      mode: configuration.mode,
      job: { attempts: [{ attemptNumber: 1, status: JobStatus.FAILED }] },
      errors: [
        {
          phase: 'SUBJECT_LOAD',
          errorCode: 'C1_HTTP_503',
          subjectReference: 'a'.repeat(64),
        },
      ],
    };
    prisma.clinicalOneSyncRun.findUnique.mockResolvedValue(run);
    jobs.retry.mockResolvedValue({ id: 'job-1', status: JobStatus.PENDING });

    await expect(service.run('run-1')).resolves.toMatchObject({
      id: 'run-1',
      errors: [{ subjectReference: 'a'.repeat(64) }],
    });
    await expect(
      service.retry({ id: 'user-1' } as any, 'run-1'),
    ).resolves.toMatchObject({
      job: { id: 'job-1', status: JobStatus.PENDING },
    });
    expect(jobs.retry).toHaveBeenCalledWith('job-1', { id: 'user-1' });
  });

  it('reprocesses the exact window of a prior run under the selected mapping', async () => {
    const { service, prisma, jobs } = serviceWith();
    const priorRun = {
      id: 'run-prior',
      jobId: 'job-prior',
      studyId: configuration.studyId,
      mode: configuration.mode,
      windowStart: new Date('2026-08-04T00:00:00.000Z'),
      windowEnd: new Date('2026-08-04T01:00:00.000Z'),
    };
    prisma.clinicalOneSyncRun.findUnique
      .mockResolvedValueOnce(priorRun)
      .mockResolvedValueOnce({ id: 'run-reprocess' });
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    jobs.enqueueClinicalOneSync.mockResolvedValue({
      id: 'job-reprocess',
      status: JobStatus.PENDING,
    });

    await expect(
      service.reprocess(
        { id: 'user-1' } as any,
        'run-prior',
        new Date('2026-08-05T00:00:00.000Z'),
      ),
    ).resolves.toMatchObject({
      sourceRunId: 'run-prior',
      job: { id: 'job-reprocess' },
    });
    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: ClinicalOneSyncExecution.REPROCESS,
        mappingVersion: configuration.mappingVersion,
        windowStart: priorRun.windowStart,
        windowEnd: priorRun.windowEnd,
      }),
    );
  });

  it('requires a new FULL execution instead of reprocessing a historic full window', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.clinicalOneSyncRun.findUnique.mockResolvedValue({
      id: 'run-full',
      jobId: 'job-full',
      studyId: configuration.studyId,
      mode: configuration.mode,
      execution: ClinicalOneSyncExecution.FULL,
      windowStart: new Date(0),
      windowEnd: new Date('2026-08-04T01:00:00.000Z'),
    });

    await expect(
      service.reprocess({ id: 'user-1' } as any, 'run-full'),
    ).rejects.toThrow('starting a new FULL execution');
    expect(jobs.enqueueClinicalOneSync).not.toHaveBeenCalled();
  });

  it('rejects a second manual run while one is active', async () => {
    const { service, prisma, jobs } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue({
      id: 'job-active',
      status: JobStatus.RUNNING,
    });

    await expect(
      service.trigger(
        { id: 'user-1' } as any,
        { execution: ClinicalOneSyncExecution.INCREMENTAL },
      ),
    ).rejects.toThrow('already queued or running');
    expect(jobs.enqueueClinicalOneSync).not.toHaveBeenCalled();
  });

  it.each([
    '2026-08-04',
    '2026-08-04T00:00:00',
  ])('rejects a direct reprocess timestamp without a timezone: %s', async (windowStart) => {
    const { service, prisma } = serviceWith();
    prisma.backgroundJob.findFirst.mockResolvedValue(null);

    await expect(
      service.trigger(
        { id: 'user-1' } as any,
        {
          execution: ClinicalOneSyncExecution.REPROCESS,
          windowStart,
          windowEnd: '2026-08-04T01:00:00.000Z',
        },
      ),
    ).rejects.toThrow('explicit timezone');
  });

  it('persists and audits schedule changes without credentials', async () => {
    const { service, prisma } = serviceWith();
    const updated = {
      ...configuration,
      scheduleEnabled: true,
      intervalMinutes: 30,
      nextRunAt: new Date('2026-08-04T02:00:00.000Z'),
      updatedById: 'user-1',
    };
    prisma.clinicalOneSyncConfiguration.update.mockResolvedValue(updated);

    await service.updateSchedule(
      { id: 'user-1' } as any,
      {
        enabled: true,
        intervalMinutes: 30,
        overlapSeconds: 60,
        initialLookbackMinutes: 120,
      },
      new Date('2026-08-04T02:00:00.000Z'),
    );

    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'C1_SYNC_SCHEDULE_UPDATED',
          actorUserId: 'user-1',
        }),
      }),
    );
  });

  it('atomically claims one due schedule and queues a scheduled job', async () => {
    const dueConfiguration = {
      ...configuration,
      scheduleEnabled: true,
      nextRunAt: new Date('2026-08-04T01:59:00.000Z'),
    };
    const { service, prisma, jobs } = serviceWith();
    prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
      dueConfiguration,
    );
    prisma.clinicalOneSyncConfiguration.updateMany.mockResolvedValue({
      count: 1,
    });
    prisma.clinicalOneSyncConfiguration.update.mockResolvedValue(
      dueConfiguration,
    );
    prisma.backgroundJob.findFirst.mockResolvedValue(null);
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    jobs.enqueueClinicalOneSync.mockResolvedValue({ id: 'job-scheduled' });

    await expect(
      service.enqueueDueScheduledSync(
        new Date('2026-08-04T02:00:00.000Z'),
      ),
    ).resolves.toMatchObject({ id: 'job-scheduled' });
    expect(prisma.clinicalOneSyncConfiguration.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ nextRunAt: { lte: expect.any(Date) } }),
      }),
    );
    expect(jobs.enqueueClinicalOneSync).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'SCHEDULED' }),
    );
  });

  it('keeps the fixture source fail-closed in production', async () => {
    process.env.NODE_ENV = 'production';
    const { service, prisma } = serviceWith();
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);

    await expect(service.status()).resolves.toMatchObject({
      readiness: {
        runnable: false,
        reasons: ['FIXTURE_SOURCE_DISABLED'],
      },
    });
  });

  it('reports the independent API and draft-mapping gates without a network call', async () => {
    process.env.C1_SYNC_SOURCE = 'API';
    const apiConfiguration = {
      ...configuration,
      source: ClinicalOneSyncSource.API,
      mappingVersion: 'draft-v1',
    };
    const { service, prisma, mappingProvider } = serviceWith();
    prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
      apiConfiguration,
    );
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);
    mappingProvider.get.mockResolvedValue({
      mapping: {
        status: 'DRAFT',
        activationBlockers: ['TENANT_CONFIRMATION'],
        studyId: apiConfiguration.studyId,
        mode: apiConfiguration.mode,
      },
    });

    await expect(service.status()).resolves.toMatchObject({
      readiness: {
        runnable: false,
        clientConfigurationReady: false,
        reasons: expect.arrayContaining([
          'API_SOURCE_NOT_ENABLED',
          'MAPPING_NOT_PUBLISHED',
          'MAPPING_ACTIVATION_BLOCKED',
        ]),
      },
    });
    expect(mappingProvider.get).toHaveBeenCalledWith('draft-v1');
  });

  it('reports missing UAT acceptance independently of API and mapping gates', async () => {
    process.env.C1_SYNC_SOURCE = 'API';
    process.env.C1_API_SYNC_ENABLED = 'true';
    const { service, prisma, mappingProvider } = serviceWith();
    prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
      publishedApiConfiguration,
    );
    prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
    prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);
    mappingProvider.get.mockResolvedValue({
      mapping: {
        status: 'PUBLISHED',
        activationBlockers: [],
        studyId: publishedApiConfiguration.studyId,
        mode: publishedApiConfiguration.mode,
      },
      fingerprint:
        '0d9b9697c017232b8e45227a44d6a6f49a1f5584dee6897149eb7b73551affff',
    });

    await expect(service.status()).resolves.toMatchObject({
      readiness: {
        runnable: false,
        apiGateEnabled: true,
        clientConfigurationReady: false,
        uatAcceptance: {
          accepted: false,
          reason: 'UAT_ACCEPTANCE_NOT_CONFIGURED',
        },
        reasons: ['UAT_ACCEPTANCE_NOT_CONFIGURED'],
      },
    });
  });

  it('moves the customer profile from awaiting credentials to ready without UAT acceptance', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zero2-customer-ready-'));
    const credentialPath = join(directory, 'clinical_one.json');
    const original = process.env;
    const customerPolicy = {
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
    process.env = {
      ...original,
      ZERO2_DEPLOYMENT_PROFILE: 'CUSTOMER',
      NODE_ENV: 'production',
      ENABLE_API_DOCS: 'false',
      C1_ADMIN_CREDENTIALS_ENABLED: 'true',
      C1_ADMIN_CREDENTIAL_STORE: credentialPath,
      C1_API_SYNC_ENABLED: 'true',
      C1_SYNC_SOURCE: 'API',
      C1_SYNC_STUDY_ID: publishedApiConfiguration.studyId,
      C1_SYNC_MODE: 'test',
      C1_SYNC_MAPPING_VERSION: publishedApiConfiguration.mappingVersion,
      C1_SYNC_SCHEDULE_ENABLED: 'false',
      C1_UAT_ACTIVE: 'false',
      C1_APPROVED_SUBJECT_UAT_ACTIVE: 'false',
      C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE: 'false',
      C1_SYNC_UAT_ACCEPTANCE_ID: '',
      C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT: '',
      DEMO_USER_PASSWORD: '',
      CLINICAL_ONE_DOMAIN: 'https://clinical-one.customer.test',
      CLINICAL_ONE_TOKEN_URL: 'https://identity.customer.test/oauth/token',
      CLINICAL_ONE_STUDY_ID: publishedApiConfiguration.studyId,
      CLINICAL_ONE_MODE: 'test',
      CLINICAL_ONE_SCOPE: 'customer.read',
      CLINICAL_ONE_ALLOWED_API_HOSTS: 'clinical-one.customer.test',
      CLINICAL_ONE_ALLOWED_TOKEN_HOSTS: 'identity.customer.test',
      CLINICAL_ONE_CLIENT_ID: '',
      CLINICAL_ONE_CLIENT_SECRET: '',
      C1_CREDENTIAL_FILE: '',
    };
    try {
      const { service, prisma, mappingProvider, uatAcceptanceProvider } = serviceWith();
      prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
        publishedApiConfiguration,
      );
      prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
      prisma.clinicalOneSyncRun.findFirst.mockResolvedValue(null);
      mappingProvider.get.mockResolvedValue({
        mapping: {
          status: 'PUBLISHED',
          activationBlockers: [],
          studyId: publishedApiConfiguration.studyId,
          mode: publishedApiConfiguration.mode,
        },
        fingerprint: 'f'.repeat(64),
      });
      uatAcceptanceProvider.state.mockResolvedValue(customerPolicy);

      await expect(service.status()).resolves.toMatchObject({
        configuration: { deploymentProfile: 'CUSTOMER' },
        readiness: {
          runnable: false,
          credentialsConfigured: false,
          reasons: ['CREDENTIALS_NOT_CONFIGURED'],
          uatAcceptance: { executionPolicy: 'CUSTOMER', acceptanceId: null },
        },
      });

      await writeFile(
        credentialPath,
        JSON.stringify({ clientId: 'customer-client', clientSecret: 'customer-secret' }),
        { encoding: 'utf8', mode: 0o600 },
      );
      await expect(service.status()).resolves.toMatchObject({
        readiness: {
          runnable: true,
          clientConfigurationReady: true,
          credentialsConfigured: true,
          reasons: [],
        },
      });
    } finally {
      process.env = original;
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('permits every customer-authorised TEST sync operation', async () => {
    const names = [
      'CLINICAL_ONE_DOMAIN',
      'CLINICAL_ONE_TOKEN_URL',
      'CLINICAL_ONE_STUDY_ID',
      'CLINICAL_ONE_MODE',
      'CLINICAL_ONE_SCOPE',
      'CLINICAL_ONE_CLIENT_ID',
      'CLINICAL_ONE_CLIENT_SECRET',
      'CLINICAL_ONE_ALLOWED_API_HOSTS',
      'CLINICAL_ONE_ALLOWED_TOKEN_HOSTS',
      'CLINICAL_ONE_REQUEST_TIMEOUT_MS',
      'MAX_C1_RETRIES',
      'C1_RETRY_DELAY_MS',
      'C1_TOKEN_REFRESH_SKEW_SECONDS',
      'C1_ITEM_IDS_PER_REQUEST',
      'C1_NEW_SUBJECT_EVENT',
    ] as const;
    const prior = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    Object.assign(process.env, {
      C1_SYNC_SOURCE: 'API',
      C1_API_SYNC_ENABLED: 'true',
      CLINICAL_ONE_DOMAIN: 'https://clinical-one.test',
      CLINICAL_ONE_TOKEN_URL: 'https://identity.test/oauth/token',
      CLINICAL_ONE_STUDY_ID: publishedApiConfiguration.studyId,
      CLINICAL_ONE_MODE: 'test',
      CLINICAL_ONE_SCOPE: 'test.read',
      CLINICAL_ONE_CLIENT_ID: 'test-client',
      CLINICAL_ONE_CLIENT_SECRET: 'test-secret',
      CLINICAL_ONE_ALLOWED_API_HOSTS: 'clinical-one.test',
      CLINICAL_ONE_ALLOWED_TOKEN_HOSTS: 'identity.test',
      CLINICAL_ONE_REQUEST_TIMEOUT_MS: '30000',
      MAX_C1_RETRIES: '1',
      C1_RETRY_DELAY_MS: '0',
      C1_TOKEN_REFRESH_SKEW_SECONDS: '60',
      C1_ITEM_IDS_PER_REQUEST: '50',
      C1_NEW_SUBJECT_EVENT: 'Enrolled',
    });
    try {
      const { service, prisma, jobs, mappingProvider, uatAcceptanceProvider } =
        serviceWith();
      prisma.clinicalOneSyncConfiguration.upsert.mockResolvedValue(
        publishedApiConfiguration,
      );
      prisma.backgroundJob.findFirst.mockResolvedValue(null);
      prisma.clinicalOneSyncCursor.findUnique.mockResolvedValue(null);
      prisma.clinicalOneSyncRun.findUnique.mockResolvedValue({ id: 'run-accepted' });
      jobs.enqueueClinicalOneSync.mockResolvedValue({ id: 'job-accepted' });
      mappingProvider.get.mockResolvedValue({
        mapping: {
          status: 'PUBLISHED',
          activationBlockers: [],
          studyId: publishedApiConfiguration.studyId,
          mode: publishedApiConfiguration.mode,
        },
        fingerprint:
          '4b4f015e1ca032fc14b5595877161e54416ec0eaae785556d378a60fc0b2817b',
      });
      uatAcceptanceProvider.state.mockResolvedValue(acceptedUatState);

      await expect(
        service.trigger(
          { id: 'user-1' } as any,
          { execution: ClinicalOneSyncExecution.INCREMENTAL },
        ),
      ).resolves.toMatchObject({ job: { id: 'job-accepted' } });
      await expect(
        service.trigger(
          { id: 'user-1' } as any,
          { execution: ClinicalOneSyncExecution.FULL },
        ),
      ).resolves.toMatchObject({ job: { id: 'job-accepted' } });
      prisma.clinicalOneSyncRun.findUnique.mockResolvedValueOnce({
        id: 'run-prior',
        jobId: 'job-prior',
        studyId: publishedApiConfiguration.studyId,
        mode: publishedApiConfiguration.mode,
        execution: ClinicalOneSyncExecution.INCREMENTAL,
        windowStart: new Date('2026-08-08T10:00:00.000Z'),
        windowEnd: new Date('2026-08-08T10:10:00.000Z'),
      });
      await expect(
        service.reprocess({ id: 'user-1' } as any, 'run-prior'),
      ).resolves.toMatchObject({ job: { id: 'job-accepted' } });
      prisma.clinicalOneSyncConfiguration.update.mockResolvedValue({
        ...publishedApiConfiguration,
        scheduleEnabled: true,
        intervalMinutes: 60,
        overlapSeconds: 60,
        initialLookbackMinutes: 60,
        nextRunAt: new Date('2026-08-08T11:00:00.000Z'),
      });
      await expect(
        service.updateSchedule(
          { id: 'user-1' } as any,
          {
            enabled: true,
            intervalMinutes: 60,
            overlapSeconds: 60,
            initialLookbackMinutes: 60,
          },
        ),
      ).resolves.toMatchObject({
        configuration: { schedule: { enabled: true } },
      });
    } finally {
      for (const name of names) restoreEnvironment(name, prior[name]);
    }
  });
});
