import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Zero2Dashboard, {
  AuditPage,
  canAccessView,
  ClinicalSyncPage,
  ConfigurationPage,
  criteriaToApiFilters,
  FiltersPage,
  JobsPage,
  NscModal,
  SensitiveIdentityPanel,
  SystemPage,
} from './Zero2Dashboard';
import type { ApiC1Status, ApiOperationalStatus } from './api/new-ui-types';
import type { BackgroundJob } from './data';
import type { FilterProfile } from './filterConfig';
import { api } from './api/new-ui-client';

describe('NSC assignment controls', () => {
  it('offers an explicit confirmed clear action for an existing assignment', () => {
    const onSave = vi.fn();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<NscModal
      subject={{ subjectNumber: 'Z08-0001', nsc: 'A' } as any}
      onClose={vi.fn()}
      onSave={onSave}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Clear assignment' }));

    expect(window.confirm).toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledWith(null, '');
  });
});

describe('administrator management workspaces', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('opens a background job structured log from its detail dialog', async () => {
    const job: BackgroundJob = {
      id: '00000000-0000-4000-8000-000000000020',
      label: 'Clinical One synchronisation',
      type: 'C1_INCREMENTAL_SYNC',
      status: 'SUCCESS',
      progressProcessed: 1,
      progressTotal: 1,
      attemptCount: 1,
      maxAttempts: 3,
      createdAt: '11 Aug 2026, 5:00 pm AEST',
      startedAt: '11 Aug 2026, 5:00 pm AEST',
      heartbeatAt: '11 Aug 2026, 5:00 pm AEST',
      finishedAt: '11 Aug 2026, 5:00 pm AEST',
      attempts: [{
        number: 1,
        status: 'SUCCESS',
        worker: 'worker-1',
        startedAt: '11 Aug 2026, 5:00 pm AEST',
      }],
    };
    vi.spyOn(api, 'jobLogFolder').mockResolvedValue({
      kind: 'VIRTUAL_READ_ONLY',
      path: `zero2://logs/background-jobs/${job.id}`,
      files: [{
        name: `background-job-${job.id}.log`,
        mimeType: 'text/plain',
        sizeBytes: 42,
        updatedAt: '2026-08-11T07:00:00.000Z',
      }],
    });
    vi.spyOn(api, 'jobLog').mockResolvedValue('BACKGROUND_JOB_CURRENT_STATE status=SUCCESS');

    render(<JobsPage
      jobs={[job]}
      canRecalculate={false}
      onOpenJob={vi.fn()}
      onRetry={vi.fn()}
      onRecalculate={vi.fn()}
      onRefresh={vi.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Clinical One synchronisation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open log folder' }));
    expect(await screen.findByText(`zero2://logs/background-jobs/${job.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open log' }));
    expect(await screen.findByText(/BACKGROUND_JOB_CURRENT_STATE/)).toBeInTheDocument();
  });

  it('opens a clickable audit entry and its corresponding safe log', async () => {
    const id = '00000000-0000-4000-8000-000000000030';
    const fileName = `audit-${id}.log`;
    vi.spyOn(api, 'auditDetail').mockResolvedValue({
      id,
      action: 'CONFIGURATION_PROFILE_DELETE',
      entityType: 'ConfigurationProfile',
      entityId: 'profile-1',
      createdAt: '2026-08-11T07:00:00.000Z',
      actorUserId: 'admin-1',
      reason: 'Administrator deleted a user-created profile',
      sensitiveDetails: { available: false, redacted: true },
      actor: { id: 'admin-1', email: 'admin@example.test', name: 'Admin' },
      subject: null,
      details: {
        action: 'CONFIGURATION_PROFILE_DELETE',
        entityType: 'ConfigurationProfile',
        entityId: 'profile-1',
        reason: 'Administrator deleted a user-created profile',
        hasBeforeSnapshot: false,
        hasAfterSnapshot: false,
      },
      logFolder: {
        kind: 'VIRTUAL_READ_ONLY',
        path: `zero2://logs/audit/${id}`,
        files: [{
          name: fileName,
          mimeType: 'text/plain',
          sizeBytes: 48,
          updatedAt: '2026-08-11T07:00:00.000Z',
        }],
      },
    });
    vi.spyOn(api, 'auditLog').mockResolvedValue('AUDIT_EVENT sensitiveSnapshotsExcluded=true');

    render(<AuditPage entries={[{
      id,
      action: 'CONFIGURATION_PROFILE_DELETE',
      entityType: 'ConfigurationProfile',
      entityId: 'profile-1',
      createdAt: '2026-08-11T07:00:00.000Z',
      actorUserId: 'admin-1',
      actorName: 'Admin',
      sensitiveDetails: { available: false, redacted: true },
    }]} onRefresh={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Configuration Profile Delete/ }));
    expect(await screen.findByRole('dialog', { name: 'Audit entry details' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open log' }));
    expect(await screen.findByText(/sensitiveSnapshotsExcluded=true/)).toBeInTheDocument();
  });

  it('allows deletion only for a user-created filter profile', () => {
    const profile: FilterProfile = {
      key: 'admin-created-profile',
      name: 'Admin-created profile',
      description: 'User-managed profile',
      deletable: true,
      versions: [{
        versionNumber: 1,
        status: 'ACTIVE',
        schemaVersion: '1.0',
        checksum: '1234567890abcdef',
        updatedAt: '11 Aug 2026, 5:00 pm AEST',
        filters: [],
      }],
    };
    const deleteProfile = vi.fn();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const liveActions = {
      createProfile: vi.fn(),
      deleteProfile,
      importProfile: vi.fn(),
      saveFilter: vi.fn(),
      deleteFilter: vi.fn(),
      validateVersion: vi.fn(),
      activateVersion: vi.fn(),
      rollbackVersion: vi.fn(),
      cloneVersion: vi.fn(),
      exportVersion: vi.fn(),
    };

    render(<FiltersPage
      profiles={[profile]}
      setProfiles={vi.fn()}
      canManage
      liveActions={liveActions}
      onApply={vi.fn()}
      onNotify={vi.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete profile' }));
    expect(deleteProfile).toHaveBeenCalledWith(profile.key);
  });

  // Frozen verification anchor retained for the compatible credential contract:
  // keeps credential entry config-gated and never displays the submitted secret.
  it('shows the awaiting-credentials customer state and never displays the submitted secret', () => {
    const saveCredentials = vi.fn();
    render(<ConfigurationPage
      status={{
        configuration: {
          deploymentProfile: 'CUSTOMER',
          source: 'API',
          mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
          schedule: { enabled: false, intervalMinutes: 60 },
        },
        readiness: {
          runnable: false,
          apiGateEnabled: true,
          credentialsConfigured: false,
          mappingStatus: 'PUBLISHED',
          reasons: ['CREDENTIALS_NOT_CONFIGURED'],
        },
      }}
      credentialStatus={{
        featureEnabled: true,
        configured: false,
        source: null,
        maskedClientId: null,
        credentialFingerprint: null,
        storedFileState: 'MISSING',
        runtimeFileSelected: true,
        discovery: {
          enabled: true,
          candidateCount: 3,
          scopes: ['PROJECT_DIRECTORY', 'PROJECT_PARENT', 'CONFIGURED_PATHS'],
        },
        safeguards: {
          secretReturned: false,
          secretAudited: false,
          enablesApiSync: false,
          enablesAutomaticSchedule: false,
          productionSyncEnabled: false,
        },
      }}
      canManageSchedule={false}
      onSaveSchedule={vi.fn()}
      onSaveCredentials={saveCredentials}
      onDiscoverCredentials={vi.fn()}
      onClearCredentials={vi.fn()}
    />);
    const secret = 'synthetic-client-secret';
    expect(screen.getAllByText('Awaiting Clinical One credentials').length)
      .toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Clinical One client ID'), {
      target: { value: 'synthetic-client-id' },
    });
    const secretInput = screen.getByLabelText('Clinical One client secret');
    expect(secretInput).toHaveAttribute('type', 'password');
    fireEvent.change(secretInput, { target: { value: secret } });
    fireEvent.click(screen.getByRole('button', { name: 'Save runtime credentials' }));

    expect(saveCredentials).toHaveBeenCalledWith('synthetic-client-id', secret);
    expect(screen.queryByText(secret)).not.toBeInTheDocument();
  });
});

describe('customer-authorised subject identity', () => {
  it('shows approved source values without masking', () => {
    render(<SensitiveIdentityPanel profile={{
      subjectId: 'subject-1',
      subjectNumber: 'SYNTHETIC-0001',
      classification: 'SENSITIVE_HEALTH_INFORMATION',
      access: 'ADMIN_ONLY',
      readOnly: true,
      sourceMode: 'CLINICAL_ONE_API',
      mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
      sourceUpdatedAt: '2026-08-10T00:00:00.000Z',
      fields: [{
        key: 'firstName',
        label: 'First name',
        section: 'IDENTITY',
        valueType: 'TEXT',
        value: 'Synthetic Patient',
        source: {
          channel: 'CLINICAL_ONE_API',
          sourceUpdatedAt: '2026-08-10T00:00:00.000Z',
        },
      }],
    }} />);

    expect(screen.getByText('Synthetic Patient')).toBeInTheDocument();
    expect(screen.getByText('Customer-authorised full source data'))
      .toBeInTheDocument();
    expect(screen.queryByText(/masked/i)).not.toBeInTheDocument();
  });
});

const safelyDisabledC1Status: ApiC1Status = {
  configuration: {
    source: 'API',
    mode: 'test',
    mappingVersion: 'zero2-test-stage1-1.0.0.37-v1',
    schedule: { enabled: false, intervalMinutes: 60 },
  },
  readiness: {
    runnable: false,
    apiGateEnabled: false,
    mappingStatus: 'DRAFT',
    activationBlockers: ['C1_STUDY_VERSION_PROBE_REQUIRED'],
    reasons: [
      'API_SOURCE_NOT_ENABLED',
      'MAPPING_NOT_PUBLISHED',
      'MAPPING_ACTIVATION_BLOCKED',
      'UAT_ACCEPTANCE_NOT_CONFIGURED',
    ],
  },
  latestSuccessfulRun: {
    id: 'accepted-run',
    status: 'SUCCESS',
    execution: 'REPROCESS',
    finishedAt: '2026-08-09T00:00:00.000Z',
    processedSubjects: 1,
    failedSubjects: 0,
    discoveredSubjects: 1,
    changedSnapshots: 1,
  },
};

const operationalStatus: ApiOperationalStatus = {
  status: 'operational',
  generatedAt: '2026-08-10T00:00:00.000Z',
  dependencies: {
    database: 'reachable',
    storage: 'writable',
    worker: 'reachable',
    activeWorkers: 1,
  },
  telemetry: {
    process: { uptimeSeconds: 60, inFlightRequests: 1 },
    totals: {
      requests: 18,
      writes: 3,
      successfulResponses: 16,
      clientErrorResponses: 2,
      serverErrorResponses: 0,
      rateLimitRejections: 1,
    },
    rollingWindow: {
      durationSeconds: 300,
      requests: 18,
      writes: 3,
      clientErrors: 2,
      serverErrors: 0,
      serverErrorPercent: 0,
      averageLatencyMs: 12,
      p95LatencyMs: 31,
      rateLimitRejections: 1,
    },
    lastRequestAt: '2026-08-10T00:00:00.000Z',
  },
  alerts: [{ code: 'RATE_LIMIT_ACTIVITY', severity: 'INFO' }],
  privacy: {
    pathsIncluded: false,
    queriesIncluded: false,
    bodiesIncluded: false,
    identifiersIncluded: false,
    credentialsIncluded: false,
  },
};

describe('Clinical One operator controls and runtime status', () => {
  it('labels the operational one-subject real-data demonstration scope', () => {
    render(<ClinicalSyncPage
      jobs={[]}
      status={{
        configuration: {
          source: 'API',
          mode: 'test',
          mappingVersion: 'zero2-test-stage1-1.0.0.37-v6',
          demonstrationScope: {
            active: true,
            type: 'APPROVED_TEST_SUBJECT',
            subjectLimit: 1,
          },
          schedule: { enabled: true, intervalMinutes: 60 },
        },
        readiness: {
          runnable: true,
          apiGateEnabled: true,
          clientConfigurationReady: true,
          mappingStatus: 'PUBLISHED',
          reasons: [],
        },
      }}
      runs={[]}
      canTrigger
      canViewJobs={false}
      canManageSchedule
      onSync={vi.fn()}
      onRetry={vi.fn()}
      onReprocess={vi.fn()}
      onOpenJobs={vi.fn()}
      onRefresh={vi.fn()}
      onSchedule={vi.fn()}
    />);

    expect(screen.getByText('Clinical One Ready')).toBeInTheDocument();
    expect(
      screen.getByText('Approved real-data demonstration scope'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/real Clinical One TEST API.*one approved subject/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Incremental sync' }))
      .toBeEnabled();
    expect(screen.getByRole('button', { name: 'Full sync' })).toBeEnabled();
  });

  it('keeps controls visible but inactive during local standby', () => {
    const onSync = vi.fn();
    const onSchedule = vi.fn();
    const onRetry = vi.fn();
    const onReprocess = vi.fn();
    render(<ClinicalSyncPage
      jobs={[]}
      status={safelyDisabledC1Status}
      runs={[{
        id: 'failed-run',
        status: 'FAILED',
        execution: 'INCREMENTAL',
      }]}
      canTrigger
      canViewJobs={false}
      canManageSchedule
      onSync={onSync}
      onRetry={onRetry}
      onReprocess={onReprocess}
      onOpenJobs={vi.fn()}
      onRefresh={vi.fn()}
      onSchedule={onSchedule}
    />);

    expect(screen.getByText('Clinical One API is currently disabled')).toBeInTheDocument();
    expect(screen.getByText('Safely Disabled')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Full synchronisation controls')).toBeInTheDocument();
    const incremental = screen.getByRole('button', { name: 'Incremental sync' });
    const full = screen.getByRole('button', { name: 'Full sync' });
    expect(incremental).toBeDisabled();
    expect(full).toBeDisabled();
    expect(screen.getByLabelText('Interval')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save and enable' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reprocess' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Disable' })).toBeEnabled();
    expect(onSync).not.toHaveBeenCalled();
    expect(onSchedule).not.toHaveBeenCalled();
    expect(onRetry).not.toHaveBeenCalled();
    expect(onReprocess).not.toHaveBeenCalled();
  });

  it('builds due and registration ranges from the Sydney business date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-09T14:30:00.000Z'));
    try {
      expect(criteriaToApiFilters({ newThisWeek: true, due: 'OVERDUE' })).toEqual([
        {
          key: 'registration_date_range',
          value: ['2026-08-03', '2026-08-10'],
        },
        {
          key: 'central_review_due_range',
          value: ['2000-01-01', '2026-08-09'],
        },
      ]);
      expect(criteriaToApiFilters({ due: 'NEXT_7_DAYS' })).toEqual([{
        key: 'central_review_due_range',
        value: ['2026-08-10', '2026-08-17'],
      }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a genuinely invalid active configuration in the error state', () => {
    render(<ClinicalSyncPage
      jobs={[]}
      status={{
        configuration: { source: 'API', schedule: { enabled: true } },
        readiness: {
          runnable: false,
          apiGateEnabled: true,
          reasons: ['CLIENT_CONTEXT_MISMATCH'],
        },
      }}
      runs={[]}
      canTrigger
      canViewJobs={false}
      canManageSchedule
      onSync={vi.fn()}
      onRetry={vi.fn()}
      onReprocess={vi.fn()}
      onOpenJobs={vi.fn()}
      onRefresh={vi.fn()}
      onSchedule={vi.fn()}
    />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Synchronisation configuration needs attention',
    );
    expect(screen.getByRole('button', { name: 'Incremental sync' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Full sync' })).toBeDisabled();
  });

  it('keeps RBAC boundaries while removing approval and readiness gating', () => {
    render(<ClinicalSyncPage
      jobs={[]}
      status={safelyDisabledC1Status}
      runs={[]}
      canTrigger={false}
      canViewJobs={false}
      canManageSchedule={false}
      onSync={vi.fn()}
      onRetry={vi.fn()}
      onReprocess={vi.fn()}
      onOpenJobs={vi.fn()}
      onRefresh={vi.fn()}
      onSchedule={vi.fn()}
    />);

    expect(screen.queryByRole('button', { name: 'Incremental sync' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Full sync' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Interval')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save and enable' })).not.toBeInTheDocument();
  });

  it('does not degrade overall system health when Clinical One is safely disabled', () => {
    render(<SystemPage
      health={{
        status: 'healthy',
        database: 'reachable',
        storage: 'writable',
        worker: 'reachable',
        activeWorkers: 1,
      }}
      c1Status={safelyDisabledC1Status}
      contract={{
        stageKey: 'stage1',
        ruleVersion: 'stage1-v2',
        approvalStatus: 'APPROVED',
        fields: [],
      }}
      auditEntries={[{ id: 'audit-1', createdAt: '2026-08-09T00:00:00.000Z' }]}
      onRefresh={vi.fn()}
    />);

    expect(screen.getByRole('heading', {
      name: 'Core services healthy; Clinical One safely disabled',
    })).toBeInTheDocument();
    expect(screen.queryByText('One or more services need attention')).not.toBeInTheDocument();
    expect(screen.getByText('Detailed application metrics are administrator-only')).toBeInTheDocument();
  });

  it('shows privacy-minimized application metrics and fixed alerts to administrators', () => {
    render(<SystemPage
      health={{
        status: 'healthy',
        database: 'reachable',
        storage: 'writable',
        worker: 'reachable',
        activeWorkers: 1,
      }}
      operations={operationalStatus}
      c1Status={safelyDisabledC1Status}
      contract={{
        stageKey: 'stage1',
        ruleVersion: 'stage1-v2',
        approvalStatus: 'APPROVED',
        fields: [],
      }}
      auditEntries={[{ id: 'audit-1', createdAt: '2026-08-09T00:00:00.000Z' }]}
      onRefresh={vi.fn()}
    />);

    expect(screen.getByRole('region', { name: 'Application request metrics' })).toHaveTextContent('18');
    expect(screen.getByText('95th percentile latency')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Application operational alerts' })).toHaveTextContent('Rate Limit Activity');
    expect(screen.queryByText('Detailed application metrics are administrator-only')).not.toBeInTheDocument();
  });
});

describe('ZERO2 integrated login entry point', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows only the live login action before authentication', () => {
    render(<Zero2Dashboard />);

    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();

    expect(screen.queryByText(/open interactive demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/connect to backend/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/live api/i)).not.toBeInTheDocument();
  });

  it('restores a verified session without asking the user to log in again', async () => {
    window.sessionStorage.setItem('zero2.accessToken', 'stored-token');
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      if (path.endsWith('/auth/me')) return json({ user: { id: 'user-1', email: 'reader@example.test', role: 'READ_ONLY', permissions: ['subject:read'] } });
      if (path.endsWith('/dashboard/summary')) return json({ totalSubjects: 0, complete: 0, pending: 0, missing: 0, overdue: 0, notApplicable: 0, lastSyncAt: null });
      if (path.endsWith('/subjects')) return json({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } });
      if (path.endsWith('/health/system')) return json({ status: 'healthy', database: 'reachable', storage: 'writable', worker: 'reachable', activeWorkers: 1 });
      if (path.endsWith('/subjects/stage-definitions/stage1')) return json({ stageKey: 'stage1', ruleVersion: 'stage1-v2', approvalStatus: 'APPROVED', fields: [] });
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<Zero2Dashboard />);

    expect(screen.getByRole('heading', { name: 'Checking session…' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument();
    const meCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/me')) as [string, RequestInit];
    expect(new Headers(meCall[1].headers).get('Authorization')).toBe('Bearer stored-token');
  });

  it('clears an expired stored token and returns to login', async () => {
    window.sessionStorage.setItem('zero2.accessToken', 'expired-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } })));

    render(<Zero2Dashboard />);

    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem('zero2.accessToken')).toBeNull();
  });

  it('shows live empty states without falling back to synthetic subjects', async () => {
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      if (path.endsWith('/auth/login')) return json({
        accessToken: 'test-token',
        user: { id: 'user-1', email: 'reader@example.test', role: 'READ_ONLY', permissions: ['subject:read'] },
      });
      if (path.endsWith('/dashboard/summary')) return json({ totalSubjects: 0, complete: 0, pending: 0, missing: 0, overdue: 0, notApplicable: 0, lastSyncAt: null });
      if (path.endsWith('/subjects')) return json({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } });
      if (path.endsWith('/health/system')) return json({ status: 'healthy', database: 'reachable', storage: 'writable', worker: 'reachable', activeWorkers: 1 });
      if (path.endsWith('/subjects/stage-definitions/stage1')) return json({ stageKey: 'stage1', ruleVersion: 'stage1-v2', approvalStatus: 'APPROVED', fields: [] });
      throw new Error(`Unexpected request: ${url}`);
    }));

    render(<Zero2Dashboard />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'reader@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByText('Latest Clinical One sync: Not yet recorded')).toBeInTheDocument();
    expect(screen.getByText(/Latest CSV import: Not yet recorded/)).toBeInTheDocument();
    expect(screen.queryByText('Z08-00127')).not.toBeInTheDocument();
    expect(screen.queryByText(/05 Aug 2026/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Subjects' }));
    expect(await screen.findByRole('heading', { name: 'Subjects' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /export current results/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /view sync activity/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Field provenance' }));
    expect(await screen.findByRole('heading', { name: 'Field provenance' })).toBeInTheDocument();
    expect(screen.getByText('Approved Stage 1 contract')).toBeInTheDocument();
    expect(screen.getByText('Approved field catalogue')).toBeInTheDocument();
  });

  it('opens administrator subject details on Stage 1 monitoring by default', async () => {
    window.sessionStorage.setItem('zero2.accessToken', 'administrator-token');
    const subject = {
      id: 'subject-1',
      subjectNumber: 'SYNTHETIC-0001',
      c1SubjectId: 'synthetic-clinical-one-id',
      siteCode: 'TEST',
      registrationDate: '2026-08-01',
      centralReviewDueDate: '2026-08-15',
      overallStatus: 'PENDING',
      completeCount: 0,
      pendingCount: 1,
      missingCount: 0,
      overdueCount: 0,
      lastSyncedAt: '2026-08-11T00:00:00.000Z',
      updatedAt: '2026-08-11T00:00:00.000Z',
    };
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      if (path.endsWith('/auth/me')) return json({
        user: {
          id: 'admin-1',
          email: 'admin@example.test',
          role: 'ADMIN',
          permissions: ['subject:read', 'subject:sensitive:read'],
        },
      });
      if (path.endsWith('/dashboard/summary')) return json({ totalSubjects: 1, complete: 0, pending: 1, missing: 0, overdue: 0, notApplicable: 0, lastSyncAt: subject.lastSyncedAt });
      if (path.endsWith('/subjects/subject-1/sensitive-source-fields')) return json({
        subjectId: subject.id,
        subjectNumber: subject.subjectNumber,
        classification: 'SENSITIVE_HEALTH_INFORMATION',
        access: 'ADMIN_ONLY',
        readOnly: true,
        sourceMode: 'CLINICAL_ONE_API',
        mappingVersion: 'synthetic-mapping-v1',
        sourceUpdatedAt: subject.updatedAt,
        fields: [],
      });
      if (path.endsWith('/subjects/subject-1')) return json({ subject, fields: [] });
      if (path.endsWith('/subjects')) return json({ data: [subject], pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 } });
      if (path.endsWith('/health/system')) return json({ status: 'healthy', database: 'reachable', storage: 'writable', worker: 'reachable', activeWorkers: 1 });
      if (path.endsWith('/subjects/stage-definitions/stage1')) return json({ stageKey: 'stage1', ruleVersion: 'stage1-v2', approvalStatus: 'APPROVED', fields: [] });
      throw new Error(`Unexpected request: ${url}`);
    }));

    render(<Zero2Dashboard />);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Subjects$/ }));
    fireEvent.click(await screen.findByRole('button', { name: subject.subjectNumber }));

    expect(await screen.findByRole('button', { name: 'Back to subjects' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Stage 1 monitoring' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Identity & contact' })).toHaveAttribute('aria-selected', 'false');
  });
});

describe('user administration error presentation', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('zero2.accessToken', 'administrator-token');
    vi.restoreAllMocks();
  });

  const administrator = {
    id: 'admin-1',
    email: 'admin@example.test',
    name: 'Administrator',
    role: 'ADMIN' as const,
    permissions: ['subject:read', 'user:manage'] as const,
    mustChangePassword: false,
  };
  const managedUsers = [{
    id: 'admin-1',
    email: 'admin@example.test',
    name: 'Administrator',
    role: 'ADMIN' as const,
    isActive: true,
    mustChangePassword: false,
    createdAt: '2026-08-09T00:00:00.000Z',
    updatedAt: '2026-08-09T00:00:00.000Z',
  }, {
    id: 'reader-1',
    email: 'reader@example.test',
    name: 'Reader',
    role: 'READ_ONLY' as const,
    isActive: true,
    mustChangePassword: false,
    createdAt: '2026-08-09T00:00:00.000Z',
    updatedAt: '2026-08-09T00:00:00.000Z',
  }];

  function json(body: unknown, status = 200) {
    return Promise.resolve(new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }));
  }

  function baseResponse(path: string) {
    if (path.endsWith('/auth/me')) return json({ user: administrator });
    if (path.endsWith('/dashboard/summary')) return json({ totalSubjects: 0, complete: 0, pending: 0, missing: 0, overdue: 0, notApplicable: 0, lastSyncAt: null });
    if (path.endsWith('/subjects')) return json({ data: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } });
    if (path.endsWith('/health/system')) return json({ status: 'healthy', database: 'reachable', storage: 'writable', worker: 'reachable', activeWorkers: 1 });
    if (path.endsWith('/subjects/stage-definitions/stage1')) return json({ stageKey: 'stage1', ruleVersion: 'stage1-v2', approvalStatus: 'APPROVED', fields: [] });
    return null;
  }

  it('keeps modal validation failures inline instead of duplicating a global red banner', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      const common = baseResponse(path);
      if (common) return common;
      if (path.endsWith('/users') && (init?.method ?? 'GET') === 'GET') {
        return json({ data: managedUsers, pagination: { page: 1, pageSize: 100, total: 2, totalPages: 1 } });
      }
      if (path.endsWith('/users/reader-1') && init?.method === 'PATCH') {
        return json({ message: 'Unexpected server error', requestId: 'safe-test-reference' }, 500);
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? 'GET'}`);
    }));

    render(<Zero2Dashboard />);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'User administration' }));
    expect(await screen.findByRole('heading', { name: 'User administration' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Reader' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Unable to update user')).toBeInTheDocument();
    expect(screen.queryByText('Request could not be completed')).not.toBeInTheDocument();
  });

  it('clears a previous global refresh error as soon as the next refresh succeeds', async () => {
    let userListCalls = 0;
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      const common = baseResponse(path);
      if (common) return common;
      if (path.endsWith('/users') && (init?.method ?? 'GET') === 'GET') {
        userListCalls += 1;
        if (userListCalls === 2) {
          return json({ message: 'Temporary refresh failure', requestId: 'safe-test-reference' }, 500);
        }
        return json({ data: managedUsers, pagination: { page: 1, pageSize: 100, total: 2, totalPages: 1 } });
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? 'GET'}`);
    }));

    render(<Zero2Dashboard />);
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'User administration' }));
    const refresh = await screen.findByRole('button', { name: 'Refresh' });
    fireEvent.click(refresh);
    expect(await screen.findByText('Request could not be completed')).toBeInTheDocument();

    await waitFor(() => expect(refresh).toBeEnabled());
    fireEvent.click(refresh);
    await waitFor(() => expect(screen.queryByText('Request could not be completed')).not.toBeInTheDocument());
    expect(await screen.findByText('User administration refreshed.')).toBeInTheDocument();
  });
});

describe('current persona workspace boundaries', () => {
  it('keeps READ_ONLY out of synchronisation, imports, jobs, audit and exports', () => {
    const permissions = ['subject:read', 'config:read', 'saved-filter:read', 'saved-filter:manage', 'report:read'] as const;
    expect(canAccessView('dashboard', [...permissions])).toBe(true);
    expect(canAccessView('subjects', [...permissions])).toBe(true);
    expect(canAccessView('sync', [...permissions])).toBe(false);
    expect(canAccessView('imports', [...permissions])).toBe(false);
    expect(canAccessView('jobs', [...permissions])).toBe(false);
    expect(canAccessView('audit', [...permissions])).toBe(false);
    expect(canAccessView('users', [...permissions])).toBe(false);
  });

  it('allows NCC_MONITOR subject work and sync visibility without import or audit workspaces', () => {
    const permissions = ['subject:read', 'subject:write', 'subject:history:read', 'export:read', 'sync:read', 'sync:trigger', 'config:read', 'saved-filter:read', 'saved-filter:manage', 'report:read'] as const;
    expect(canAccessView('subjects', [...permissions])).toBe(true);
    expect(canAccessView('sync', [...permissions])).toBe(true);
    expect(canAccessView('imports', [...permissions])).toBe(false);
    expect(canAccessView('audit', [...permissions])).toBe(false);
    expect(canAccessView('users', [...permissions])).toBe(false);
  });

  it('reserves user administration for the explicit administrator permission', () => {
    expect(canAccessView('users', ['user:manage'])).toBe(true);
    expect(canAccessView('users', ['audit:read', 'config:manage'])).toBe(false);
  });
});

describe('required local password change', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('does not load clinical workspaces before replacing a temporary password', async () => {
    const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const path = new URL(url, 'http://zero2.test').pathname;
      if (path.endsWith('/auth/login')) return json({
        accessToken: 'temporary-token',
        user: { id: 'user-1', email: 'reader@example.test', name: 'Reader', role: 'READ_ONLY', permissions: ['subject:read'], mustChangePassword: true },
      });
      if (path.endsWith('/auth/change-password')) return json({ changed: true, reauthenticationRequired: true, passwordReturned: false });
      throw new Error(`Unexpected request: ${url} ${init?.method ?? 'GET'}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<Zero2Dashboard />);
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'reader@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'TemporaryPass1!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByText('Password change required')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Temporary password'), { target: { value: 'TemporaryPass1!' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'ReplacementPass2!' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'ReplacementPass2!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText(/sign in again with the new password/i)).toBeInTheDocument();
    expect(window.sessionStorage.getItem('zero2.accessToken')).toBeNull();
    const passwordCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/change-password')) as [string, RequestInit];
    expect(JSON.parse(String(passwordCall[1].body))).toEqual({
      currentPassword: 'TemporaryPass1!',
      newPassword: 'ReplacementPass2!',
    });
    expect(new Headers(passwordCall[1].headers).get('Authorization')).toBe('Bearer temporary-token');
  });
});
