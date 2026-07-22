import { PrismaClient } from '@prisma/client';
import { hostname } from 'os';
import {
  getWorkerInstanceId,
  validateWorkerHealthTiming,
} from './common/config/job.config';
import { workerHeartbeatIsFresh } from './runtime/worker-runtime';

async function verifyWorkerHealth() {
  const instanceId = getWorkerInstanceId(process.env, hostname());
  const { staleAfterSeconds } = validateWorkerHealthTiming();
  const prisma = new PrismaClient();
  try {
    const heartbeat = await prisma.workerHeartbeat.findUnique({
      where: { instanceId },
      select: {
        status: true,
        heartbeatAt: true,
        stoppedAt: true,
      },
    });
    if (!workerHeartbeatIsFresh(heartbeat, new Date(), staleAfterSeconds)) {
      throw new Error('worker heartbeat is missing, stale, or stopped');
    }
    console.log('Worker heartbeat is healthy');
  } finally {
    await prisma.$disconnect();
  }
}

void verifyWorkerHealth().catch((error) => {
  const message = error instanceof Error ? error.message : 'unknown health error';
  console.error(`Worker health check failed: ${message}`);
  process.exitCode = 1;
});
