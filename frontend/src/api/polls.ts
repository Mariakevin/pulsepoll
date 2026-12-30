import { apiFetch, setVoterToken } from './client';
import type {
  CreatePollInput,
  Poll,
  PollSummary,
  UpdatePollInput,
} from '../types/api';

interface PollEnvelope {
  poll: Poll;
  voter_token?: string;
}

interface PollsEnvelope {
  polls: PollSummary[];
}

export async function listMyPolls(): Promise<PollSummary[]> {
  const data = await apiFetch<PollsEnvelope>('/api/polls');
  return data.polls ?? [];
}

export async function getPoll(id: string): Promise<Poll> {
  const data = await apiFetch<PollEnvelope>(`/api/polls/${encodeURIComponent(id)}`);
  return data.poll;
}

export async function createPoll(input: CreatePollInput): Promise<Poll> {
  const data = await apiFetch<PollEnvelope>('/api/polls', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.poll;
}

export async function updatePoll(id: string, input: UpdatePollInput): Promise<Poll> {
  const data = await apiFetch<PollEnvelope>(`/api/polls/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return data.poll;
}

export async function closePoll(id: string): Promise<Poll> {
  const data = await apiFetch<PollEnvelope>(`/api/polls/${encodeURIComponent(id)}/close`, {
    method: 'POST',
  });
  return data.poll;
}

export async function deletePoll(id: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/polls/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function castVote(pollId: string, optionId: string): Promise<Poll> {
  const data = await apiFetch<PollEnvelope>(
    `/api/polls/${encodeURIComponent(pollId)}/vote`,
    {
      method: 'POST',
      body: JSON.stringify({ option_id: optionId }),
    },
  );
  if (data.voter_token) {
    setVoterToken(data.voter_token);
  }
  return data.poll;
}
