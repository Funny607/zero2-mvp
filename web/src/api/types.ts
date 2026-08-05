export type Permission =
  | 'subject:read'
  | 'subject:write'
  | 'import:manage'
  | 'export:read'
  | 'audit:read'
  | 'sync:manage'
  | 'status:manage'
  | 'config:read'
  | 'config:manage'
  | 'report:read'
  | 'report:manage';

export type UserRole =
  | 'ADMIN'
  | 'DATA_MANAGER'
  | 'NCC_MONITOR'
  | 'AUDITOR'
  | 'READ_ONLY';

export type User = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: Permission[];
};

export type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type OverallStatus =
  | 'COMPLETE'
  | 'PENDING'
  | 'MISSING'
  | 'OVERDUE'
  | 'NOT_APPLICABLE';

export type TrafficLight = 'GREEN' | 'AMBER' | 'RED' | 'GREY';

export type JobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'RETRY_WAIT'
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILED'
  | 'CANCELLED';

export type DashboardSummary = {
  totalSubjects: number;
  complete: number;
  pending: number;
  missing: number;
  overdue: number;
  notApplicable: number;
  lastSyncAt: string | null;
};

export type AnalyticsSummary = {
  total: number;
  statuses: Array<{
    overallStatus: OverallStatus;
    _count: { overallStatus: number };
  }>;
  trafficLights: Array<{
    trafficLight: TrafficLight;
    _count: { trafficLight: number };
  }>;
};

export type Subject = {
  id: string;
  subjectNumber: string;
  zeroId?: string | null;
  c1SubjectId?: string | null;
  screeningNumber?: string | null;
  site?: string | null;
  siteCode?: string | null;
  siteName?: string | null;
  registrationDate?: string | null;
  nsc?: string | null;
  nscAssignment?: string | null;
  centralReviewDueDate?: string | null;
  overallStatus: OverallStatus;
  trafficLight: TrafficLight;
  missingCount: number;
  pendingCount: number;
  completeCount: number;
  overdueCount: number;
  notApplicableCount?: number;
  isHidden: boolean;
  statusCalculatedAt?: string | null;
  lastSyncedAt?: string | null;
  updatedAt?: string | null;
  [key: string]: unknown;
};

export type SubjectField = {
  key?: string;
  fieldKey?: string;
  label?: string;
  origin: string;
  valueType: string;
  value: unknown;
  status?: OverallStatus | null;
  fieldStatus?: OverallStatus | null;
  required?: boolean;
  isRequired?: boolean;
  isApplicable?: boolean;
  ruleVersion?: string;
  updatedAt?: string | null;
  sourceUpdatedAt?: string | null;
};

export type SubjectDetail = {
  subject: Subject;
  statusSummary: {
    overallStatus: OverallStatus;
    trafficLight: TrafficLight;
    missingCount: number;
    pendingCount: number;
    completeCount: number;
    overdueCount: number;
    notApplicableCount: number;
    requiredCount: number;
    dueDate: string | null;
    fieldStatuses: Record<string, OverallStatus>;
  };
  fields: SubjectField[];
  fieldValues: Record<string, unknown>;
  monitoringValues: SubjectField[];
  manualFields: unknown[];
  overrides: unknown[];
};

export type SensitiveAvailability = {
  available: boolean;
  redacted: true;
};

export type AuditSummary = {
  id: string;
  actorUserId: string | null;
  subjectId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  createdAt: string;
  sensitiveDetails: SensitiveAvailability;
};

export type AuditSensitiveDetails = {
  id: string;
  beforeJson: unknown;
  afterJson: unknown;
};

export type ImportErrorSummary = {
  id: string;
  importBatchId: string;
  rowNumber: number;
  errorMessage: string;
  createdAt: string;
  sensitiveDetails: SensitiveAvailability;
};

export type ImportErrorSensitiveDetails = {
  id: string;
  importBatchId: string;
  rowNumber: number;
  rawRow: unknown;
};

export type ImportBatch = {
  id: string;
  fileName: string;
  fileType: string;
  status: JobStatus;
  totalRows: number;
  insertedRows: number;
  updatedRows: number;
  failedRows: number;
  startedAt: string;
  finishedAt: string | null;
  jobId?: string | null;
  job?: BackgroundJob | null;
  storedFile?: StoredFile | null;
};

export type StoredFile = {
  id: string;
  originalName: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
};

export type JobAttempt = {
  id: string;
  attemptNumber: number;
  workerId: string;
  status: JobStatus;
  startedAt: string;
  heartbeatAt: string;
  finishedAt: string | null;
  errorMessage: string | null;
};

export type BackgroundJob = {
  id: string;
  type: 'IMPORT_CSV' | 'RECALCULATE_STATUS' | 'C1_INCREMENTAL_SYNC';
  status: JobStatus;
  progressTotal: number;
  progressProcessed: number;
  progressFailed: number;
  attemptCount: number;
  maxAttempts: number;
  heartbeatAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
  importBatch?: ImportBatch | null;
  attempts?: JobAttempt[];
  c1SyncRun?: Omit<ClinicalOneSyncRun, 'job'> | null;
};

export type ClinicalOneSyncExecution = 'INCREMENTAL' | 'REPROCESS';
export type ClinicalOneSyncSource = 'FIXTURE' | 'API';

export type ClinicalOneSyncRun = {
  id: string;
  jobId: string;
  studyId: string;
  mode: string;
  source: ClinicalOneSyncSource;
  execution: ClinicalOneSyncExecution;
  trigger: 'MANUAL' | 'SCHEDULED';
  mappingVersion: string;
  status: JobStatus;
  windowStart: string;
  windowEnd: string;
  cursorBefore: string | null;
  cursorAfter: string | null;
  discoveredSubjects: number;
  processedSubjects: number;
  failedSubjects: number;
  changedSnapshots: number;
  unchangedSnapshots: number;
  lastErrorCode: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  job: Pick<
    BackgroundJob,
    | 'id'
    | 'status'
    | 'progressTotal'
    | 'progressProcessed'
    | 'progressFailed'
    | 'attemptCount'
    | 'maxAttempts'
    | 'createdAt'
    | 'startedAt'
    | 'finishedAt'
    | 'heartbeatAt'
    | 'lastError'
  >;
};

export type ClinicalOneSyncConfiguration = {
  studyId: string;
  mode: string;
  source: ClinicalOneSyncSource;
  mappingVersion: string;
  schedule: {
    enabled: boolean;
    intervalMinutes: number;
    overlapSeconds: number;
    initialLookbackMinutes: number;
    nextRunAt: string | null;
    lastScheduledAt: string | null;
    lastEnqueuedJobId: string | null;
    lastErrorCode: string | null;
  };
  updatedAt: string;
};

export type ClinicalOneSyncReadiness = {
  runnable: boolean;
  apiGateEnabled: boolean;
  clientConfigurationReady: boolean;
  mappingStatus: string | null;
  activationBlockers: string[];
  reasons: string[];
};

export type ClinicalOneSyncStatus = {
  configuration: ClinicalOneSyncConfiguration;
  readiness: ClinicalOneSyncReadiness;
  cursor: {
    lastSuccessfulWindowEnd: string | null;
    lastSuccessfulRunId: string | null;
    leaseActive: boolean;
    leaseExpiresAt: string | null;
  } | null;
  activeRun: ClinicalOneSyncRun | null;
  latestRun: ClinicalOneSyncRun | null;
  latestSuccessfulRun: ClinicalOneSyncRun | null;
};

export type ReportField = {
  key: string;
  label: string;
  sourceType: string;
  valueType: string;
  value: unknown;
  status: OverallStatus | null;
  required: boolean;
  editable: false;
  displayOrder: number;
};

export type Report = {
  id: string;
  reportType: string;
  repeatInstance: string;
  issueDate: string | null;
  sentToSiteDate: string | null;
  pendingFollowUp: boolean;
  overallStatus: OverallStatus;
  trafficLight: TrafficLight;
  ruleVersion: string;
  revision: number;
  fields: ReportField[];
};

export type ReportListResponse = {
  subject: { id: string; subjectNumber: string };
  stage: {
    overallStatus: OverallStatus;
    trafficLight: TrafficLight;
    ruleVersion: string;
  };
  emptyState: OverallStatus | null;
  subjectReportCount: number;
  clinicalFieldsReadOnly: true;
  data: Report[];
  pagination: Pagination;
};

export type ConfigurationFilter = {
  id?: string;
  key: string;
  label: string;
  description: string | null;
  sourceKind: 'BUILTIN' | 'PROJECTION';
  fieldKey: string;
  stageKey: string | null;
  operator: 'EQUALS' | 'CONTAINS' | 'IN' | 'GTE' | 'LTE' | 'BETWEEN';
  valueType: 'TEXT' | 'DATE' | 'NUMBER' | 'BOOLEAN' | 'STATUS';
  allowedValues?: unknown[] | null;
  allowedValuesJson?: unknown[] | null;
  isEnabled: boolean;
  displayOrder: number;
};

export type ConfigurationVersion = {
  id: string;
  versionNumber: number;
  status: 'DRAFT' | 'VALIDATED' | 'ACTIVE' | 'RETIRED';
  schemaVersion: string;
  checksum: string;
  validationJson?: unknown;
  validatedAt?: string | null;
  activatedAt?: string | null;
  retiredAt?: string | null;
  createdAt: string;
  updatedAt: string;
  filters?: ConfigurationFilter[];
};

export type ConfigurationProfile = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  activeVersionId?: string | null;
  activeVersion?: ConfigurationVersion | null;
  versions?: ConfigurationVersion[];
  _count?: { versions: number };
};

export type SystemHealth = {
  status: 'operational' | 'degraded';
  database: string;
  storage: string;
  worker: string;
  activeWorkers: number;
};
