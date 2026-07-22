import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiDownload,
  apiRequest,
  queryString,
  setAccessToken,
  setUnauthorizedHandler,
} from './client';

afterEach(() => {
  setAccessToken(null);
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('queryString', () => {
  it('omits empty values and preserves repeated filters', () => {
    const result = queryString({
      search: '',
      page: 2,
      status: ['OVERDUE', 'MISSING'],
      hidden: false,
    });
    const params = new URLSearchParams(result.slice(1));
    expect(params.get('page')).toBe('2');
    expect(params.getAll('status')).toEqual(['OVERDUE', 'MISSING']);
    expect(params.get('hidden')).toBe('false');
    expect(params.has('search')).toBe(false);
  });
});

describe('authenticated API handling', () => {
  it('sends the session JWT and clears the session through the 401 handler', async () => {
    const unauthorized = vi.fn();
    setAccessToken('test-jwt');
    setUnauthorizedHandler(unauthorized);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Token expired', requestId: 'request-1' }), {
        status: 401,
        headers: { 'content-type': 'application/problem+json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/subjects')).rejects.toMatchObject({
      status: 401,
      requestId: 'request-1',
    });
    expect(unauthorized).toHaveBeenCalledTimes(1);
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer test-jwt');
  });

  it('also invokes the 401 handler for protected downloads', async () => {
    const unauthorized = vi.fn();
    setUnauthorizedHandler(unauthorized);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Token expired' }), {
          status: 401,
          headers: { 'content-type': 'application/problem+json' },
        }),
      ),
    );

    await expect(apiDownload('/export/subjects', 'subjects.csv')).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });
});
