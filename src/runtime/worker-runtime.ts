import { WorkerHeartbeat, WorkerRuntimeStatus } from '@prisma/client';

export const ACTIVE_WORKER_STATUSES: WorkerRuntimeStatus[] = [
  WorkerRuntimeStatus.STARTING,
  WorkerRuntimeStatus.IDLE,
  WorkerRuntimeStatus.PROCESSING,
];

export function workerHeartbeatIsFresh(
  heartbeat: Pick<WorkerHeartbeat, 'heartbeatAt' | 'status' | 'stoppedAt'> | null,
  now: Date,
  staleAfterSeconds: number,
): boolean {
  if (!heartbeat || heartbeat.stoppedAt) return false;
  if (!ACTIVE_WORKER_STATUSES.includes(heartbeat.status)) return false;
  return (
    heartbeat.heartbeatAt.getTime() >=
    now.getTime() - staleAfterSeconds * 1000
  );
}
