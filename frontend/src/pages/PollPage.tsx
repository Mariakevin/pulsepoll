import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Check,
  Clock,
  Copy,
  EyeOff,
  Lock,
  Pause,
  Pencil,
  Play,
  QrCode,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react';
import * as pollsApi from '../api/polls';
import { ApiError } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ConnectionBadge } from '../components/ConnectionBadge';
import { Layout } from '../components/Layout';
import { PollStatusBadge } from '../components/PollStatusBadge';
import { ResultBars } from '../components/ResultBars';
import { ShareModal } from '../components/ShareModal';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { usePollEvents } from '../hooks/usePollEvents';
import type { Poll, RealtimeEvent } from '../types/api';
import {
  buildPublicShareUrl,
  formatCountdown,
  formatRelativeTime,
  formatVoteCount,
} from '../utils/format';

export function PollPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const justCreated = Boolean(
    (location.state as { justCreated?: boolean } | null)?.justCreated,
  );

  const [poll, setPoll] = useState<Poll | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [deletedLive, setDeletedLive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedOption, setSelectedOption] = useState('');
  const [submittingVote, setSubmittingVote] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [voteSuccess, setVoteSuccess] = useState(false);

  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | undefined>();
  const [relativeTick, setRelativeTick] = useState(0);
  const [flashOptionId, setFlashOptionId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const [shareOpen, setShareOpen] = useState(false);
  const [livePaused, setLivePaused] = useState(false);
  const lastAnnounceRef = useRef(0);
  const pendingVotesRef = useRef(0);
  const [copiedInline, setCopiedInline] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [ownerBusy, setOwnerBusy] = useState(false);

  const versionRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const fetchSeqRef = useRef(0);
  const justCreatedConsumedRef = useRef(false);

  useDocumentTitle(poll ? poll.question : 'Live poll');

  const fetchPollState = useCallback(async () => {
    if (!id) return;
    const mySeq = ++fetchSeqRef.current;
    try {
      const data = await pollsApi.getPoll(id);
      if (mySeq !== fetchSeqRef.current) return;
      setPoll(data);
      versionRef.current = Math.max(versionRef.current, data.version);
      setLastUpdatedAt(data.updated_at);
      setNotFound(false);
      setError(null);
    } catch (err) {
      if (mySeq !== fetchSeqRef.current) return;
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
        setNotFound(true);
      } else {
        setError(
          err instanceof ApiError ? err.message : 'Could not load this poll.',
        );
      }
    } finally {
      if (mySeq === fetchSeqRef.current) setLoading(false);
    }
  }, [id]);

  // Consume the just-created navigation state exactly once (survives neither
  // reload nor remount) and never auto-open Share for draft polls.
  useEffect(() => {
    if (!justCreated || justCreatedConsumedRef.current || !poll) return;
    justCreatedConsumedRef.current = true;
    if (poll.status !== 'draft') setShareOpen(true);
    navigate(location.pathname, { replace: true, state: {} });
  }, [justCreated, poll, navigate, location.pathname]);

  useEffect(() => {
    setLoading(true);
    setNotFound(false);
    setDeletedLive(false);
    setPoll(null);
    setSelectedOption('');
    setVoteError(null);
    setVoteSuccess(false);
    versionRef.current = 0;
    void fetchPollState();
  }, [fetchPollState]);

  // Periodically refresh relative timestamp & closing countdown labels.
  useEffect(() => {
    const interval = window.setInterval(() => {
      setRelativeTick((t) => t + 1);
    }, 10000);
    return () => window.clearInterval(interval);
  }, []);

  // Automatically close the UI at the exact moment expires_at passes.
  // Re-arms if the browser timer fires early due to the ~24.8-day clamp.
  useEffect(() => {
    if (!poll || poll.status !== 'open' || !poll.expires_at) return;
    const expiresAt = poll.expires_at;
    let timer = 0;
    let alive = true;
    const schedule = () => {
      const msLeft = new Date(expiresAt).getTime() - Date.now();
      if (msLeft <= 0) {
        void fetchPollState();
        return;
      }
      timer = window.setTimeout(() => {
        if (!alive) return;
        if (new Date(expiresAt).getTime() - Date.now() <= 150) {
          void fetchPollState();
        } else {
          schedule();
        }
      }, Math.min(msLeft + 150, 2_147_483_647));
    };
    schedule();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [poll?.id, poll?.status, poll?.expires_at, fetchPollState]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleRealtimeEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type === 'poll_deleted') {
        setDeletedLive(true);
        return;
      }

      if (event.type === 'poll_updated') {
        void fetchPollState();
        return;
      }

      if (event.version < versionRef.current && event.type === 'vote_updated') {
        return;
      }
      versionRef.current = Math.max(versionRef.current, event.version);
      setLastUpdatedAt(event.updated_at || new Date().toISOString());

      let shouldRefetch = false;
      setPoll((prev) => {
        if (!prev) return prev;

        // If client already unlocked results (e.g., voted) but stream sent redacted event,
        // trigger a quick authoritative resync.
        if (
          event.results_hidden &&
          (prev.has_voted || prev.is_owner || prev.show_results_before_vote)
        ) {
          shouldRefetch = true;
        }

        const nextStatus = event.status ?? prev.status;
        const resultsHidden = Boolean(
          event.results_hidden && nextStatus !== 'closed' && !prev.is_owner && !prev.has_voted,
        );

        const nextOptions =
          !resultsHidden && event.counts
            ? prev.options.map((opt) => ({
                ...opt,
                count: event.counts?.[opt.id] ?? opt.count,
              }))
            : prev.options;

        return {
          ...prev,
          status: nextStatus,
          total_votes: event.total_votes,
          version: event.version,
          results_hidden: resultsHidden,
          options: nextOptions,
          expires_at: event.expires_at ?? prev.expires_at,
          updated_at: event.updated_at || prev.updated_at,
        };
      });

      if (shouldRefetch) {
        void fetchPollState();
      }

      if (event.type === 'vote_updated') {
        // Throttle live-region announcements: during a vote surge, summarize
        // periodically instead of announcing every single vote.
        const nowMs = Date.now();
        if (nowMs - lastAnnounceRef.current >= 8000) {
          const pending = pendingVotesRef.current;
          pendingVotesRef.current = 0;
          lastAnnounceRef.current = nowMs;
          setAnnouncement(
            event.results_hidden
              ? pending > 0
                ? `${pending + 1} new votes received.`
                : 'A new vote was received.'
              : pending > 0
                ? `${pending + 1} new votes received. Total votes: ${event.total_votes}.`
                : `New vote received. Total votes: ${event.total_votes}.`,
          );
        } else {
          pendingVotesRef.current += 1;
        }
        if (event.last_option_id) {
          setFlashOptionId(event.last_option_id);
          if (flashTimerRef.current !== null) {
            window.clearTimeout(flashTimerRef.current);
          }
          flashTimerRef.current = window.setTimeout(() => {
            setFlashOptionId(null);
          }, 950);
        }
      } else if (event.type === 'poll_closed') {
        setAnnouncement('This poll is now closed. Final results are shown.');
        void fetchPollState();
      }
    },
    [fetchPollState],
  );

  const connectionState = usePollEvents({
    pollId: id,
    enabled: Boolean(poll && !deletedLive && !notFound && !livePaused),
    onEvent: handleRealtimeEvent,
    onResync: fetchPollState,
  });

  const handleVote = async () => {
    if (!poll || !selectedOption || submittingVote) return;
    setVoteError(null);
    setSubmittingVote(true);
    try {
      const updated = await pollsApi.castVote(poll.id, selectedOption);
      versionRef.current = Math.max(versionRef.current, updated.version);
      setPoll(updated);
      setLastUpdatedAt(updated.updated_at);
      setVoteSuccess(true);
      setAnnouncement(
        `Your vote was recorded. Total votes: ${updated.total_votes}.`,
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setVoteError(err.message);
        if (err.code === 'ALREADY_VOTED' || err.code === 'POLL_CLOSED') {
          void fetchPollState();
        }
      } else {
        setVoteError('Could not record your vote. Please try again.');
      }
    } finally {
      setSubmittingVote(false);
    }
  };

  const shareUrl = poll ? buildPublicShareUrl(poll.id, poll.share_url) : '';

  const handleCopyInline = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedInline(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedInline(false), 2000);
    } catch {
      setShareOpen(true);
    }
  };

  const handleOwnerToggleClose = async () => {
    if (!poll) return;
    setOwnerBusy(true);
    setError(null);
    try {
      const updated =
        poll.status === 'open'
          ? await pollsApi.closePoll(poll.id)
          : await pollsApi.updatePoll(poll.id, { status: 'open' });
      setPoll(updated);
      versionRef.current = Math.max(versionRef.current, updated.version);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not update poll status.',
      );
    } finally {
      setOwnerBusy(false);
    }
  };

  const handleOwnerDelete = async () => {
    if (!poll) return;
    setOwnerBusy(true);
    try {
      await pollsApi.deletePoll(poll.id);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Could not delete poll.',
      );
      setOwnerBusy(false);
    }
  };

  if (loading) {
    return (
      <Layout narrow>
        <div aria-busy="true">
          <span role="status" className="sr-only">
            Loading live poll…
          </span>
          <div aria-hidden="true" className="rounded-xl border border-[#D8D5C9] bg-white p-6 shadow-soft sm:p-8">
            <div className="h-3 w-24 animate-pulse rounded bg-[#E3E1D5]" />
            <div className="mt-4 h-8 w-3/4 animate-pulse rounded bg-[#E3E1D5]" />
            <div className="mt-6 space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-lg bg-[#E3E1D5]" />
              ))}
            </div>
            <div className="mt-6 h-12 animate-pulse rounded-lg bg-[#E3E1D5]" />
          </div>
        </div>
      </Layout>
    );
  }

  if (deletedLive) {
    return (
      <Layout narrow>
        <div className="rounded-lg border border-[#D8D5C9] bg-white p-8 text-center shadow-soft">
          <h1 className="font-display text-2xl font-bold text-[#171717]">
            This poll was removed
          </h1>
          <p className="mt-2 text-sm text-[#44403C]">
            The poll owner deleted this poll while you were viewing it.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex rounded-md bg-[#171717] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2A2A]"
          >
            Back to PulsePoll
          </Link>
        </div>
      </Layout>
    );
  }

  if (!poll && error) {
    return (
      <Layout narrow>
        <div className="rounded-lg border border-[#D8D5C9] bg-white p-8 text-center shadow-soft">
          <p className="text-xs font-semibold text-[#44403C]">
            Failed to load
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold text-[#171717]">
            We couldn&apos;t load this poll
          </h1>
          <p className="mt-2 text-sm text-[#44403C]">{error}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                void fetchPollState();
              }}
              className="inline-flex rounded-md bg-[#171717] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2A2A]"
            >
              Retry
            </button>
            <Link
              to="/"
              className="inline-flex rounded-md border border-[#D8D5C9] bg-white px-5 py-2.5 text-sm font-semibold text-[#171717] transition hover:bg-[#EEEEE9]"
            >
              Go home
            </Link>
          </div>
        </div>
      </Layout>
    );
  }

  if (notFound || !poll) {
    return (
      <Layout narrow>
        <div className="rounded-lg border border-[#D8D5C9] bg-white p-8 text-center shadow-soft">
          <p className="text-xs font-semibold text-[#44403C]">
            404 · Not found
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold text-[#171717]">
            We couldn&apos;t find this poll
          </h1>
          <p className="mt-2 text-sm text-[#44403C]">
            The link may be incorrect, expired, or the poll may still be a private draft.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex rounded-md bg-[#171717] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2A2A]"
          >
            Go home
          </Link>
        </div>
      </Layout>
    );
  }

  // Use relativeTick so countdown/relative timestamps update gently.
  void relativeTick;
  const countdown =
    poll.status === 'open' ? formatCountdown(poll.expires_at) : null;
  const canVote = poll.status === 'open' && !poll.has_voted;
  const showResultsPanel = !poll.results_hidden;

  return (
    <Layout narrow>
      {/* Screen-reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Top status & owner controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <PollStatusBadge status={poll.status} />
          <ConnectionBadge state={connectionState} />
          {countdown ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#D8D5C9] bg-white px-2.5 py-0.5 text-xs font-medium text-[#44403C]">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {countdown}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setLivePaused((v) => !v)}
            aria-pressed={livePaused}
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[#D8D5C9] bg-white px-2.5 py-1 text-xs font-medium text-[#44403C] transition hover:border-[#171717] hover:text-[#171717] sm:min-h-0"
          >
            {livePaused ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {livePaused ? 'Resume live' : 'Pause live'}
          </button>
        </div>

        {poll.is_owner ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2A2A2A]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              Share
            </button>
            <Link
              to={`/polls/${poll.id}/edit`}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D8D5C9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#44403C] transition hover:bg-[#EEEEE9] hover:text-[#171717]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </Link>
            <button
              type="button"
              disabled={ownerBusy}
              onClick={handleOwnerToggleClose}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D8D5C9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#44403C] transition hover:bg-[#EEEEE9] hover:text-[#171717] disabled:opacity-50"
            >
              {poll.status === 'open' ? (
                <>
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Close
                </>
              ) : (
                <>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {poll.status === 'draft' ? 'Publish' : 'Reopen'}
                </>
              )}
            </button>
            <button
              type="button"
              disabled={ownerBusy}
              onClick={() => setDeleteOpen(true)}
              aria-label="Delete poll"
              className="rounded-lg border border-[#D8D5C9] bg-white p-1.5 text-[#44403C] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
        >
          {error}
        </div>
      ) : null}

      {/* Main poll card */}
      <article className="mt-5 rounded-xl border border-[#D8D5C9] bg-white p-6 shadow-lift sm:p-8">
        <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-balance text-[#171717] sm:text-3xl">
          {poll.question}
        </h1>

        {poll.description ? (
          <p className="mt-3 text-base leading-relaxed text-[#44403C]">
            {poll.description}
          </p>
        ) : null}

        {poll.status === 'draft' ? (
          <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <strong>Draft mode.</strong> Only you can see this poll. Click{' '}
            <span className="font-semibold">Publish</span> above when
            you&apos;re ready to open voting and share the link.
          </div>
        ) : null}

        {poll.status === 'closed' ? (
          <div className="mt-6 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>This poll is closed and no longer accepting votes.</span>
          </div>
        ) : null}

        {voteSuccess ? (
          <div
            role="status"
            className="mt-6 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800"
          >
            <Check className="h-4 w-4 shrink-0 stroke-[3]" aria-hidden="true" />
            Your vote is in! Results below update live as more votes arrive.
          </div>
        ) : null}

        {/* Voting form */}
        {canVote ? (
          <section className="mt-7" aria-label="Cast your vote">
            <fieldset
              disabled={submittingVote}
              aria-label={poll.question}
              className="m-0 min-w-0 space-y-2.5 border-0 p-0"
            >
              {poll.options.map((opt) => {
                const selected = selectedOption === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex cursor-pointer items-center gap-3.5 rounded-lg border px-4 py-3.5 transition focus-within:ring-2 focus-within:ring-[#D92B1F] focus-within:ring-offset-1 ${
                      selected
                        ? 'border-[#171717] bg-red-50/50 ring-2 ring-red-100'
                        : 'border-[#D8D5C9] bg-[#EEEEE9]/50 hover:border-[#A8A294] hover:bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="poll-option"
                      value={opt.id}
                      checked={selected}
                      onChange={() => {
                        setSelectedOption(opt.id);
                        setVoteError(null);
                      }}
                      className="h-4 w-4 shrink-0 accent-[#171717]"
                    />
                    <span className="text-sm font-semibold text-[#171717] sm:text-base">
                      {opt.text}
                    </span>
                  </label>
                );
              })}
            </fieldset>

            {voteError ? (
              <p
                role="alert"
                className="mt-3 text-sm font-medium text-red-600"
              >
                {voteError}
              </p>
            ) : null}

            <button
              type="button"
              onClick={handleVote}
              disabled={!selectedOption || submittingVote}
              className="mt-5 w-full rounded-md bg-[#171717] px-5 py-3.5 max-sm:sticky max-sm:bottom-3 max-sm:z-10 max-sm:shadow-soft text-sm font-semibold text-white shadow-sm transition hover:bg-[#2A2A2A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 disabled:shadow-none"
            >
              {submittingVote ? 'Submitting vote...' : 'Submit vote'}
            </button>
          </section>
        ) : null}

        {/* Results section */}
        <section className="mt-8 border-t border-[#D8D5C9] pt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#44403C]">
              {poll.status === 'closed' ? 'Final results' : 'Live results'}
            </h2>
            <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[#44403C]">
              {!poll.results_hidden ? (
                <span className="font-semibold text-[#171717]">
                  {formatVoteCount(poll.total_votes)}
                </span>
              ) : null}
              {lastUpdatedAt ? (
                <span className="text-[#44403C]">
                  Updated {formatRelativeTime(lastUpdatedAt)}
                </span>
              ) : null}
            </div>
          </div>

          {showResultsPanel ? (
            <>
              <ResultBars
                options={poll.options}
                totalVotes={poll.total_votes}
                votedOptionId={poll.voted_option_id}
                flashOptionId={flashOptionId}
              />
              {poll.total_votes === 0 && poll.status === 'open' ? (
                <p className="mt-3 text-center text-xs text-[#44403C]">
                  Waiting for the first vote — bars will animate here live.
                </p>
              ) : null}
            </>
          ) : (
            <div className="flex flex-col items-center rounded-lg border border-dashed border-[#A8A294] bg-[#EEEEE9]/70 px-6 py-8 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-white text-amber-600 shadow-soft">
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 font-display text-sm font-bold text-[#171717]">
                Results unlock after you vote
              </p>
              <p className="mt-1 text-xs text-[#44403C]">
                The poll creator hid live breakdowns so early votes don&apos;t
                bias the room.
              </p>
            </div>
          )}
        </section>
      </article>

      {/* Compact Share Strip */}
      {poll.status !== 'draft' ? (
        <section className="mt-5 flex flex-col gap-3 rounded-lg border border-[#D8D5C9] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-[#44403C]">
              Share this poll
            </p>
            <p className="truncate font-mono text-xs text-[#171717]">
              {shareUrl}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleCopyInline}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold text-white transition ${
                copiedInline
                  ? 'bg-emerald-600'
                  : 'bg-[#171717] hover:bg-[#2A2A2A]'
              }`}
            >
              {copiedInline ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy link
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              aria-label="Show QR code"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#D8D5C9] bg-white px-3 py-2 text-xs font-semibold text-[#171717] transition hover:bg-[#EEEEE9]"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              QR
            </button>
          </div>
        </section>
      ) : null}

      <ShareModal
        open={shareOpen}
        title={poll.question}
        url={shareUrl}
        onClose={() => setShareOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title="Delete this poll?"
        description={`"${poll.question}" and all ${formatVoteCount(poll.total_votes)} will be permanently removed for everyone.`}
        confirmLabel="Delete poll"
        destructive
        busy={ownerBusy}
        onConfirm={handleOwnerDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </Layout>
  );
}
