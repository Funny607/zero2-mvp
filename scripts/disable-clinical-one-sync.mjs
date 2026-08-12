#!/usr/bin/env node

import { PrismaClient } from '@prisma/client';

const ACKNOWLEDGEMENT = 'DISABLE_ZERO2_CLINICAL_ONE_SYNC';
const prisma = new PrismaClient();

async function main() {
  if (process.env.C1_SYNC_DISABLE_ACKNOWLEDGE !== ACKNOWLEDGEMENT) {
    throw new Error('SYNC_DISABLE_ACKNOWLEDGEMENT_REQUIRED');
  }

  const apiGateEnabled = process.env.C1_API_SYNC_ENABLED === 'true';
  if (apiGateEnabled !== false) {
    throw new Error('SYNC_API_GATE_NOT_FAIL_CLOSED');
  }

  const result = await prisma.$transaction(async (transaction) => {
    const before = await transaction.clinicalOneSyncConfiguration.findMany({
      select: {
        id: true,
        studyId: true,
        mode: true,
        scheduleEnabled: true,
        nextRunAt: true,
      },
    });
    await transaction.clinicalOneSyncConfiguration.updateMany({
      data: {
        scheduleEnabled: false,
        nextRunAt: null,
        lastScheduleErrorCode: null,
        updatedById: null,
      },
    });
    for (const configuration of before) {
      await transaction.auditLog.create({
        data: {
          actorUserId: null,
          action: 'C1_SYNC_SCHEDULE_DISABLED_BY_OPERATOR',
          entityType: 'ClinicalOneSyncConfiguration',
          entityId: configuration.id,
          beforeJson: {
            studyId: configuration.studyId,
            mode: configuration.mode,
            scheduleEnabled: configuration.scheduleEnabled,
            nextRunAt: configuration.nextRunAt?.toISOString() ?? null,
          },
          afterJson: {
            studyId: configuration.studyId,
            mode: configuration.mode,
            scheduleEnabled: false,
            nextRunAt: null,
          },
          reason: 'Controlled fail-closed operator procedure',
        },
      });
    }
    const remainingEnabled = await transaction.clinicalOneSyncConfiguration.count({
      where: {
        OR: [{ scheduleEnabled: true }, { nextRunAt: { not: null } }],
      },
    });
    if (remainingEnabled !== 0) {
      throw new Error('SYNC_SCHEDULE_DISABLE_NOT_VERIFIED');
    }
    return { configurationCount: before.length };
  });

  process.stdout.write(`${JSON.stringify({
    outcome: 'CLINICAL_ONE_SYNC_DISABLED',
    apiGateEnabled: false,
    enabled: false,
    automaticScheduleEnabled: false,
    verifiedConfigurationCount: result.configurationCount,
    credentialsRemoved: false,
    subjectDataDeleted: false,
  })}\n`);
}

void main()
  .catch((error) => {
    const code = error instanceof Error
      ? error.message.replace(/[^A-Za-z0-9_ (),.-]/g, '').slice(0, 200)
      : 'CLINICAL_ONE_SYNC_DISABLE_FAILED';
    process.stderr.write(`${JSON.stringify({ outcome: 'FAILED', code })}\n`);
    process.exitCode = 2;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
