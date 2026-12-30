import { apiFetch } from './client';
import type { User } from '../types/api';

interface UserEnvelope {
  user: User;
}

export async function signup(input: {
  name: string;
  email: string;
  password: string;
}): Promise<User> {
  const data = await apiFetch<UserEnvelope>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function login(input: {
  email: string;
  password: string;
}): Promise<User> {
  const data = await apiFetch<UserEnvelope>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function logout(): Promise<void> {
  await apiFetch<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function fetchMe(): Promise<User> {
  const data = await apiFetch<UserEnvelope>('/api/auth/me', {
    method: 'GET',
  });
  return data.user;
}
