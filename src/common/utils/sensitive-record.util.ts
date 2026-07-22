type AuditRecord = {
  id: string;
  actorUserId?: string | null;
  subjectId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  reason?: string | null;
  createdAt: Date | string;
};

type ImportErrorRecord = {
  id: string;
  importBatchId: string;
  rowNumber: number;
  errorMessage: string;
  rawRow?: unknown;
  createdAt: Date | string;
};

/**
 * API list responses deliberately omit sensitive payloads. A caller must use
 * the separately authorised sensitive-details endpoint to retrieve them.
 */
export function auditSummary(record: AuditRecord) {
  return {
    id: record.id,
    actorUserId: record.actorUserId ?? null,
    subjectId: record.subjectId ?? null,
    action: record.action,
    entityType: record.entityType,
    entityId: record.entityId ?? null,
    reason: record.reason ?? null,
    createdAt: record.createdAt,
    sensitiveDetails: {
      available: record.beforeJson != null || record.afterJson != null,
      redacted: true,
    },
  };
}

export function importErrorSummary(record: ImportErrorRecord) {
  return {
    id: record.id,
    importBatchId: record.importBatchId,
    rowNumber: record.rowNumber,
    errorMessage: record.errorMessage,
    createdAt: record.createdAt,
    sensitiveDetails: {
      available: record.rawRow != null,
      redacted: true,
    },
  };
}
