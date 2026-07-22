import type { User } from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const SESSION_KEY = 'zero2.accessToken';

let accessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiError extends Error {
  readonly status: number;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, requestId?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.requestId = requestId;
    this.details = details;
  }
}

export function restoreAccessToken() {
  accessToken = sessionStorage.getItem(SESSION_KEY);
  return accessToken;
}

export function setAccessToken(token: string | null) {
  accessToken = token;
  if (token) sessionStorage.setItem(SESSION_KEY, token);
  else sessionStorage.removeItem(SESSION_KEY);
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getAccessToken() {
  return accessToken;
}

async function parseResponse(response: Response) {
  if (response.status === 204) return undefined;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') || contentType.includes('application/problem+json')) {
    return response.json();
  }
  return response.text();
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const payload = await parseResponse(response);
  if (!response.ok) {
    if (response.status === 401) unauthorizedHandler?.();
    const problem = payload as Record<string, unknown> | undefined;
    const message =
      (typeof problem?.detail === 'string' && problem.detail) ||
      (typeof problem?.message === 'string' && problem.message) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(
      message,
      response.status,
      response.headers.get('x-request-id') ??
        (typeof problem?.requestId === 'string' ? problem.requestId : undefined),
      payload,
    );
  }
  return payload as T;
}

export async function apiDownload(path: string, fallbackName: string) {
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(`${API_BASE}${path}`, { headers });
  if (!response.ok) {
    if (response.status === 401) unauthorizedHandler?.();
    const payload = await parseResponse(response);
    const problem = payload as Record<string, unknown> | undefined;
    throw new ApiError(
      typeof problem?.detail === 'string' ? problem.detail : 'Download failed',
      response.status,
      response.headers.get('x-request-id') ?? undefined,
      payload,
    );
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const fileName = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function queryString(values: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export type LoginResponse = { accessToken: string; user: User };
