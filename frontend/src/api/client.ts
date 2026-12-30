import type { ApiErrorPayload } from '../types/api';

const rawBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
export const API_BASE_URL = rawBase.replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.error || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code || 'UNKNOWN_ERROR';
    this.fields = payload.fields;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');

  const response = await fetch(apiUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (!response.ok) {
    const errPayload: ApiErrorPayload =
      data && typeof data === 'object' && 'error' in data
        ? (data as ApiErrorPayload)
        : {
            error: response.statusText || 'Something went wrong. Please try again.',
            code: 'HTTP_ERROR',
          };
    throw new ApiError(response.status, errPayload);
  }

  return data as T;
}
