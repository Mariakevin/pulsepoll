import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Layout } from '../components/Layout';
import { ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function SignupPage() {
  useDocumentTitle('Create account');
  const { signup } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = (location.state as { from?: string } | null)?.from;
  const from =
    rawFrom && rawFrom.startsWith('/') && !rawFrom.startsWith('//')
      ? rawFrom
      : '/dashboard';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const localErrors: Record<string, string> = {};
    if (name.trim().length < 2) {
      localErrors.name = 'Name must be at least 2 characters.';
    }
    if (!email.trim() || !email.includes('@')) {
      localErrors.email = 'Enter a valid email address.';
    }
    if (password.length < 8) {
      localErrors.password = 'Password must be at least 8 characters.';
    }
    if (Object.keys(localErrors).length > 0) {
      setFields(localErrors);
      setError('Please fix the highlighted fields below.');
      const firstInvalid = localErrors.name
        ? 'signup-name'
        : localErrors.email
          ? 'signup-email'
          : 'signup-password';
      document.getElementById(firstInvalid)?.focus();
      return;
    }

    setFields({});
    setSubmitting(true);
    try {
      await signup(name.trim(), email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields) setFields(err.fields);
        setError(err.message);
      } else {
        setError('Could not create account. Please try again.');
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
            <span className="relative flex h-12 w-12 items-center justify-center rounded-lg bg-ink">
              <span className="h-3 w-3 rounded-full bg-accent" />
              <span className="absolute h-3 w-3 animate-ping rounded-full bg-accent opacity-70" />
            </span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">
            Create your account
          </h1>
          <p className="mt-2 text-sm text-body">
            Create polls, cast your vote, and watch results update live.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 space-y-5 rounded-lg border border-line bg-white p-6 shadow-lift sm:p-8"
        >
          {error ? (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
            >
              {error}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="signup-name"
              className="text-sm font-semibold text-ink"
            >
              Full name
            </label>
            <input
              id="signup-name"
              aria-invalid={Boolean(fields.name)}
              aria-describedby={fields.name ? 'signup-name-error' : undefined}
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fields.name) setFields((prev) => ({ ...prev, name: '' }));
              }}
              placeholder="Avery Patel"
              className="mt-1.5 w-full rounded-md border border-line bg-paper-dim px-3.5 py-2.5 text-base text-ink placeholder-body focus:border-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
            />
            {fields.name ? (
              <p id="signup-name-error" className="mt-1 text-xs font-medium text-red-600">
                {fields.name}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="signup-email"
              className="text-sm font-semibold text-ink"
            >
              Email
            </label>
            <input
              id="signup-email"
              aria-invalid={Boolean(fields.email)}
              aria-describedby={fields.email ? 'signup-email-error' : undefined}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fields.email) setFields((prev) => ({ ...prev, email: '' }));
              }}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-md border border-line bg-paper-dim px-3.5 py-2.5 text-base text-ink placeholder-body focus:border-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
            />
            {fields.email ? (
              <p id="signup-email-error" className="mt-1 text-xs font-medium text-red-600">
                {fields.email}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="text-sm font-semibold text-ink"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="signup-password"
              aria-invalid={Boolean(fields.password)}
              aria-describedby={fields.password ? 'signup-password-error' : undefined}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                setPassword(e.target.value);
                if (fields.password) setFields((prev) => ({ ...prev, password: '' }));
              }}
                placeholder="At least 8 characters"
                className="w-full rounded-md border border-line bg-paper-dim px-3.5 py-2.5 pr-10 text-sm text-ink placeholder-body focus:border-ink focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-body hover:text-ink"
              >
                {showPw ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fields.password ? (
              <p id="signup-password-error" className="mt-1 text-xs font-medium text-red-600">
                {fields.password}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-cta btn-press px-4 py-2.5 text-base font-semibold text-on-cta shadow-sm transition hover:bg-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>

          <p className="text-center text-sm text-body">
            Already have an account?{' '}
            <Link
              to="/login"
              state={{ from }}
              className="font-semibold text-ink underline decoration-2 underline-offset-4 hover:text-ink underline decoration-2 underline-offset-4"
            >
              Log in
            </Link>
          </p>
        </form>
      </div>
    </Layout>
  );
}
