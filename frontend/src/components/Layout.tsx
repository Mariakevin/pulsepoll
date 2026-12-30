import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Layout({
  children,
  narrow = false,
}: {
  children: ReactNode;
  narrow?: boolean;
}) {
  const { user, logout, loading } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F7F4] text-[#14181F]">
      <header className="sticky top-0 z-30 border-b border-[#E6E2DA] bg-[#F8F7F4]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            to={user ? '/dashboard' : '/'}
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-[#14181F] text-white shadow-sm">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-emerald-400 opacity-60" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-[#14181F]">
              PulsePoll
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary">
            {loading ? (
              <div className="h-9 w-28 animate-pulse rounded-lg bg-[#E6E2DA]/70" />
            ) : user ? (
              <>
                <Link
                  to="/dashboard"
                  className="hidden rounded-lg px-3 py-2 text-sm font-medium text-[#5A6270] transition hover:bg-black/5 hover:text-[#14181F] sm:inline-flex"
                >
                  Dashboard
                </Link>
                <Link
                  to="/polls/new"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New poll</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={`Sign out (${user.email})`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E2DA] bg-white px-3 py-2 text-sm font-medium text-[#5A6270] transition hover:border-[#D2CCC0] hover:text-[#14181F] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-xl px-3.5 py-2 text-sm font-medium text-[#5A6270] transition hover:bg-black/5 hover:text-[#14181F] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex items-center rounded-xl bg-[#14181F] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#242B36] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14181F] focus-visible:ring-offset-2"
                >
                  Get started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        className={`mx-auto w-full flex-1 px-4 py-8 sm:px-6 sm:py-10 ${
          narrow ? 'max-w-3xl' : 'max-w-6xl'
        }`}
      >
        {children}
      </main>

      <footer className="border-t border-[#E6E2DA] bg-[#F8F7F4]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-[#6B7280] sm:flex-row sm:px-6">
          <p>PulsePoll — Real-time polling powered by React, Go (Gin), MongoDB &amp; Redis.</p>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#8A92A0]">
            Live via SSE + Redis Pub/Sub
          </p>
        </div>
      </footer>
    </div>
  );
}
