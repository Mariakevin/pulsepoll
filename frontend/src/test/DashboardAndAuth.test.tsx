import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../api/auth';
import * as pollsApi from '../api/polls';
import { ApiError } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import type { PollSummary } from '../types/api';

vi.mock('../api/auth', () => ({
  fetchMe: vi.fn(),
  login: vi.fn(),
  signup: vi.fn(),
  logout: vi.fn(),
}));

vi.mock('../api/polls', () => ({
  listMyPolls: vi.fn(),
  getPoll: vi.fn(),
  createPoll: vi.fn(),
  updatePoll: vi.fn(),
  closePoll: vi.fn(),
  deletePoll: vi.fn(),
  castVote: vi.fn(),
}));

const samplePolls: PollSummary[] = [
  {
    id: '507f1f77bcf86cd799439011',
    question: 'Open poll question',
    description: 'Active',
    option_count: 2,
    status: 'open',
    show_results_before_vote: true,
    total_votes: 12,
    share_url: 'http://localhost:3000/polls/507f1f77bcf86cd799439011',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: '507f1f77bcf86cd799439013',
    question: 'Closed poll question',
    description: 'Done',
    option_count: 3,
    status: 'closed',
    show_results_before_vote: true,
    total_votes: 5,
    share_url: 'http://localhost:3000/polls/507f1f77bcf86cd799439013',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

describe('Auth pages and Dashboard flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates login fields, surfaces API errors, and toggles password visibility', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.fetchMe).mockRejectedValue(
      new ApiError(401, { error: 'Unauthorized', code: 'UNAUTHORIZED' }),
    );
    vi.mocked(authApi.login).mockRejectedValue(
      new ApiError(401, { error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' }),
    );

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await user.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByText(/enter your email address/i)).toBeInTheDocument();

    const pwInput = screen.getByLabelText(/^password$/i);
    expect(pwInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(pwInput).toHaveAttribute('type', 'text');

    await user.type(screen.getByLabelText(/email/i), 'bad@example.com');
    await user.type(pwInput, 'wrongpass1');
    await user.click(screen.getByRole('button', { name: /log in/i }));
    expect(await screen.findByText(/invalid email or password/i)).toBeInTheDocument();
  });

  it('validates signup form client-side before calling API', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.fetchMe).mockRejectedValue(
      new ApiError(401, { error: 'Unauthorized', code: 'UNAUTHORIZED' }),
    );

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/signup']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await user.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByText(/at least 2 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(authApi.signup).not.toHaveBeenCalled();
  });

  it('filters polls, closes a poll with toast feedback, and deletes via confirm dialog', async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.fetchMe).mockResolvedValue({
      id: '507f1f77bcf86cd799439012',
      name: 'Kevin',
      email: 'kevin@example.com',
      created_at: new Date().toISOString(),
    });
    vi.mocked(pollsApi.listMyPolls).mockResolvedValue(samplePolls);
    vi.mocked(pollsApi.closePoll).mockResolvedValue({
      ...samplePolls[0],
      owner_id: '507f1f77bcf86cd799439012',
      options: [
        { id: 'opt_1', text: 'A', count: 7 },
        { id: 'opt_2', text: 'B', count: 5 },
      ],
      stored_status: 'closed',
      status: 'closed',
      results_hidden: false,
      version: 13,
      is_owner: true,
      has_voted: false,
    });
    vi.mocked(pollsApi.deletePoll).mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route path="/dashboard" element={<DashboardPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByText('Open poll question')).toBeInTheDocument();
    expect(screen.getByText('Closed poll question')).toBeInTheDocument();

    // Filter to closed
    await user.click(screen.getByRole('button', { name: /^closed$/i }));
    expect(screen.queryByText('Open poll question')).not.toBeInTheDocument();
    expect(screen.getByText('Closed poll question')).toBeInTheDocument();

    // Back to all and close open poll
    await user.click(screen.getByRole('button', { name: /^all$/i }));
    await user.click(screen.getByRole('button', { name: /^close$/i }));
    await waitFor(() => {
      expect(pollsApi.closePoll).toHaveBeenCalledWith(samplePolls[0].id);
    });
    expect(await screen.findByText(/poll closed/i)).toBeInTheDocument();

    // Delete closed poll via confirmation dialog
    await user.click(screen.getByRole('button', { name: /delete closed poll question/i }));
    await user.click(screen.getByRole('button', { name: /delete poll/i }));
    await waitFor(() => {
      expect(pollsApi.deletePoll).toHaveBeenCalledWith(samplePolls[1].id);
    });
    expect(screen.queryByText('Closed poll question')).not.toBeInTheDocument();
  });
});
