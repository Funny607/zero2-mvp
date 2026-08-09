import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Zero2Dashboard, { canAccessView } from './Zero2Dashboard';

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

describe('current persona workspace boundaries', () => {
  it('keeps READ_ONLY out of synchronisation, imports, jobs, audit and exports', () => {
    const permissions = ['subject:read', 'config:read', 'saved-filter:read', 'saved-filter:manage', 'report:read'] as const;
    expect(canAccessView('dashboard', [...permissions])).toBe(true);
    expect(canAccessView('subjects', [...permissions])).toBe(true);
    expect(canAccessView('sync', [...permissions])).toBe(false);
    expect(canAccessView('imports', [...permissions])).toBe(false);
    expect(canAccessView('jobs', [...permissions])).toBe(false);
    expect(canAccessView('audit', [...permissions])).toBe(false);
  });

  it('allows NCC_MONITOR subject work and sync visibility without import or audit workspaces', () => {
    const permissions = ['subject:read', 'subject:write', 'subject:history:read', 'export:read', 'sync:read', 'sync:trigger', 'config:read', 'saved-filter:read', 'saved-filter:manage', 'report:read'] as const;
    expect(canAccessView('subjects', [...permissions])).toBe(true);
    expect(canAccessView('sync', [...permissions])).toBe(true);
    expect(canAccessView('imports', [...permissions])).toBe(false);
    expect(canAccessView('audit', [...permissions])).toBe(false);
  });
});
