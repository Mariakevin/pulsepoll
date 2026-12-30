import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, LogOut, Moon, Plus, Sun } from 'lucide-react';
import { useApiWaking } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { preloadHandlers } from '../utils/preloadRoutes';

export function Layout({
  children,
  narrow = false,
}: {
  children: ReactNode;
  narrow?: boolean;
}) {
  const { user, logout, loading } = useAuth();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    let initial = false;
    try {
      const stored = window.localStorage.getItem('pulsepoll-theme');
      initial = stored
        ? stored === 'dark'
        : window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      initial = false;
    }
    setDark(initial);
    document.documentElement.classList.toggle('dark', initial);
  }, []);

  const toggleDark = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        window.localStorage.setItem('pulsepoll-theme', next ? 'dark' : 'light');
      } catch {
        // storage unavailable (private mode) — toggle still applies for the session
      }
      return next;
    });
  };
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
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-surface text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-cta btn-press focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-on-cta"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-white/80 shadow-[0_1px_16px_rgba(49,46,129,0.06)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to={user ? '/dashboard' : '/'}
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
          >
            <span className="relative flex h-9 w-9 items-center justify-center rounded-md bg-ink">
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-accent opacity-70" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-ink">
              PulsePoll
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
            <button
              type="button"
              onClick={toggleDark}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={dark}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white p-2 text-body transition hover:border-ink hover:text-ink sm:min-h-0"
            >
              {dark ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {loading ? (
              <div className="h-9 w-28 animate-pulse rounded-lg bg-line/70" />
            ) : user ? (
              <>
                <Link
                  {...preloadHandlers('dashboard')}
                  to="/dashboard"
                  className="hidden rounded-lg px-3 py-2 text-sm font-medium text-body transition hover:bg-black/5 hover:text-ink sm:inline-flex"
                >
                  Dashboard
                </Link>
                <Link
                  {...preloadHandlers('newPoll')}
                  to="/polls/new"
                  className="inline-flex items-center gap-1.5 rounded-md bg-cta btn-press px-3.5 py-2 text-sm font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New poll</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={`Sign out (${user.email})`}
                  aria-label="Log out"
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-3 py-2 text-sm font-medium text-body transition hover:border-line-strong hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  {...preloadHandlers('login')}
                  to="/login"
                  className="rounded-md px-3.5 py-2 text-sm font-medium text-body transition hover:bg-black/5 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
                >
                  Log in
                </Link>
                <Link
                  {...preloadHandlers('signup')}
                  to="/signup"
                  className="inline-flex items-center rounded-md bg-cta btn-press px-4 py-2 text-sm font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2"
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

    </div>
  );
}
