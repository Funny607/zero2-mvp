import { Injectable } from '@nestjs/common';
import { WorkerRuntimeStatus } from '@prisma/client';
import { validateWorkerHealthTiming } from '../common/config/job.config';
import { PrismaService } from '../prisma.service';
import { ACTIVE_WORKER_STATUSES } from './worker-runtime';

export type WorkerRegistration = {
  instanceId: string;
  workerId: string;
  hostName: string;
  processId: number;
  applicationVersion: string;
  startedAt: Date;
};

@Injectable()
export class WorkerRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  register(registration: WorkerRegistration) {
    const now = new Date();
    return this.prisma.workerHeartbeat.upsert({
      where: { instanceId: registration.instanceId },
      create: {
        ...registration,
        status: WorkerRuntimeStatus.STARTING,
        heartbeatAt: now,
      },
      update: {
        workerId: registration.workerId,
        hostName: registration.hostName,
        processId: registration.processId,
        applicationVersion: registration.applicationVersion,
        status: WorkerRuntimeStatus.STARTING,
        currentJobId: null,
        startedAt: registration.startedAt,
        heartbeatAt: now,
        stoppedAt: null,
      },
    });
  }

  async heartbeat(
    registration: WorkerRegistration,
    status: WorkerRuntimeStatus,
    currentJobId: string | null,
  ): Promise<boolean> {
    const updated = await this.prisma.workerHeartbeat.updateMany({
      where: {
        instanceId: registration.instanceId,
        workerId: registration.workerId,
        stoppedAt: null,
      },
      data: {
        status,
        currentJobId,
        heartbeatAt: new Date(),
      },
    });
    return updated.count === 1;
  }

  async stop(registration: WorkerRegistration): Promise<boolean> {
    const now = new Date();
    const updated = await this.prisma.workerHeartbeat.updateMany({
      where: {
        instanceId: registration.instanceId,
        workerId: registration.workerId,
      },
      data: {
        status: WorkerRuntimeStatus.STOPPED,
        currentJobId: null,
        heartbeatAt: now,
        stoppedAt: now,
      },
    });
    return updated.count === 1;
  }

  async activeSummary(now = new Date()) {
    const { staleAfterSeconds } = validateWorkerHealthTiming();
    const cutoff = new Date(
      now.getTime() - staleAfterSeconds * 1000,
    );
    const [activeInstances, latest] = await Promise.all([
      this.prisma.workerHeartbeat.count({
        where: {
          status: { in: ACTIVE_WORKER_STATUSES },
          stoppedAt: null,
          heartbeatAt: { gte: cutoff },
        },
      }),
      this.prisma.workerHeartbeat.findFirst({
        where: {
          status: { in: ACTIVE_WORKER_STATUSES },
          stoppedAt: null,
          heartbeatAt: { gte: cutoff },
        },
        orderBy: { heartbeatAt: 'desc' },
        select: { heartbeatAt: true },
      }),
    ]);
    return {
      healthy: activeInstances > 0,
      activeInstances,
      lastHeartbeatAt: latest?.heartbeatAt ?? null,
    };
  }
}
