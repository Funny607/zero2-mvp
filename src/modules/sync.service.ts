import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BackgroundJobType,
  ClinicalOneSyncConfiguration,
  ClinicalOneSyncExecution,
  ClinicalOneSyncSource,
  JobStatus,
  Prisma,
} from '@prisma/client';
import { isClinicalOneApiSyncEnabled } from '../common/config/clinical-one-api-source.config';
import { getClinicalOneControlPlaneDefaults } from '../common/config/clinical-one-sync.config';
import {
  getZero2DeploymentProfile,
  isCustomerDeploymentProfile,
} from '../common/config/deployment-profile.config';
import {
  ClinicalOneSyncRunQueryDto,
  TriggerClinicalOneSyncDto,
  UpdateClinicalOneMappingDto,
  UpdateClinicalOneScheduleDto,
} from '../common/dto/sync.dto';
import { RequestUser } from '../common/types/request-user.type';
import { parseTimestampValue } from '../common/utils/value.util';
import { ClinicalOneConfigError } from '../clinical-one/clinical-one.errors';
import { ClinicalOneMappingProvider } from '../clinical-one/clinical-one-mapping.provider';
import {
  ClinicalOneUatAcceptanceProvider,
  ClinicalOneUatAcceptanceState,
} from '../clinical-one/clinical-one-uat-acceptance.provider';
import { CLINICAL_ONE_STAGE1_UAT_MAPPING } from '../clinical-one/clinical-one-uat-report';
import { loadClinicalOneConfig } from '../clinical-one/clinical-one.config';
import { ClinicalOneMode } from '../clinical-one/clinical-one.types';
import { JobQueueService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma.service';

const ACTIVE_JOB_STATUSES: JobStatus[] = [
  JobStatus.PENDING,
  JobStatus.RUNNING,
  JobStatus.RETRY_WAIT,
];

export interface ClinicalOneSyncReadiness {
  runnable: boolean;
  apiGateEnabled: boolean;
  clientConfigurationReady: boolean;
  credentialsConfigured: boolean;
  mappingStatus: string | null;
  activationBlockers: string[];
  uatAcceptance: ClinicalOneUatAcceptanceState;
  reasons: string[];
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobQueueService,
    private readonly mappingProvider: ClinicalOneMappingProvider,
    private readonly uatAcceptanceProvider: ClinicalOneUatAcceptanceProvider,
  ) {}

  async status(now = new Date()) {
    const configuration = await this.ensureConfiguration(now);
    const [readiness, cursor, activeRun, latestRun, latestSuccessfulRun] =
      await Promise.all([
        this.readiness(configuration),
        this.prisma.clinicalOneSyncCursor.findUnique({
          where: {
            studyId_mode: {
              studyId: configuration.studyId,
              mode: configuration.mode,
            },
          },
        }),
        this.prisma.clinicalOneSyncRun.findFirst({
          where: {
            studyId: configuration.studyId,
            mode: configuration.mode,
            job: { status: { in: ACTIVE_JOB_STATUSES } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: { job: { select: this.jobSummarySelect() } },
        }),
        this.prisma.clinicalOneSyncRun.findFirst({
          where: {
            studyId: configuration.studyId,
            mode: configuration.mode,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: { job: { select: this.jobSummarySelect() } },
        }),
        this.prisma.clinicalOneSyncRun.findFirst({
          where: {
            studyId: configuration.studyId,
            mode: configuration.mode,
            status: JobStatus.SUCCESS,
          },
          orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
          include: { job: { select: this.jobSummarySelect() } },
        }),
      ]);

    return {
      configuration: this.configurationResponse(configuration),
      readiness,
      cursor: cursor
        ? {
            lastSuccessfulWindowEnd: cursor.lastSuccessfulWindowEnd,
            lastSuccessfulRunId: cursor.lastSuccessfulRunId,
            leaseActive:
              cursor.leaseExpiresAt !== null && cursor.leaseExpiresAt > now,
            leaseExpiresAt: cursor.leaseExpiresAt,
          }
        : null,
      activeRun,
      latestRun,
      latestSuccessfulRun,
    };
  }

  async runs(query: ClinicalOneSyncRunQueryDto) {
    const configuration = await this.ensureConfiguration();
    const where: Prisma.ClinicalOneSyncRunWhereInput = {
      studyId: configuration.studyId,
      mode: configuration.mode,
      ...(query.status ? { job: { status: query.status } } : {}),
      ...(query.execution ? { execution: query.execution } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.trigger ? { trigger: query.trigger } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.clinicalOneSyncRun.count({ where }),
      this.prisma.clinicalOneSyncRun.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { job: { select: this.jobSummarySelect() } },
      }),
    ]);
    return {
      data,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async run(id: string) {
    const configuration = await this.ensureConfiguration();
    const run = await this.prisma.clinicalOneSyncRun.findUnique({
      where: { id },
      include: {
        job: {
          include: {
            attempts: {
              orderBy: { attemptNumber: 'asc' },
              select: {
                id: true,
                attemptNumber: true,
                status: true,
                workerId: true,
                heartbeatAt: true,
                startedAt: true,
                finishedAt: true,
                errorMessage: true,
              },
            },
          },
        },
        errors: {
          orderBy: [{ attemptNumber: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (
      !run ||
      run.studyId !== configuration.studyId ||
      run.mode !== configuration.mode
    ) {
      throw new NotFoundException('Clinical One sync run not found');
    }
    return run;
  }

  async mappings() {
    const configuration = await this.ensureConfiguration();
    const mappings = await this.mappingProvider.list();
    const visibleMappings = isCustomerDeploymentProfile()
      ? mappings.filter(
          (mapping) => mapping.mappingVersion === configuration.mappingVersion,
        )
      : mappings;
    return {
      activeMappingVersion: configuration.mappingVersion,
      data: visibleMappings.map((mapping) => ({
        ...mapping,
        selected: mapping.mappingVersion === configuration.mappingVersion,
      })),
    };
  }

  async mapping(mappingVersion: string) {
    const configuration = await this.ensureConfiguration();
    if (
      isCustomerDeploymentProfile() &&
      mappingVersion !== configuration.mappingVersion
    ) {
      throw new NotFoundException('Clinical One mapping version not found');
    }
    let mapping;
    try {
      mapping = await this.mappingProvider.describe(mappingVersion);
    } catch (error) {
      if (error instanceof ClinicalOneConfigError) {
        throw new NotFoundException('Clinical One mapping version not found');
      }
      throw error;
    }
    if (
      mapping.studyId !== configuration.studyId ||
      mapping.mode !== configuration.mode
    ) {
      throw new NotFoundException('Clinical One mapping version not found');
    }
    return {
      ...mapping,
      selected: mapping.mappingVersion === configuration.mappingVersion,
    };
  }

  async updateMapping(
    user: RequestUser,
    body: UpdateClinicalOneMappingDto,
  ) {
    if (isCustomerDeploymentProfile()) {
      throw new BadRequestException(
        'Clinical One mapping selection is fixed by the customer deployment profile',
      );
    }
    const configuration = await this.ensureConfiguration();
    let mapping;
    try {
      mapping = await this.mappingProvider.describe(body.mappingVersion);
    } catch (error) {
      if (error instanceof ClinicalOneConfigError) {
        throw new BadRequestException(
          'Clinical One mapping version is not registered',
        );
      }
      throw error;
    }
    if (
      mapping.studyId !== configuration.studyId ||
      mapping.mode !== configuration.mode
    ) {
      throw new BadRequestException(
        'Mapping study and mode must match the Clinical One sync profile',
      );
    }
    const activeJob = await this.activeJob(configuration);
    if (activeJob) {
      throw new ConflictException(
        'A Clinical One sync is already queued or running',
      );
    }
    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.clinicalOneSyncConfiguration.update({
        where: { id: configuration.id },
        data: {
          mappingVersion: mapping.mappingVersion,
          updatedById: user.id,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'C1_SYNC_MAPPING_UPDATED',
          entityType: 'ClinicalOneSyncConfiguration',
          entityId: configuration.id,
          beforeJson: { mappingVersion: configuration.mappingVersion },
          afterJson: {
            mappingVersion: mapping.mappingVersion,
            fingerprint: mapping.fingerprint,
            status: mapping.status,
          },
        },
      });
      return result;
    });
    return {
      configuration: this.configurationResponse(updated),
      mapping: { ...mapping, selected: true },
      readiness: await this.readiness(updated),
    };
  }

  async trigger(
    user: RequestUser,
    body: TriggerClinicalOneSyncDto,
    now = new Date(),
  ) {
    const configuration = await this.ensureConfiguration(now);
    const readiness = await this.readiness(configuration);
    this.assertRunnable(readiness);
    this.assertExecutionAccepted(
      configuration,
      body.execution ?? ClinicalOneSyncExecution.INCREMENTAL,
      'MANUAL',
      readiness,
    );
    const job = await this.enqueue(
      configuration,
      body,
      'MANUAL',
      user,
      now,
      true,
    );
    return {
      job,
      run: await this.prisma.clinicalOneSyncRun.findUnique({
        where: { jobId: job.id },
      }),
    };
  }

  async retry(user: RequestUser, id: string) {
    const run = await this.findRun(id);
    const configuration = await this.ensureConfiguration();
    const readiness = await this.readiness(configuration);
    this.assertRunnable(readiness);
    this.assertExecutionAccepted(
      configuration,
      run.execution,
      run.trigger,
      readiness,
    );
    const job = await this.jobs.retry(run.jobId, user);
    return {
      job,
      run: await this.prisma.clinicalOneSyncRun.findUnique({
        where: { id: run.id },
      }),
    };
  }

  async reprocess(user: RequestUser, id: string, now = new Date()) {
    const run = await this.findRun(id);
    if (run.execution === ClinicalOneSyncExecution.FULL) {
      throw new BadRequestException(
        'A FULL run must be repeated by starting a new FULL execution',
      );
    }
    const configuration = await this.ensureConfiguration(now);
    const readiness = await this.readiness(configuration);
    this.assertRunnable(readiness);
    this.assertExecutionAccepted(
      configuration,
      ClinicalOneSyncExecution.REPROCESS,
      'MANUAL',
      readiness,
    );
    const job = await this.enqueue(
      configuration,
      {
        execution: ClinicalOneSyncExecution.REPROCESS,
        windowStart: run.windowStart.toISOString(),
        windowEnd: run.windowEnd.toISOString(),
      },
      'MANUAL',
      user,
      now,
      true,
    );
    return {
      sourceRunId: run.id,
      job,
      run: await this.prisma.clinicalOneSyncRun.findUnique({
        where: { jobId: job.id },
      }),
    };
  }

  async updateSchedule(
    user: RequestUser,
    body: UpdateClinicalOneScheduleDto,
    now = new Date(),
  ) {
    const configuration = await this.ensureConfiguration(now);
    if (body.enabled) {
      const readiness = await this.readiness(configuration);
      this.assertRunnable(readiness);
      this.assertExecutionAccepted(
        configuration,
        ClinicalOneSyncExecution.INCREMENTAL,
        'SCHEDULED',
        readiness,
      );
    }
    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.clinicalOneSyncConfiguration.update({
        where: { id: configuration.id },
        data: {
          scheduleEnabled: body.enabled,
          intervalMinutes: body.intervalMinutes,
          overlapSeconds: body.overlapSeconds,
          initialLookbackMinutes: body.initialLookbackMinutes,
          nextRunAt: body.enabled ? now : null,
          lastScheduleErrorCode: null,
          updatedById: user.id,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId: user.id,
          action: 'C1_SYNC_SCHEDULE_UPDATED',
          entityType: 'ClinicalOneSyncConfiguration',
          entityId: configuration.id,
          beforeJson: this.scheduleAuditJson(configuration),
          afterJson: this.scheduleAuditJson(result),
        },
      });
      return result;
    });
    return {
      configuration: this.configurationResponse(updated),
      readiness: await this.readiness(updated),
    };
  }

  async enqueueDueScheduledSync(now = new Date()) {
    const configuration = await this.ensureConfiguration(now);
    if (
      !configuration.scheduleEnabled ||
      !configuration.nextRunAt ||
      configuration.nextRunAt > now
    ) {
      return null;
    }

    const nextRunAt = new Date(
      now.getTime() + configuration.intervalMinutes * 60_000,
    );
    const claimed = await this.prisma.clinicalOneSyncConfiguration.updateMany({
      where: {
        id: configuration.id,
        scheduleEnabled: true,
        nextRunAt: { lte: now },
      },
      data: {
        lastScheduledAt: now,
        nextRunAt,
        lastScheduleErrorCode: null,
      },
    });
    if (claimed.count !== 1) return null;

    try {
      const readiness = await this.readiness(configuration);
      if (!readiness.runnable) {
        await this.recordScheduleResult(
          configuration.id,
          null,
          readiness.reasons[0] ?? 'SYNC_NOT_READY',
        );
        return null;
      }
      if (
        configuration.source === ClinicalOneSyncSource.API &&
        !readiness.uatAcceptance.authorizations.automaticTestSync
      ) {
        await this.recordScheduleResult(
          configuration.id,
          null,
          'AUTOMATIC_SCHEDULE_NOT_APPROVED',
        );
        return null;
      }
      const job = await this.enqueue(
        configuration,
        { execution: ClinicalOneSyncExecution.INCREMENTAL },
        'SCHEDULED',
        null,
        now,
        false,
      );
      await this.recordScheduleResult(configuration.id, job.id, null);
      return job;
    } catch {
      await this.recordScheduleResult(
        configuration.id,
        null,
        'SCHEDULE_ENQUEUE_FAILED',
      );
      return null;
    }
  }

  private async enqueue(
    configuration: ClinicalOneSyncConfiguration,
    body: Pick<TriggerClinicalOneSyncDto, 'execution' | 'windowStart' | 'windowEnd'>,
    trigger: 'MANUAL' | 'SCHEDULED',
    requestedBy: RequestUser | null,
    now: Date,
    rejectWhenActive: boolean,
  ) {
    const activeJob = await this.activeJob(configuration);
    if (activeJob) {
      if (rejectWhenActive) {
        throw new ConflictException(
          'A Clinical One sync is already queued or running',
        );
      }
      return activeJob;
    }

    const execution =
      body.execution ?? ClinicalOneSyncExecution.INCREMENTAL;
    let windowStart: Date;
    let windowEnd: Date;
    if (execution === ClinicalOneSyncExecution.FULL) {
      if (body.windowStart || body.windowEnd) {
        throw new BadRequestException(
          'Full execution uses the server-owned study window and does not accept a window',
        );
      }
      windowStart = getClinicalOneControlPlaneDefaults().fullSyncStartUtc;
      windowEnd = new Date(Math.floor(now.getTime() / 1_000) * 1_000);
      this.assertWindow(windowStart, windowEnd);
    } else if (execution === ClinicalOneSyncExecution.REPROCESS) {
      if (!body.windowStart || !body.windowEnd) {
        throw new BadRequestException(
          'Reprocess execution requires windowStart and windowEnd',
        );
      }
      windowStart = parseTimestampValue(body.windowStart);
      windowEnd = parseTimestampValue(body.windowEnd);
      this.assertWindow(windowStart, windowEnd);
    } else {
      if (body.windowStart || body.windowEnd) {
        throw new BadRequestException(
          'Incremental execution uses the server cursor and does not accept a window',
        );
      }
      windowEnd = new Date(Math.floor(now.getTime() / 1_000) * 1_000);
      const cursor = await this.prisma.clinicalOneSyncCursor.findUnique({
        where: {
          studyId_mode: {
            studyId: configuration.studyId,
            mode: configuration.mode,
          },
        },
        select: { lastSuccessfulWindowEnd: true },
      });
      const cursorStart = cursor?.lastSuccessfulWindowEnd;
      windowStart =
        cursorStart && cursorStart <= windowEnd
          ? new Date(
              cursorStart.getTime() - configuration.overlapSeconds * 1_000,
            )
          : new Date(
              windowEnd.getTime() -
                configuration.initialLookbackMinutes * 60_000,
            );
    }
    if (execution !== ClinicalOneSyncExecution.FULL) {
      this.assertMaximumWindow(windowStart, windowEnd);
    }

    return this.jobs.enqueueClinicalOneSync({
      requestedBy,
      studyId: configuration.studyId,
      mode: configuration.mode as ClinicalOneMode,
      source: configuration.source,
      mappingVersion: configuration.mappingVersion,
      execution,
      trigger,
      windowStart,
      windowEnd,
      rejectWhenActive,
    });
  }

  private async ensureConfiguration(
    now = new Date(),
  ): Promise<ClinicalOneSyncConfiguration> {
    const defaults = getClinicalOneControlPlaneDefaults();
    return this.prisma.clinicalOneSyncConfiguration.upsert({
      where: {
        studyId_mode: { studyId: defaults.studyId, mode: defaults.mode },
      },
      update: {
        source: defaults.source,
        ...(isCustomerDeploymentProfile()
          ? { mappingVersion: defaults.mappingVersion }
          : {}),
      },
      create: {
        studyId: defaults.studyId,
        mode: defaults.mode,
        source: defaults.source,
        mappingVersion: defaults.mappingVersion,
        scheduleEnabled: defaults.scheduleEnabled,
        intervalMinutes: defaults.intervalMinutes,
        overlapSeconds: defaults.overlapSeconds,
        initialLookbackMinutes: defaults.initialLookbackMinutes,
        nextRunAt: defaults.scheduleEnabled ? now : null,
      },
    });
  }

  private async readiness(
    configuration: ClinicalOneSyncConfiguration,
  ): Promise<ClinicalOneSyncReadiness> {
    const reasons: string[] = [];
    let apiGateEnabled = false;
    let clientConfigurationReady = false;
    let credentialsConfigured = false;
    let mappingStatus: string | null = null;
    let activationBlockers: string[] = [];
    let uatAcceptance: ClinicalOneUatAcceptanceState = {
      executionPolicy: getZero2DeploymentProfile(),
      accepted: false,
      controlledUat: false,
      acceptanceId: null,
      fingerprint: null,
      reason: null,
      authorizations: {
        manualIncrementalTestSync: false,
        manualFullTestSync: false,
        manualReprocessTestSync: false,
        automaticTestSync: false,
        productionSync: false,
      },
    };

    if (configuration.source === ClinicalOneSyncSource.FIXTURE) {
      if (process.env.NODE_ENV === 'production') {
        reasons.push('FIXTURE_SOURCE_DISABLED');
      } else {
        clientConfigurationReady = true;
        mappingStatus = 'FIXTURE';
      }
    } else {
      try {
        apiGateEnabled = isClinicalOneApiSyncEnabled();
      } catch {
        reasons.push('API_GATE_CONFIGURATION_INVALID');
      }
      if (!apiGateEnabled) reasons.push('API_SOURCE_NOT_ENABLED');
      let mappingFingerprint: string | null = null;
      try {
        const { mapping, fingerprint } = await this.mappingProvider.get(
          configuration.mappingVersion,
        );
        mappingFingerprint = fingerprint;
        mappingStatus = mapping.status;
        activationBlockers = [...mapping.activationBlockers];
        if (mapping.status !== 'PUBLISHED') {
          reasons.push('MAPPING_NOT_PUBLISHED');
        }
        if (mapping.activationBlockers.length > 0) {
          reasons.push('MAPPING_ACTIVATION_BLOCKED');
        }
        if (mapping.studyId !== configuration.studyId) {
          reasons.push('MAPPING_STUDY_MISMATCH');
        }
        if (mapping.mode !== configuration.mode) {
          reasons.push('MAPPING_MODE_MISMATCH');
        }
      } catch {
        reasons.push('MAPPING_NOT_REGISTERED');
      }

      uatAcceptance = await this.uatAcceptanceProvider.state();
      if (!uatAcceptance.accepted) {
        reasons.push(
          uatAcceptance.reason ?? 'UAT_ACCEPTANCE_NOT_CONFIGURED',
        );
      } else if (
        uatAcceptance.executionPolicy !== 'CUSTOMER' &&
        (configuration.studyId !== '6CB2D67E502542918EEE047B62361193' ||
          configuration.mode !== 'test' ||
          configuration.mappingVersion !==
            CLINICAL_ONE_STAGE1_UAT_MAPPING.mappingVersion ||
          mappingFingerprint !== CLINICAL_ONE_STAGE1_UAT_MAPPING.fingerprint)
      ) {
        reasons.push('UAT_ACCEPTANCE_INVALID');
      }

      if (apiGateEnabled && reasons.length === 0) {
        try {
          const client = loadClinicalOneConfig();
          credentialsConfigured = true;
          if (
            client.studyId !== configuration.studyId ||
            client.mode !== configuration.mode
          ) {
            reasons.push('CLIENT_CONTEXT_MISMATCH');
          } else {
            clientConfigurationReady = true;
          }
        } catch (error) {
          if (
            error instanceof ClinicalOneConfigError &&
            /credential/i.test(error.message)
          ) {
            reasons.push('CREDENTIALS_NOT_CONFIGURED');
          } else {
            reasons.push('CLIENT_CONFIGURATION_INVALID');
          }
        }
      }
    }

    return {
      runnable: reasons.length === 0,
      apiGateEnabled,
      clientConfigurationReady,
      credentialsConfigured,
      mappingStatus,
      activationBlockers,
      uatAcceptance,
      reasons: [...new Set(reasons)],
    };
  }

  private activeJob(configuration: ClinicalOneSyncConfiguration) {
    return this.prisma.backgroundJob.findFirst({
      where: {
        type: BackgroundJobType.C1_INCREMENTAL_SYNC,
        status: { in: ACTIVE_JOB_STATUSES },
        c1SyncRun: {
          is: {
            studyId: configuration.studyId,
            mode: configuration.mode,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  private async findRun(id: string) {
    const configuration = await this.ensureConfiguration();
    const run = await this.prisma.clinicalOneSyncRun.findUnique({
      where: { id },
    });
    if (
      !run ||
      run.studyId !== configuration.studyId ||
      run.mode !== configuration.mode
    ) {
      throw new NotFoundException('Clinical One sync run not found');
    }
    return run;
  }

  private assertRunnable(readiness: ClinicalOneSyncReadiness) {
    if (!readiness.runnable) {
      throw new ServiceUnavailableException(
        `Clinical One sync is not ready (${readiness.reasons.join(', ')})`,
      );
    }
  }

  private assertExecutionAccepted(
    configuration: ClinicalOneSyncConfiguration,
    execution: ClinicalOneSyncExecution,
    trigger: string,
    readiness: ClinicalOneSyncReadiness,
  ) {
    if (configuration.source !== ClinicalOneSyncSource.API) return;
    if (trigger === 'SCHEDULED') {
      if (!readiness.uatAcceptance.authorizations.automaticTestSync) {
        throw new ServiceUnavailableException(
          'Clinical One automatic schedule is not approved (AUTOMATIC_SCHEDULE_NOT_APPROVED)',
        );
      }
      return;
    }
    const authorizations = readiness.uatAcceptance.authorizations;
    const accepted =
      (execution === ClinicalOneSyncExecution.INCREMENTAL &&
        authorizations.manualIncrementalTestSync) ||
      (execution === ClinicalOneSyncExecution.FULL &&
        authorizations.manualFullTestSync) ||
      (execution === ClinicalOneSyncExecution.REPROCESS &&
        authorizations.manualReprocessTestSync);
    if (!accepted) {
      throw new ServiceUnavailableException(
        'Clinical One execution is not accepted (SYNC_EXECUTION_NOT_ACCEPTED)',
      );
    }
  }

  private assertWindow(windowStart: Date, windowEnd: Date) {
    if (
      Number.isNaN(windowStart.getTime()) ||
      Number.isNaN(windowEnd.getTime()) ||
      windowStart >= windowEnd
    ) {
      throw new BadRequestException(
        'windowStart must be earlier than windowEnd',
      );
    }
  }

  private assertMaximumWindow(windowStart: Date, windowEnd: Date) {
    this.assertWindow(windowStart, windowEnd);
    const maximumMinutes =
      getClinicalOneControlPlaneDefaults().maximumWindowMinutes;
    if (windowEnd.getTime() - windowStart.getTime() > maximumMinutes * 60_000) {
      throw new BadRequestException(
        `Clinical One sync window cannot exceed ${maximumMinutes} minutes`,
      );
    }
  }

  private recordScheduleResult(
    configurationId: string,
    jobId: string | null,
    errorCode: string | null,
  ) {
    return this.prisma.clinicalOneSyncConfiguration.update({
      where: { id: configurationId },
      data: {
        lastEnqueuedJobId: jobId,
        lastScheduleErrorCode: errorCode,
      },
    });
  }

  private configurationResponse(configuration: ClinicalOneSyncConfiguration) {
    return {
      deploymentProfile: getZero2DeploymentProfile(),
      studyId: configuration.studyId,
      mode: configuration.mode,
      source: configuration.source,
      mappingVersion: configuration.mappingVersion,
      demonstrationScope: {
        active: false,
        type: 'STANDARD_DISCOVERY',
        subjectLimit: null,
      },
      schedule: {
        enabled: configuration.scheduleEnabled,
        intervalMinutes: configuration.intervalMinutes,
        overlapSeconds: configuration.overlapSeconds,
        initialLookbackMinutes: configuration.initialLookbackMinutes,
        nextRunAt: configuration.nextRunAt,
        lastScheduledAt: configuration.lastScheduledAt,
        lastEnqueuedJobId: configuration.lastEnqueuedJobId,
        lastErrorCode: configuration.lastScheduleErrorCode,
      },
      updatedAt: configuration.updatedAt,
    };
  }

  private scheduleAuditJson(
    configuration: ClinicalOneSyncConfiguration,
  ): Prisma.InputJsonObject {
    return {
      enabled: configuration.scheduleEnabled,
      intervalMinutes: configuration.intervalMinutes,
      overlapSeconds: configuration.overlapSeconds,
      initialLookbackMinutes: configuration.initialLookbackMinutes,
      nextRunAt: configuration.nextRunAt?.toISOString() ?? null,
    };
  }

  private jobSummarySelect() {
    return {
      id: true,
      status: true,
      progressTotal: true,
      progressProcessed: true,
      progressFailed: true,
      attemptCount: true,
      maxAttempts: true,
      createdAt: true,
      startedAt: true,
      finishedAt: true,
      heartbeatAt: true,
      lastError: true,
    } satisfies Prisma.BackgroundJobSelect;
  }
}
