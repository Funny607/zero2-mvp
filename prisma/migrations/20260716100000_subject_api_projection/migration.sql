-- Track the most recent successful source ingestion for each subject.
ALTER TABLE "Subject" ADD COLUMN "lastSyncedAt" TIMESTAMP(3);

CREATE INDEX "Subject_lastSyncedAt_idx" ON "Subject"("lastSyncedAt");
