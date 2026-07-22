CREATE TYPE "WorkerRuntimeStatus" AS ENUM (
    'STARTING',
    'IDLE',
    'PROCESSING',
    'STOPPED'
);

CREATE TABLE "WorkerHeartbeat" (
    "instanceId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "hostName" TEXT NOT NULL,
    "processId" INTEGER NOT NULL,
    "status" "WorkerRuntimeStatus" NOT NULL DEFAULT 'STARTING',
    "currentJobId" TEXT,
    "applicationVersion" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "heartbeatAt" TIMESTAMP(3) NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("instanceId"),
    CONSTRAINT "WorkerHeartbeat_instanceId_length" CHECK (octet_length("instanceId") BETWEEN 1 AND 200),
    CONSTRAINT "WorkerHeartbeat_workerId_length" CHECK (octet_length("workerId") BETWEEN 1 AND 300),
    CONSTRAINT "WorkerHeartbeat_hostName_length" CHECK (octet_length("hostName") BETWEEN 1 AND 255),
    CONSTRAINT "WorkerHeartbeat_processId_positive" CHECK ("processId" > 0),
    CONSTRAINT "WorkerHeartbeat_currentJobId_length" CHECK ("currentJobId" IS NULL OR octet_length("currentJobId") <= 200),
    CONSTRAINT "WorkerHeartbeat_applicationVersion_length" CHECK (octet_length("applicationVersion") BETWEEN 1 AND 100)
);

CREATE INDEX "WorkerHeartbeat_heartbeatAt_idx"
ON "WorkerHeartbeat"("heartbeatAt");

CREATE INDEX "WorkerHeartbeat_status_heartbeatAt_idx"
ON "WorkerHeartbeat"("status", "heartbeatAt");

CREATE INDEX "WorkerHeartbeat_workerId_idx"
ON "WorkerHeartbeat"("workerId");
