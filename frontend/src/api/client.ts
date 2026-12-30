import { useEffect, useState } from 'react';
import type { ApiErrorPayload } from '../types/api';

const rawBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
export const API_BASE_URL = rawBase.replace(/\/+$/, '');

const AUTH_TOKEN_KEY = 'pulsepoll_auth_token';
const VOTER_TOKEN_KEY = 'pulsepoll_voter_token';
const SLOW_REQUEST_THRESHOLD_MS = 3500;

let activeSlowRequests = 0;
const wakeListeners = new Set<(waking: boolean) => void>();

function notifyWakeListeners() {
  const waking = activeSlowRequests > 0;
  for (const listener of wakeListeners) {
    listener(waking);
  }
}

export function useApiWaking(): boolean {
  const [waking, setWaking] = useState(activeSlowRequests > 0);
  useEffect(() => {
    wakeListeners.add(setWaking);
    setWaking(activeSlowRequests > 0);
    return () => {
      wakeListeners.delete(setWaking);
    };
  }, []);
  return waking;
}

function safeStorageGet(store: Storage | undefined, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeStorageSet(store: Storage | undefined, key: string, value: string | null) {
  try {
    if (!store) return;
    if (value) {
      store.setItem(key, value);
    } else {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage quota/privacy-mode errors cleanly.
  }
}

// Auth token is read on every API call; cache it in memory (sessionStorage
// is per-tab, so no cross-tab staleness). The voter token in localStorage is
// deliberately NOT cached: other tabs may rotate it.
let cachedAuthToken: string | null | undefined;

export function getAuthToken(): string | null {
  if (cachedAuthToken === undefined) {
    cachedAuthToken = safeStorageGet(
      typeof window !== 'undefined' ? window.sessionStorage : undefined,
      AUTH_TOKEN_KEY,
    );
  }
  return cachedAuthToken;
}

export function setAuthToken(token: string | null): void {
  cachedAuthToken = token;
  safeStorageSet(typeof window !== 'undefined' ? window.sessionStorage : undefined, AUTH_TOKEN_KEY, token);
}

export function getVoterToken(): string | null {
  return safeStorageGet(typeof window !== 'undefined' ? window.localStorage : undefined, VOTER_TOKEN_KEY);
}

export function setVoterToken(token: string | null): void {
  safeStorageSet(typeof window !== 'undefined' ? window.localStorage : undefined, VOTER_TOKEN_KEY, token);
}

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

  // Cross-site fallback headers when third-party cookies are blocked (e.g., Safari/Brave/Incognito).
  const authToken = getAuthToken();
  if (authToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const voterToken = getVoterToken();
  if (voterToken && !headers.has('X-Voter-Token')) {
    headers.set('X-Voter-Token', voterToken);
  }

  let markedSlow = false;
  const slowTimer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          markedSlow = true;
          activeSlowRequests += 1;
          notifyWakeListeners();
        }, SLOW_REQUEST_THRESHOLD_MS)
      : null;

  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...options,
      headers,
      credentials: 'include',
    });
  } finally {
    if (slowTimer !== null) {
      window.clearTimeout(slowTimer);
    }
    if (markedSlow) {
      activeSlowRequests = Math.max(0, activeSlowRequests - 1);
      notifyWakeListeners();
    }
  }

  const echoedVoterToken = response.headers.get('X-Voter-Token');
  if (echoedVoterToken) {
    setVoterToken(echoedVoterToken);
  }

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
