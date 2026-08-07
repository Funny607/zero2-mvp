import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, setAccessToken } from './new-ui-client';

describe('integrated ZERO2 API client', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('posts login credentials to the same-origin v1 backend route', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      accessToken: 'test-token',
      user: { id: 'user-1', email: 'admin@example.test', role: 'ADMIN', permissions: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.login('admin@example.test', 'Password123!');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/auth/login');
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({
      email: 'admin@example.test',
      password: 'Password123!',
    });
  });

  it('sends the stored bearer token on protected requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ user: {
      id: 'user-1', email: 'admin@example.test', role: 'ADMIN', permissions: [],
    } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken('test-token');

    await api.me();

    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(request.headers).get('Authorization')).toBe('Bearer test-token');
  });
});
