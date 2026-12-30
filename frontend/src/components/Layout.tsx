import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, LogOut, Plus } from 'lucide-react';
import { useApiWaking } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function Layout({
  children,
  narrow = false,
}: {
  children: ReactNode;
  narrow?: boolean;
}) {
  const { user, logout, loading } = useAuth();
  const apiWaking = useApiWaking();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      navigate('/');
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#F5F3FF] text-[#312E81]">
      {/* Soft ambient gradient washes */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[420px] bg-gradient-to-b from-indigo-100/70 via-violet-50/40 to-transparent" />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-[#E0E7FF] bg-white/80 shadow-[0_1px_16px_rgba(49,46,129,0.06)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to={user ? '/dashboard' : '/'}
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
          >
            <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lift">
              <span className="h-2.5 w-2.5 rounded-full bg-white" />
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-white opacity-60" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight">
              <span className="text-[#312E81]">Pulse</span>
              <span className="bg-gradient-to-r from-indigo-600 to-violet-500 bg-clip-text text-transparent">Poll</span>
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
            {loading ? (
              <div className="h-9 w-28 animate-pulse rounded-lg bg-[#E0E7FF]/70" />
            ) : user ? (
              <>
                <Link
                  to="/dashboard"
                  className="hidden rounded-lg px-3 py-2 text-sm font-medium text-[#475569] transition hover:bg-black/5 hover:text-[#312E81] sm:inline-flex"
                >
                  Dashboard
                </Link>
                <Link
                  to="/polls/new"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New poll</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={`Sign out (${user.email})`}
                  aria-label="Log out"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E7FF] bg-white px-3 py-2 text-sm font-medium text-[#475569] transition hover:border-[#C7D2FE] hover:text-[#312E81] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl px-3.5 py-2 text-sm font-medium text-[#475569] transition hover:bg-black/5 hover:text-[#312E81] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex items-center rounded-xl bg-[#312E81] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#4338CA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#312E81] focus-visible:ring-offset-2"
                >
                  Get started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {apiWaking ? (
        <div
          role="status"
          aria-live="polite"
          className="relative z-20 border-b border-amber-200 bg-amber-50/95 px-4 py-2 text-center text-xs font-medium text-amber-900"
        >
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" aria-hidden="true" />
            Waking up the API server — free-tier hosting can take ~30 seconds after inactivity.
          </span>
        </div>
      ) : null}

      <main
        id="main-content"
        tabIndex={-1}
        className={`relative z-10 mx-auto w-full flex-1 px-4 py-8 sm:px-6 sm:py-10 ${
          narrow ? 'max-w-3xl' : 'max-w-6xl'
        }`}
      >
        {children}
      </main>

      <footer className="relative z-10 border-t border-[#E0E7FF] bg-white/70 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-[#475569] sm:flex-row sm:px-6">
          <p>PulsePoll — Real-time polling powered by React, Go (Gin), MongoDB &amp; Redis.</p>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#475569]">
            Live via SSE + Redis Pub/Sub
          </p>
        </div>
      </footer>
    </div>
  );
}
