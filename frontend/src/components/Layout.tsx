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
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#EEEEE9] text-[#171717]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[#171717] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-[#D8D5C9] bg-white/80 shadow-[0_1px_16px_rgba(49,46,129,0.06)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to={user ? '/dashboard' : '/'}
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2"
          >
            <span className="relative flex h-9 w-9 items-center justify-center rounded-md bg-[#171717]">
              <span className="h-2.5 w-2.5 rounded-full bg-[#D92B1F]" />
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-[#D92B1F] opacity-70" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-[#171717]">
              PulsePoll
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
            {loading ? (
              <div className="h-9 w-28 animate-pulse rounded-lg bg-[#D8D5C9]/70" />
            ) : user ? (
              <>
                <Link
                  to="/dashboard"
                  className="hidden rounded-lg px-3 py-2 text-sm font-medium text-[#44403C] transition hover:bg-black/5 hover:text-[#171717] sm:inline-flex"
                >
                  Dashboard
                </Link>
                <Link
                  to="/polls/new"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2A2A2A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New poll</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={`Sign out (${user.email})`}
                  aria-label="Log out"
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#D8D5C9] bg-white px-3 py-2 text-sm font-medium text-[#44403C] transition hover:border-[#A8A294] hover:text-[#171717] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-md px-3.5 py-2 text-sm font-medium text-[#44403C] transition hover:bg-black/5 hover:text-[#171717] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex items-center rounded-md bg-[#171717] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2A2A2A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-2"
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

      <footer className="relative z-10 border-t border-[#D8D5C9] bg-white/70 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-[#44403C] sm:flex-row sm:px-6">
          <p>PulsePoll — Real-time polling powered by React, Go (Gin), MongoDB &amp; Redis.</p>
          <p className="text-[11px] text-[#44403C]">
            Live via SSE + Redis Pub/Sub
          </p>
        </div>
      </footer>
    </div>
  );
}
