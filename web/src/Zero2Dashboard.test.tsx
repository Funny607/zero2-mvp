import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Zero2Dashboard, {
  canAccessView,
  ClinicalSyncPage,
  SystemPage,
} from './Zero2Dashboard';
import type { ApiC1Status, ApiOperationalStatus } from './api/new-ui-types';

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

describe('Clinical One fail-closed presentation', () => {
  it('shows intentional local shutdown as protected standby without an error alert', () => {
    render(<ClinicalSyncPage
      jobs={[]}
      status={safelyDisabledC1Status}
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

    expect(screen.getByText('Clinical One API is safely disabled')).toBeInTheDocument();
    expect(screen.getByText('Safely Disabled')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Incremental sync' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Full sync' })).toBeDisabled();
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
    expect(screen.getByText('Latest successful sync: Not yet recorded')).toBeInTheDocument();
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
