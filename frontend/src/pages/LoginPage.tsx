import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Layout } from '../components/Layout';
import { ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function LoginPage() {
  useDocumentTitle('Log in');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFields({});

    if (!email.trim() || !password) {
      setFields({
        ...(!email.trim() ? { email: 'Enter your email address.' } : {}),
        ...(!password ? { password: 'Enter your password.' } : {}),
      });
      setError('Please fix the highlighted fields below.');
      document.getElementById(!email.trim() ? 'login-email' : 'login-password')?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields) setFields(err.fields);
        setError(err.message);
      } else {
        setError('Could not sign in. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Layout narrow>
      <div className="mx-auto max-w-md py-6">
        <div className="text-center">
          <div aria-hidden="true" className="mb-5 flex justify-center">
            <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lift">
              <span className="h-3 w-3 rounded-full bg-white" />
              <span className="absolute h-3 w-3 animate-ping rounded-full bg-white opacity-60" />
            </span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#312E81]">
            Welcome back
          </h1>
          <p className="mt-2 text-sm text-[#475569]">
            Log in to create polls and monitor live results.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 space-y-5 rounded-2xl border border-[#E0E7FF] bg-white p-6 shadow-lift sm:p-8"
        >
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="login-email"
              className="text-sm font-semibold text-[#312E81]"
            >
              Email
            </label>
            <input
              id="login-email"
              aria-invalid={Boolean(fields.email)}
              aria-describedby={fields.email ? 'login-email-error' : undefined}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fields.email) setFields((prev) => ({ ...prev, email: '' }));
              }}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-3.5 py-2.5 text-sm text-[#312E81] placeholder-[#475569] focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
            {fields.email ? (
              <p id="login-email-error" className="mt-1 text-xs font-medium text-red-600">
                {fields.email}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="text-sm font-semibold text-[#312E81]"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="login-password"
                aria-invalid={Boolean(fields.password)}
                aria-describedby={fields.password ? 'login-password-error' : undefined}
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fields.password) setFields((prev) => ({ ...prev, password: '' }));
                }}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-[#E0E7FF] bg-[#EEF2FF] px-3.5 py-2.5 pr-10 text-sm text-[#312E81] placeholder-[#475569] focus:border-indigo-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#475569] hover:text-[#312E81]"
              >
                {showPw ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fields.password ? (
              <p id="login-password-error" className="mt-1 text-xs font-medium text-red-600">
                {fields.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {submitting ? 'Logging in...' : 'Log in'}
          </button>

          <p className="text-center text-sm text-[#475569]">
            Don&apos;t have an account?{' '}
            <Link
              to="/signup"
              className="font-semibold text-indigo-700 hover:text-indigo-800"
            >
              Sign up
            </Link>
          </p>
        </form>
      </div>
    </Layout>
  );
}
