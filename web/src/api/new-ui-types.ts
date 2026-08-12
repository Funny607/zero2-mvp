export type Permission =
  | 'subject:read'
  | 'subject:sensitive:read'
  | 'subject:write'
  | 'subject:history:read'
  | 'import:manage'
  | 'export:read'
  | 'audit:read'
  | 'sync:read'
  | 'sync:trigger'
  | 'sync:manage'
  | 'status:manage'
  | 'config:read'
  | 'config:manage'
  | 'saved-filter:read'
  | 'saved-filter:manage'
  | 'report:read'
  | 'report:manage'
  | 'user:manage'
  | 'operations:read';

export type ApiUserRole =
  | 'ADMIN'
  | 'DATA_MANAGER'
  | 'NCC_MONITOR'
  | 'AUDITOR'
  | 'READ_ONLY';

export type ApiUser = {
  id: string;
  email: string;
  name?: string | null;
  role: ApiUserRole;
  permissions: Permission[];
  mustChangePassword: boolean;
};

export type ApiManagedUser = {
  id: string;
  email: string;
  name: string;
  role: ApiUserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ApiManagedUserList = {
  data: ApiManagedUser[];
  pagination: ApiPagination;
};

export type ApiPagination = { page: number; pageSize: number; total: number; totalPages: number };

export type ApiSubject = Record<string, unknown> & {
  id: string;
  subjectNumber?: string;
  zeroId?: string;
  c1SubjectId?: string | null;
  screeningNumber?: string | null;
  site?: string;
  siteCode?: string;
  siteName?: string | null;
  registrationDate?: string | null;
  nsc?: string | null;
  nscAssignment?: string | null;
  centralReviewDueDate?: string | null;
  centralReviewStatus?: string | null;
  centralReviewSent?: boolean;
  cohortAtRegistration?: string | null;
  confirmedCohort?: string | null;
  centralReviewCohort?: string | null;
  domainStatuses?: Record<string, string>;
  domainStatus?: Record<string, string>;
  overallStatus?: string;
  trafficLight?: string;
  missingCount?: number;
  pendingCount?: number;
  completeCount?: number;
  overdueCount?: number;
  isHidden?: boolean;
  lastSyncedAt?: string | null;
  updatedAt?: string;
};

export type ApiSubjectList = { data: ApiSubject[]; pagination: ApiPagination };

export type ApiEffectiveField = {
  key?: string;
  fieldKey?: string;
  label?: string;
  origin?: string;
  sourceType?: string;
  valueType?: string;
  value?: unknown;
  status?: string;
  fieldStatus?: string;
  updatedAt?: string | null;
  sourceUpdatedAt?: string | null;
  isRequired?: boolean;
  isApplicable?: boolean;
  ruleVersion?: string;
};

export type ApiSubjectDetail = {
  subject: ApiSubject;
  statusSummary?: Record<string, unknown> & { overallStatus?: string; dueDate?: string | null; fieldStatuses?: Record<string, string> };
  fields?: ApiEffectiveField[];
  monitoringValues?: ApiEffectiveField[];
  manualFields?: unknown[];
};

export type ApiSubjectSensitiveField = {
  key: string;
  label: string;
  section: 'IDENTITY' | 'CONTACT' | 'CARE_TEAM';
  valueType: 'TEXT' | 'DATE';
  value: string | null;
  source: {
    channel: 'CLINICAL_ONE_API' | 'C1_CSV_BASELINE';
    mappingVersion?: string | null;
    observationKey?: string | null;
    visitTitle?: string | null;
    formTitle?: string | null;
    questionLabel?: string | null;
    sourceUpdatedAt?: string | null;
  } | null;
};

export type ApiSubjectSensitiveProfile = {
  subjectId: string;
  subjectNumber: string;
  classification: 'SENSITIVE_HEALTH_INFORMATION';
  access: 'ADMIN_ONLY';
  readOnly: true;
  sourceMode: 'CLINICAL_ONE_API' | 'C1_CSV_BASELINE';
  mappingVersion: string | null;
  sourceUpdatedAt: string | null;
  fields: ApiSubjectSensitiveField[];
};

export type ApiDashboardSummary = {
  totalSubjects: number;
  complete: number;
  pending: number;
  missing: number;
  overdue: number;
  notApplicable: number;
  lastSyncAt?: string | null;
  latestDataRefreshAt?: string | null;
  latestClinicalOneSyncAt?: string | null;
  latestCsvImportAt?: string | null;
  subjectsWithUnknownSite?: number;
  siteMappingComplete?: boolean;
};

export type ApiStage1FieldDefinition = {
  key: string;
  label: string;
  valueType: string;
  displayOrder: number;
  required: boolean;
  sourceType: string;
  completionRule: string;
  editable: boolean;
  overrideable: boolean;
  applicability?: Record<string, unknown>;
};

export type ApiStage1Contract = {
  stageKey: string;
  ruleVersion: string;
  approvalStatus: string;
  approvalNote?: string | null;
  businessTimeZone?: string;
  fields: ApiStage1FieldDefinition[];
};

export type ApiSavedCriterion = { key: string; value: unknown };
export type ApiSavedFilter = {
  id: string;
  profileKey: string;
  name: string;
  description?: string | null;
  filters: ApiSavedCriterion[];
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  isDefault: boolean;
  displayOrder: number;
  revision: number;
  configuration: { versionNumber: number; checksum: string; status?: string; isCurrent: boolean };
  createdAt?: string;
  updatedAt?: string;
};

export type ApiFilterContract = {
  profile: { key: string; name: string; description?: string | null };
  configuration: { versionNumber: number; checksum: string; activatedAt?: string | null };
  limits: { maxFiltersPerQuery: number; maxPageSize: number };
  sort: { defaultField: string; defaultOrder: 'asc' | 'desc'; fields: string[]; orders: Array<'asc' | 'desc'> };
  filters: Array<{ key: string; label: string; description?: string | null; operator: string; valueType: string; allowedValues?: string[] | null; cardinality: 'ONE' | 'MANY' | 'RANGE'; displayOrder: number }>;
};

export type ApiSavedFilterCollection = {
  profileKey: string;
  activeConfiguration?: {
    versionNumber: number;
    checksum: string;
    status: string;
  } | null;
  limits: { maxSavedFilters: number };
  data: ApiSavedFilter[];
};

export type ApiSavedFilterSidebar = {
  contract: ApiFilterContract;
  savedFilters: ApiSavedFilterCollection;
};

export type ApiImportBatch = Record<string, unknown> & {
  id: string;
  fileName: string;
  status: string;
  totalRows?: number;
  insertedRows?: number;
  updatedRows?: number;
  failedRows?: number;
  processedRows?: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  jobId?: string;
  accepted?: boolean;
  mode?: string;
};

export type ApiJobAttempt = Record<string, unknown> & { attemptNumber?: number; number?: number; status?: string; workerId?: string; worker?: string; startedAt?: string; error?: string | null; errorMessage?: string | null };
export type ApiJob = Record<string, unknown> & {
  id: string;
  type: string;
  status: string;
  progressProcessed?: number;
  progressTotal?: number;
  attemptCount?: number;
  maxAttempts?: number;
  createdAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  heartbeatAt?: string | null;
  lastError?: string | null;
  attempts?: ApiJobAttempt[];
  importBatch?: ApiImportBatch | null;
  logFolder?: ApiLogFolder;
};

export type ApiLogFile = {
  name: string;
  mimeType: 'text/plain';
  sizeBytes: number;
  updatedAt: string;
};

export type ApiLogFolder = {
  kind: 'VIRTUAL_READ_ONLY';
  path: string;
  files: ApiLogFile[];
};

export type ApiAuditEntry = Record<string, unknown> & {
  id: string;
  action?: string;
  entityType?: string;
  entityId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorName?: string | null;
  subjectNumber?: string | null;
  createdAt?: string;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  sensitiveDetails?: { available: boolean; redacted: boolean };
};

export type ApiAuditDetail = ApiAuditEntry & {
  actor?: { id: string; email: string; name: string } | null;
  subject?: { id: string; subjectNumber: string } | null;
  details: {
    action: string;
    entityType: string;
    entityId?: string | null;
    reason?: string | null;
    hasBeforeSnapshot: boolean;
    hasAfterSnapshot: boolean;
  };
  logFolder: ApiLogFolder;
};

export type ApiAuditSensitiveDetails = {
  id: string;
  beforeJson: unknown;
  afterJson: unknown;
};

export type ApiClinicalOneCredentialStatus = {
  featureEnabled: boolean;
  configured: boolean;
  source: 'ENVIRONMENT' | 'EXPLICIT_FILE' | 'ADMIN_RUNTIME_FILE' | null;
  maskedClientId: string | null;
  credentialFingerprint: string | null;
  storedFileState: 'AVAILABLE' | 'MISSING' | 'INVALID';
  runtimeFileSelected: boolean;
  discovery: {
    enabled: boolean;
    candidateCount: number;
    scopes: string[];
  };
  safeguards: {
    secretReturned: false;
    secretAudited: false;
    enablesApiSync: false;
    enablesAutomaticSchedule: false;
    productionSyncEnabled: false;
  };
  discovered?: boolean;
  discoveredFrom?: string;
  sourceFileName?: string;
};

export type ApiHealth = { status: string; database?: string; storage?: string; worker?: string; activeWorkers?: number };

export type ApiOperationalAlert = {
  code:
    | 'DATABASE_UNREACHABLE'
    | 'STORAGE_UNAVAILABLE'
    | 'WORKER_UNAVAILABLE'
    | 'HTTP_SERVER_ERROR_RATE'
    | 'HTTP_LATENCY_ELEVATED'
    | 'RATE_LIMIT_ACTIVITY';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
};

export type ApiOperationalStatus = {
  status: 'operational' | 'degraded';
  generatedAt: string;
  dependencies: {
    database: 'reachable' | 'unreachable';
    storage: 'writable' | 'unavailable';
    worker: 'reachable' | 'unreachable';
    activeWorkers: number;
  };
  telemetry: {
    process: { uptimeSeconds: number; inFlightRequests: number };
    totals: {
      requests: number;
      writes: number;
      successfulResponses: number;
      clientErrorResponses: number;
      serverErrorResponses: number;
      rateLimitRejections: number;
    };
    rollingWindow: {
      durationSeconds: number;
      requests: number;
      writes: number;
      clientErrors: number;
      serverErrors: number;
      serverErrorPercent: number;
      averageLatencyMs: number;
      p95LatencyMs: number;
      rateLimitRejections: number;
    };
    lastRequestAt: string | null;
  };
  alerts: ApiOperationalAlert[];
  privacy: {
    pathsIncluded: false;
    queriesIncluded: false;
    bodiesIncluded: false;
    identifiersIncluded: false;
    credentialsIncluded: false;
  };
};

export type ApiC1Run = Record<string, unknown> & {
  id: string;
  status?: string;
  execution?: string;
  source?: string;
  trigger?: string;
  mappingVersion?: string;
  windowStart?: string | null;
  windowEnd?: string | null;
  subjectsProcessed?: number;
  subjectsFailed?: number;
  processedSubjects?: number;
  failedSubjects?: number;
  discoveredSubjects?: number;
  changedSnapshots?: number;
  unchangedSnapshots?: number;
  lastErrorCode?: string | null;
  createdAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  jobId?: string | null;
  job?: ApiJob | null;
};

export type ApiC1ActionResponse = {
  sourceRunId?: string;
  job: ApiJob;
  run: ApiC1Run | null;
};

export type ApiC1Status = Record<string, unknown> & {
  configuration?: {
    deploymentProfile?: 'DEVELOPMENT' | 'UAT' | 'CUSTOMER' | string;
    studyId?: string;
    mode?: string;
    source?: string;
    mappingVersion?: string;
    demonstrationScope?: {
      active?: boolean;
      type?: 'APPROVED_TEST_SUBJECT' | 'STANDARD_DISCOVERY' | string;
      subjectLimit?: number | null;
    };
    schedule?: { enabled?: boolean; intervalMinutes?: number; overlapSeconds?: number; initialLookbackMinutes?: number; nextRunAt?: string | null; lastScheduledAt?: string | null; lastEnqueuedJobId?: string | null; lastErrorCode?: string | null };
    updatedAt?: string;
  };
  source?: string;
  studyId?: string;
  mode?: string;
  selectedMappingVersion?: string;
  readiness?: {
    runnable?: boolean;
    ready?: boolean;
    apiGateEnabled?: boolean;
    clientConfigurationReady?: boolean;
    credentialsConfigured?: boolean;
    mappingStatus?: string | null;
    activationBlockers?: string[];
    reasons?: string[];
    codes?: string[];
    uatAcceptance?: {
      executionPolicy?: 'DEVELOPMENT' | 'UAT' | 'CUSTOMER' | string;
      accepted?: boolean;
      controlledUat?: boolean;
      acceptanceId?: string | null;
      fingerprint?: string | null;
      reason?: string | null;
      authorizations?: {
        manualIncrementalTestSync?: boolean;
        manualFullTestSync?: boolean;
        manualReprocessTestSync?: boolean;
        automaticTestSync?: boolean;
        productionSync?: boolean;
      };
    };
  };
  schedule?: { enabled?: boolean; intervalMinutes?: number; overlapSeconds?: number; initialLookbackMinutes?: number; nextRunAt?: string | null };
  cursor?: { value?: string | null; updatedAt?: string | null; lastSuccessfulWindowEnd?: string | null; lastSuccessfulRunId?: string | null; leaseActive?: boolean; leaseExpiresAt?: string | null } | null;
  activeRun?: ApiC1Run | null;
  latestRun?: ApiC1Run | null;
  latestSuccessfulRun?: ApiC1Run | null;
};

export type ApiConfigurationFilter = {
  key: string;
  label: string;
  description?: string | null;
  sourceKind: 'BUILTIN' | 'PROJECTION';
  fieldKey: string;
  stageKey?: string | null;
  operator: string;
  valueType: string;
  allowedValues?: string[] | null;
  isEnabled: boolean;
  displayOrder: number;
};

export type ApiConfigurationVersion = Record<string, unknown> & {
  versionNumber: number;
  status: string;
  schemaVersion?: string;
  checksum?: string;
  updatedAt?: string;
  filters?: ApiConfigurationFilter[];
};

export type ApiConfigurationProfile = Record<string, unknown> & {
  key: string;
  name: string;
  description?: string | null;
  activeVersion?: ApiConfigurationVersion | null;
  versions?: ApiConfigurationVersion[];
  versionCount?: number;
  createdById?: string | null;
};

export type ApiReport = Record<string, unknown> & {
  id: string;
  reportType?: string;
  issueDate?: string | null;
  sentToSiteDate?: string | null;
  pendingFollowUp?: boolean;
  overallStatus?: string;
  trafficLight?: string;
  revision?: number;
  fields?: ApiEffectiveField[];
};

export type ApiReportList = {
  subject?: { id: string; subjectNumber?: string };
  stage?: Record<string, unknown> & { overallStatus?: string; trafficLight?: string };
  emptyState?: string | null;
  subjectReportCount?: number;
  clinicalFieldsReadOnly?: boolean;
  data: ApiReport[];
  pagination: ApiPagination;
};
