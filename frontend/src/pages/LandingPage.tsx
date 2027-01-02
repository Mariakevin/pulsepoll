import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { preloadRoute } from '../utils/preloadRoutes';
import { ArrowRight, BarChart3, Link2, Radio, RotateCcw } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const INITIAL_DEMO = [
  { id: 'go', label: 'Go + Gin API', votes: 42 },
  { id: 'redis', label: 'Redis Pub/Sub streaming', votes: 61 },
  { id: 'mongo', label: 'MongoDB persistence', votes: 29 },
];

function extractPollId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const directMatch = trimmed.match(/^[a-fA-F0-9]{24}$/);
  if (directMatch) return directMatch[0].toLowerCase();
  const pathMatch = trimmed.match(/\/polls\/([a-fA-F0-9]{24})(?:[/?#]|$)/);
  if (pathMatch) return pathMatch[1].toLowerCase();
  return null;
}

export function LandingPage() {
  useDocumentTitle('Live Polling, Instantly');
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [demoOptions, setDemoOptions] = useState(INITIAL_DEMO);
  const [picked, setPicked] = useState<string | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const totalDemo = demoOptions.reduce((sum, item) => sum + item.votes, 0);

  const handleDemoVote = (id: string) => {
    if (picked) return;
    setPicked(id);
    setDemoOptions((prev) =>
      prev.map((opt) =>
        opt.id === id ? { ...opt, votes: opt.votes + 1 } : opt,
      ),
    );
  };

  const resetDemo = () => {
    setPicked(null);
    setDemoOptions(INITIAL_DEMO);
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const pollId = extractPollId(joinInput);
    if (!pollId) {
      setJoinError('Paste a full poll link or 24-character poll ID.');
      return;
    }
    setJoinError(null);
    navigate(`/polls/${pollId}`);
  };

  return (
    <Layout>
      {/* Hero */}
      <section className="grid items-center gap-10 py-6 lg:grid-cols-12 lg:gap-12 lg:py-12">
        <div className="lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Real-time results with zero page refresh
          </div>

          <h1 className="mt-5 font-display text-[clamp(2.75rem,7vw,5.25rem)] font-extrabold leading-[0.98] tracking-tight text-balance text-ink">
            Ask the room.
            <br />
            Watch the answer{' '}
            <span>arrive live.</span>
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-body sm:text-lg">
            Create a poll in seconds, share a link or QR code, and let everyone
            watching see every vote land instantaneously — backed by atomic Redis
            counters and durable MongoDB records.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              onMouseEnter={() => {
                preloadRoute('newPoll');
                preloadRoute('signup');
              }}
              onFocus={() => {
                preloadRoute('newPoll');
                preloadRoute('signup');
              }}
              to={user ? '/polls/new' : '/signup'}
              className="inline-flex items-center gap-2 rounded-md bg-cta btn-press px-5 py-3 text-sm font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
            >
              {authLoading ? 'Create a live poll' : user ? 'Create a live poll' : 'Start free — create a poll'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              onMouseEnter={() => {
                preloadRoute('dashboard');
                preloadRoute('login');
              }}
              onFocus={() => {
                preloadRoute('dashboard');
                preloadRoute('login');
              }}
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center rounded-md border border-line-strong bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-ink hover:bg-surface"
            >
              {user ? 'Open dashboard' : 'Log in'}
            </Link>
          </div>

          {/* Quick join by link or poll ID */}
          <form
            onSubmit={handleJoinSubmit}
            className="mt-6 max-w-md"
            noValidate
          >
            <label
              htmlFor="join-poll-input"
              className="block text-xs font-semibold text-body"
            >
              Already have a poll link?
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                id="join-poll-input"
                type="text"
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value);
                  if (joinError) setJoinError(null);
                }}
                placeholder="Paste poll URL or 24-char ID"
                className="min-w-0 flex-1 rounded-md border border-line-strong bg-white px-3.5 py-2.5 font-mono text-xs text-ink placeholder-body shadow-soft focus:border-ink focus:outline-none focus:ring-2 focus:ring-red-100"
              />
              <button
                type="submit"
                className="shrink-0 rounded-md bg-cta btn-press px-4 py-2.5 text-xs font-semibold text-on-cta transition hover:bg-ink-soft"
              >
                Join poll
              </button>
            </div>
            {joinError ? (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                {joinError}
              </p>
            ) : null}
          </form>
        </div>

        {/* Interactive local UI preview card */}
        <div className="lg:col-span-5">
          <div className="relative overflow-hidden rounded-xl border-2 border-ink bg-white p-6 shadow-lift">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-body">
                Sample poll · UI preview
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                Local demo
              </span>
            </div>

            <h2 className="mt-3 font-display text-lg font-bold text-ink">
              What makes a live poll feel truly instant?
            </h2>
            <p className="mt-1 text-xs text-body">
              {picked
                ? 'Simulated vote recorded (one vote per session, just like real polls).'
                : 'Pick one option to preview the animated result bars.'}
            </p>

            <div className="mt-5 space-y-2.5">
              {demoOptions.map((opt) => {
                const pct =
                  totalDemo > 0 ? Math.round((opt.votes / totalDemo) * 100) : 0;
                const isSelected = picked === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={picked !== null}
                    onClick={() => handleDemoVote(opt.id)}
                    className={`group relative w-full overflow-hidden rounded-md border px-3.5 py-3 text-left transition disabled:cursor-default ${
                      isSelected
                        ? 'border-ink ring-1 ring-red-100'
                        : 'border-line hover:border-ink disabled:hover:border-line'
                    }`}
                  >
                    <span
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                        isSelected ? 'bg-ink/10' : 'bg-slate-900/[0.04]'
                      }`}
                      style={{ width: `${pct}%` }}
                      aria-hidden="true"
                    />
                    <span className="relative flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">
                        {opt.label}
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-body">
                        {pct}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-body">
              <span className="font-mono tabular-nums">
                {totalDemo} sample votes
              </span>
              {picked ? (
                <button
                  type="button"
                  onClick={resetDemo}
                  className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-2 underline-offset-4 hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset preview
                </button>
              ) : (
                <span>Free account to vote — one vote each</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mt-8 border-t border-line pt-12">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-lg border border-line bg-white p-6 shadow-soft transition">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-red-50 text-ink underline decoration-2 underline-offset-4">
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-ink">
              1. Create your poll
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-body">
              Add a question, 2 to 6 options, an optional closing date, and
              choose whether results stay hidden until after someone votes.
            </p>
          </div>

          <div className="rounded-lg border border-line bg-white p-6 shadow-soft transition">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-ink">
              2. Share a link or QR code
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-body">
              Every poll gets a clean public link and built-in QR code. Voters
              don&apos;t need an account to cast their vote.
            </p>
          </div>

          <div className="rounded-lg border border-line bg-white p-6 shadow-soft transition">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-amber-50 text-amber-600">
              <Radio className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-ink">
              3. Watch votes stream live
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-body">
              Redis Lua scripts increment counts atomically and broadcast over
              Pub/Sub to every open Server-Sent Events stream instantly.
            </p>
          </div>
        </div>
      </section>

      {/* Closing CTA (stack strip kept slim for technical reviewers) */}
      <section className="mt-10 overflow-hidden rounded-xl border border-[#171717] bg-[#171717] p-6 text-white sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              Your next question, live in seconds.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-300">
              Create a poll, share the link or QR code, and watch every vote
              land. No app to install — your audience votes with a free account,
              one vote each.
            </p>
            <Link
              onMouseEnter={() => {
                preloadRoute('newPoll');
                preloadRoute('signup');
              }}
              onFocus={() => {
                preloadRoute('newPoll');
                preloadRoute('signup');
              }}
              to={user ? '/polls/new' : '/signup'}
              className="btn-press mt-5 inline-flex items-center gap-2 rounded-md bg-accent px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#b42318] focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#171717]"
            >
              {user ? 'Create a live poll' : 'Start free — create a poll'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-2.5">
            {['React + Vite', 'Go + Gin', 'MongoDB', 'Redis Pub/Sub'].map(
              (item) => (
                <div
                  key={item}
                  className="rounded-md border border-white/10 bg-white/5 px-4 py-2.5 text-center text-xs font-medium text-neutral-200"
                >
                  {item}
                </div>
              ),
            )}
          </div>
        </div>
      </section>
    </Layout>
  );
}
