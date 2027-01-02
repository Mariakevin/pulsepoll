import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../api/auth';
import * as pollsApi from '../api/polls';
import { ApiError } from '../api/client';
import { AuthProvider } from '../context/AuthContext';
import { CreatePollPage } from '../pages/CreatePollPage';
import { LandingPage } from '../pages/LandingPage';
import { PollPage } from '../pages/PollPage';
import type { Poll } from '../types/api';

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

const samplePoll: Poll = {
  id: '507f1f77bcf86cd799439011',
  owner_id: '507f1f77bcf86cd799439012',
  question: 'Which snack wins Friday standup?',
  description: 'Cast one vote before noon.',
  options: [
    { id: 'opt_1', text: 'Samosas', count: 3 },
    { id: 'opt_2', text: 'Cookies', count: 2 },
  ],
  status: 'open',
  stored_status: 'open',
  show_results_before_vote: true,
  results_hidden: false,
  total_votes: 5,
  version: 5,
  is_owner: false,
  has_voted: false,
  share_url: 'http://localhost:5173/polls/507f1f77bcf86cd799439011',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('PulsePoll main flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authApi.fetchMe).mockResolvedValue({
      id: '507f1f77bcf86cd799439012',
      name: 'Kevin',
      email: 'kevin@example.com',
      created_at: new Date().toISOString(),
    });
  });

  it('validates and submits a new poll from CreatePollPage', async () => {
    const user = userEvent.setup();
    vi.mocked(pollsApi.createPoll).mockResolvedValue({
      ...samplePoll,
      is_owner: true,
    });
    vi.mocked(pollsApi.getPoll).mockResolvedValue({
      ...samplePoll,
      is_owner: true,
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/polls/new']}>
          <Routes>
            <Route path="/polls/new" element={<CreatePollPage />} />
            <Route path="/polls/:id" element={<PollPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await user.click(screen.getByRole('button', { name: /create poll/i }));
    expect(
      await screen.findByText(/question must be between 5 and 200 characters/i),
    ).toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/question/i),
      'Which snack wins Friday standup?',
    );
    await user.type(screen.getByLabelText('Option 1'), 'Samosas');
    await user.type(screen.getByLabelText('Option 2'), 'Cookies');
    await user.click(screen.getByRole('button', { name: /create poll/i }));

    await waitFor(() => {
      expect(pollsApi.createPoll).toHaveBeenCalledWith(
        expect.objectContaining({
          question: 'Which snack wins Friday standup?',
          options: ['Samosas', 'Cookies'],
          status: 'open',
        }),
      );
    });
  });

  it('allows a logged-in visitor to select an option and submit a vote on PollPage', async () => {
    const user = userEvent.setup();
    vi.mocked(pollsApi.getPoll).mockResolvedValue(samplePoll);
    vi.mocked(pollsApi.castVote).mockResolvedValue({
      ...samplePoll,
      has_voted: true,
      voted_option_id: 'opt_1',
      total_votes: 6,
      version: 6,
      options: [
        { id: 'opt_1', text: 'Samosas', count: 4 },
        { id: 'opt_2', text: 'Cookies', count: 2 },
      ],
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={[`/polls/${samplePoll.id}`]}>
          <Routes>
            <Route path="/polls/:id" element={<PollPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(
      await screen.findByText('Which snack wins Friday standup?'),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /submit vote/i });
    expect(submitBtn).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: 'Samosas' }));
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    await waitFor(() => {
      expect(pollsApi.castVote).toHaveBeenCalledWith(samplePoll.id, 'opt_1');
    });
    expect(await screen.findByText(/your vote is in/i)).toBeInTheDocument();
    expect(screen.getByText('6 votes')).toBeInTheDocument();
  });

  it('gates voting behind login for anonymous link visitors', async () => {
    vi.mocked(authApi.fetchMe).mockRejectedValueOnce(
      new ApiError(401, { error: 'Unauthorized', code: 'UNAUTHORIZED' }),
    );
    vi.mocked(pollsApi.getPoll).mockResolvedValue(samplePoll);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={[`/polls/${samplePoll.id}`]}>
          <Routes>
            <Route path="/polls/:id" element={<PollPage />} />
            <Route path="/login" element={<div>login page</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: /log in to vote/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /submit vote/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^log in to vote$/i })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.getByRole('link', { name: /create free account/i })).toHaveAttribute(
      'href',
      '/signup',
    );
  });

  it('renders readable dark-card heading, single-vote local demo, and join-by-link on LandingPage', async () => {
    const user = userEvent.setup();
    vi.mocked(pollsApi.getPoll).mockResolvedValue(samplePoll);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/polls/:id" element={<PollPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    const archHeading = await screen.findByRole('heading', {
      name: /your next question, live in seconds/i,
    });
    expect(archHeading).toHaveClass('text-white');
    expect(screen.getByText(/local demo/i)).toBeInTheDocument();

    // Local preview accepts one simulated vote then offers reset
    const goBtn = screen.getByRole('button', { name: /go \+ gin api/i });
    await user.click(goBtn);
    expect(goBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: /reset preview/i })).toBeInTheDocument();

    // Join-by-link extracts poll ID and navigates directly
    const joinInput = screen.getByLabelText(/already have a poll link/i);
    await user.type(joinInput, `https://pulsepoll-web-jj99.onrender.com/polls/${samplePoll.id}`);
    await user.click(screen.getByRole('button', { name: /join poll/i }));

    expect(
      await screen.findByText('Which snack wins Friday standup?'),
    ).toBeInTheDocument();
  });
});
