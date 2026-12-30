import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { preloadHandlers, preloadRoute } from '../utils/preloadRoutes';
import {
  BarChart3,
  Check,
  Clock,
  ExternalLink,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react';
import * as pollsApi from '../api/polls';
import { ApiError } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { Layout } from '../components/Layout';
import { PollStatusBadge } from '../components/PollStatusBadge';
const ShareModal = lazy(() =>
  import('../components/ShareModal').then((m) => ({ default: m.ShareModal })),
);
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import type { PollStatus, PollSummary } from '../types/api';
import {
  buildPublicShareUrl,
  formatDateTime,
  formatVoteCount,
} from '../utils/format';

type FilterTab = 'all' | PollStatus;

export function DashboardPage() {
  useDocumentTitle('Dashboard');
  const { user } = useAuth();
  const [polls, setPolls] = useState<PollSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<FilterTab>('all');

  const [shareTarget, setShareTarget] = useState<PollSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PollSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadInFlightRef = useRef(false);

  const loadPolls = useCallback(async (isManual = false) => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    setError(null);
    if (isManual) setRefreshing(true);
    try {
      const data = await pollsApi.listMyPolls();
      setPolls(data);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not load your polls. Please refresh.',
      );
    } finally {
      loadInFlightRef.current = false;
      setLoading(false);
      if (isManual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPolls();
  }, [loadPolls]);

  // Soft-refresh vote totals whenever the creator returns to this tab.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadPolls();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [loadPolls]);

  const stats = useMemo(() => {
    let openCount = 0;
    let totalVotes = 0;
    for (const p of polls) {
      if (p.status === 'open') openCount += 1;
      totalVotes += p.total_votes;
    }
    return { total: polls.length, openCount, totalVotes };
  }, [polls]);

  const filteredPolls = useMemo(() => {
    if (filter === 'all') return polls;
    return polls.filter((p) => p.status === filter);
  }, [polls, filter]);

  const handleClosePoll = async (poll: PollSummary) => {
    setBusyId(poll.id);
    setError(null);
    try {
      const updated = await pollsApi.closePoll(poll.id);
      setPolls((prev) =>
        prev.map((item) =>
          item.id === poll.id
            ? {
                ...item,
                status: updated.status,
                total_votes: updated.total_votes,
              }
            : item,
        ),
      );
      showToast('Poll closed. Live viewers now see final results.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not close poll.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReopenPoll = async (poll: PollSummary) => {
    setBusyId(poll.id);
    setError(null);
    try {
      const updated = await pollsApi.updatePoll(poll.id, { status: 'open' });
      setPolls((prev) =>
        prev.map((item) =>
          item.id === poll.id
            ? {
                ...item,
                status: updated.status,
                total_votes: updated.total_votes,
              }
            : item,
        ),
      );
      showToast(poll.status === 'draft' ? 'Poll published and open for voting.' : 'Poll reopened for voting.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not reopen poll. If the closing date has passed, edit it first.',
      );
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setError(null);
    try {
      await pollsApi.deletePoll(deleteTarget.id);
      setPolls((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      showToast('Poll deleted.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not delete poll.',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Layout>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-body">
            {user ? `Hi, ${user.name}` : 'Dashboard'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
            Your polls
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadPolls(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-3.5 py-2.5 text-sm font-medium text-body shadow-soft transition hover:border-line-strong hover:text-ink disabled:opacity-60"
            aria-label="Refresh vote counts"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            {...preloadHandlers('newPoll')}
                          to="/polls/new"
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-cta btn-press px-4 py-2.5 text-sm font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Create new poll
          </Link>
        </div>
      </div>

      {/* Stat strip */}
      <div className="mt-6 grid grid-cols-1 min-[420px]:grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-lg border border-line bg-white p-4 shadow-soft sm:p-5">
          <p className="text-xs font-semibold text-body">
            Total polls
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
            {stats.total}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-white p-4 shadow-soft sm:p-5">
          <p className="text-xs font-semibold text-body">
            Open now
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600">
            {stats.openCount}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-white p-4 shadow-soft sm:p-5">
          <p className="text-xs font-semibold text-body">
            Total votes
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink underline decoration-2 underline-offset-4">
            {stats.totalVotes.toLocaleString()}
          </p>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadPolls(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs min-h-11 sm:min-h-0 font-semibold text-red-700 shadow-soft transition hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Filter tabs */}
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-line pb-3">
        {(['all', 'open', 'draft', 'closed'] as const).map((tab) => {
          const active = filter === tab;
          return (
            <button
              key={tab}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(tab)}
              className={`rounded-lg px-3 py-1.5 text-xs min-h-11 sm:min-h-0 font-semibold capitalize transition ${
                active
                  ? 'bg-cta btn-press text-on-cta'
                  : 'text-body hover:bg-black/5 hover:text-ink'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="mt-5">
        {loading ? (
          <div aria-busy="true">
            <span role="status" className="sr-only">
              Loading your polls…
            </span>
            <div aria-hidden="true" className="grid gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-lg border border-line bg-white p-5 shadow-soft">
                  <div className="h-3 w-20 animate-pulse rounded bg-paper-dim" />
                  <div className="mt-3 h-6 w-2/3 animate-pulse rounded bg-paper-dim" />
                  <div className="mt-5 h-9 w-40 animate-pulse rounded-lg bg-paper-dim" />
                </div>
              ))}
            </div>
          </div>
        ) : loadFailed && polls.length === 0 ? null : polls.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
            title="No polls yet"
            description="Create your first live poll, copy its share link, and watch audience votes stream in real time."
            action={
              <Link
                {...preloadHandlers('newPoll')}
                          to="/polls/new"
                className="inline-flex items-center gap-1.5 rounded-md bg-cta btn-press px-4 py-2.5 text-sm font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create your first poll
              </Link>
            }
          />
        ) : filteredPolls.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="h-6 w-6" aria-hidden="true" />}
            title={`No ${filter} polls`}
            description="Try another filter tab or create a new poll."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredPolls.map((poll) => {
              const busy = busyId === poll.id;
              return (
                <article
                  key={poll.id}
                  className="flex flex-col justify-between rounded-lg border border-line bg-white p-5 shadow-soft transition [content-visibility:auto] [contain-intrinsic-size:auto_190px] hover:border-line-strong"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <PollStatusBadge status={poll.status} />
                        <span className="font-mono text-xs text-body">
                          {poll.option_count} options
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                        {formatVoteCount(poll.total_votes)}
                      </span>
                    </div>

                    <Link
                      to={`/polls/${poll.id}`}
                      className="mt-3 block font-display text-lg font-bold leading-snug text-ink transition hover:text-ink underline decoration-2 underline-offset-4"
                    >
                      {poll.question}
                    </Link>

                    {poll.description ? (
                      <p className="mt-1 line-clamp-2 text-sm text-body">
                        {poll.description}
                      </p>
                    ) : null}

                    {poll.expires_at && poll.status !== 'closed' ? (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-body">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Closes {formatDateTime(poll.expires_at)}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                    <Link
                      to={`/polls/${poll.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cta btn-press px-3 py-1.5 text-xs min-h-11 sm:min-h-0 font-semibold text-on-cta transition hover:bg-ink-soft"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Open live
                    </Link>

                    {poll.status !== 'draft' ? (
                      <button
                        type="button"
                        onMouseEnter={() => preloadRoute('share')}
                        onFocus={() => preloadRoute('share')}
                        onClick={() => setShareTarget(poll)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs min-h-11 sm:min-h-0 font-semibold text-ink transition hover:bg-surface"
                      >
                        <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Share
                      </button>
                    ) : null}

                    <Link
                      {...preloadHandlers('editPoll')}
                      to={`/polls/${poll.id}/edit`}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-body transition hover:bg-surface hover:text-ink"
                      title="Edit poll"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Link>

                    {poll.status === 'open' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleClosePoll(poll)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-body transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        Close
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleReopenPoll(poll)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-body transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {poll.status === 'draft' ? 'Publish' : 'Reopen'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setDeleteTarget(poll)}
                      aria-label={`Delete ${poll.question}`}
                      className="ml-auto rounded-lg p-1.5 text-body transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        <ShareModal
          open={shareTarget !== null}
        title={shareTarget?.question ?? ''}
        url={
          shareTarget
            ? buildPublicShareUrl(shareTarget.id, shareTarget.share_url)
            : ''
        }
          onClose={() => setShareTarget(null)}
        />
      </Suspense>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete this poll?"
        description={
          deleteTarget
            ? `"${deleteTarget.question}" and all ${formatVoteCount(deleteTarget.total_votes)} will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete poll"
        destructive
        busy={deleteTarget !== null && busyId === deleteTarget.id}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-800 shadow-lift"
        >
          <Check className="h-4 w-4 stroke-[3] text-emerald-600" aria-hidden="true" />
          {toast}
        </div>
      ) : null}
    </Layout>
  );
}
