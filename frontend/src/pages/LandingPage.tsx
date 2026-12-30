import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Link2, Radio, ShieldCheck } from 'lucide-react';
import { Layout } from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const INITIAL_DEMO = [
  { id: 'go', label: 'Go + Gin API', votes: 42 },
  { id: 'redis', label: 'Redis Pub/Sub streaming', votes: 61 },
  { id: 'mongo', label: 'MongoDB persistence', votes: 29 },
];

export function LandingPage() {
  useDocumentTitle('Live Polling, Instantly');
  const { user } = useAuth();
  const [demoOptions, setDemoOptions] = useState(INITIAL_DEMO);
  const [picked, setPicked] = useState<string | null>(null);

  const totalDemo = demoOptions.reduce((sum, item) => sum + item.votes, 0);

  const handleDemoVote = (id: string) => {
    setPicked(id);
    setDemoOptions((prev) =>
      prev.map((opt) =>
        opt.id === id ? { ...opt, votes: opt.votes + 1 } : opt,
      ),
    );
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

          <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-[#14181F] sm:text-5xl lg:text-6xl">
            Ask the room.
            <br />
            Watch the answer{' '}
            <span className="text-blue-600">arrive live.</span>
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-[#5A6270] sm:text-lg">
            Create a poll in seconds, share a link or QR code, and let everyone
            watching see every vote land instantaneously — backed by atomic Redis
            counters and durable MongoDB records.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to={user ? '/polls/new' : '/signup'}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              {user ? 'Create a live poll' : 'Start free — create a poll'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center rounded-xl border border-[#DED9CF] bg-white px-5 py-3 text-sm font-semibold text-[#14181F] transition hover:border-[#C9C2B6] hover:bg-[#FDFCFA]"
            >
              {user ? 'Open dashboard' : 'Log in'}
            </Link>
          </div>
        </div>

        {/* Interactive live preview card */}
        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-[#E6E2DA] bg-white p-6 shadow-xl shadow-slate-900/[0.04]">
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8A92A0]">
                Interactive preview
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>

            <h2 className="mt-3 font-display text-lg font-bold text-[#14181F]">
              What makes a live poll feel truly instant?
            </h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              Click any option below to simulate a live vote.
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
                    onClick={() => handleDemoVote(opt.id)}
                    className={`group relative w-full overflow-hidden rounded-xl border px-3.5 py-3 text-left transition ${
                      isSelected
                        ? 'border-blue-400 ring-1 ring-blue-100'
                        : 'border-[#E6E2DA] hover:border-blue-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${
                        isSelected ? 'bg-blue-500/12' : 'bg-slate-900/[0.04]'
                      }`}
                      style={{ width: `${pct}%` }}
                      aria-hidden="true"
                    />
                    <span className="relative flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#14181F]">
                        {opt.label}
                      </span>
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#5A6270]">
                        {pct}%
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#F0EDE7] pt-3 text-xs text-[#6B7280]">
              <span className="font-mono tabular-nums">
                {totalDemo} total votes
              </span>
              {picked ? (
                <span className="font-medium text-emerald-700">
                  Vote counted · try another
                </span>
              ) : (
                <span>Tap an option to test</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mt-8 border-t border-[#E6E2DA] pt-12">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-[#E6E2DA] bg-white p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#14181F]">
              1. Create your poll
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5A6270]">
              Add a question, 2 to 6 options, an optional closing date, and
              choose whether results stay hidden until after someone votes.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E6E2DA] bg-white p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#14181F]">
              2. Share a link or QR code
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5A6270]">
              Every poll gets a clean public link and built-in QR code. Voters
              don&apos;t need an account to cast their vote.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E6E2DA] bg-white p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Radio className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-[#14181F]">
              3. Watch votes stream live
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5A6270]">
              Redis Lua scripts increment counts atomically and broadcast over
              Pub/Sub to every open Server-Sent Events stream instantly.
            </p>
          </div>
        </div>
      </section>

      {/* Architecture highlight */}
      <section className="mt-10 rounded-2xl border border-[#E6E2DA] bg-[#14181F] p-6 text-white sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Built for real concurrency
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight">
              Every layer does real work.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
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
