import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, Link2, Radio, RotateCcw, ShieldCheck } from 'lucide-react';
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
  const { user } = useAuth();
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

          <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-[#312E81] sm:text-5xl lg:text-6xl">
            Ask the room.
            <br />
            Watch the answer{' '}
            <span className="bg-gradient-to-r from-indigo-600 via-violet-500 to-indigo-500 bg-clip-text text-transparent">arrive live.</span>
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
            Create a poll in seconds, share a link or QR code, and let everyone
            watching see every vote land instantaneously — backed by atomic Redis
            counters and durable MongoDB records.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to={user ? '/polls/new' : '/signup'}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
            >
              {user ? 'Create a live poll' : 'Start free — create a poll'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center rounded-xl border border-[#C7D2FE] bg-white px-5 py-3 text-sm font-semibold text-[#312E81] transition hover:border-indigo-400 hover:bg-[#FFFFFF]"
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
              className="block text-xs font-semibold uppercase tracking-wider text-[#475569]"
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
                className="min-w-0 flex-1 rounded-xl border border-[#C7D2FE] bg-white px-3.5 py-2.5 font-mono text-xs text-[#312E81] placeholder-[#475569] shadow-soft focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-[#312E81] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#4338CA]"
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
          <div className="relative overflow-hidden rounded-3xl border border-[#E0E7FF] bg-white p-6 shadow-lift">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-400" />
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                Sample poll · UI preview
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                Local demo
              </span>
            </div>

            <h2 className="mt-3 font-display text-lg font-bold text-[#312E81]">
              What makes a live poll feel truly instant?
            </h2>
            <p className="mt-1 text-xs text-[#475569]">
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
                    className={`group relative w-full overflow-hidden rounded-xl border px-3.5 py-3 text-left transition disabled:cursor-default ${
                      isSelected
                        ? 'border-indigo-400 ring-1 ring-indigo-100'
                        : 'border-[#E0E7FF] hover:border-indigo-300 disabled:hover:border-[#E0E7FF]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                        isSelected ? 'bg-indigo-500/12' : 'bg-slate-900/[0.04]'
                      }`}
                      style={{ width: `${pct}%` }}
                      aria-hidden="true"
                    />
                    <span className="relative flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#312E81]">
                        {opt.label}
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#475569]">
                        {pct}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#E0E7FF] pt-3 text-xs text-[#475569]">
              <span className="font-mono tabular-nums">
                {totalDemo} sample votes
              </span>
              {picked ? (
                <button
                  type="button"
                  onClick={resetDemo}
                  className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:text-indigo-900"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset preview
                </button>
              ) : (
                <span>No account needed to vote</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mt-8 border-t border-[#E0E7FF] pt-12">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-[#E0E7FF] bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#312E81]">
              1. Create your poll
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
              Add a question, 2 to 6 options, an optional closing date, and
              choose whether results stay hidden until after someone votes.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E0E7FF] bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#312E81]">
              2. Share a link or QR code
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
              Every poll gets a clean public link and built-in QR code. Voters
              don&apos;t need an account to cast their vote.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E0E7FF] bg-white p-6 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Radio className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#312E81]">
              3. Watch votes stream live
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
              Redis Lua scripts increment counts atomically and broadcast over
              Pub/Sub to every open Server-Sent Events stream instantly.
            </p>
          </div>
        </div>
      </section>

      {/* Architecture highlight */}
      <section className="mt-10 overflow-hidden rounded-3xl border border-indigo-900 bg-gradient-to-br from-indigo-900 via-indigo-800 to-violet-900 p-6 text-white shadow-lift sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Built for real concurrency
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white">
              Every layer does real work.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-indigo-100/90">
              MongoDB enforces durable unique votes per voter identity, Redis
              handles atomic Lua counts, duplicate fast-paths, rate limits, and
              Pub/Sub fan-out, and Go&apos;s Gin server validates every request.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
            {['React + Vite', 'Go + Gin', 'MongoDB', 'Redis Pub/Sub'].map(
              (item) => (
                <div
                  key={item}
                  className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-center font-mono text-xs font-medium text-slate-100"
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
