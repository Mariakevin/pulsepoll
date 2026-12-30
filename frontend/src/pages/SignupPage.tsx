import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Layout } from '../components/Layout';
import { ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function SignupPage() {
  useDocumentTitle('Create account');
  const { signup } = useAuth();
  const navigate = useNavigate();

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
      navigate('/dashboard', { replace: true });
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
            <span className="relative flex h-12 w-12 items-center justify-center rounded-lg bg-[#171717]">
              <span className="h-3 w-3 rounded-full bg-[#D92B1F]" />
              <span className="absolute h-3 w-3 animate-ping rounded-full bg-[#D92B1F] opacity-70" />
            </span>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#171717]">
            Create your account
          </h1>
          <p className="mt-2 text-sm text-[#44403C]">
            Launch shareable polls and see audience votes in real time.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 space-y-5 rounded-lg border border-[#D8D5C9] bg-white p-6 shadow-lift sm:p-8"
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
              className="text-sm font-semibold text-[#171717]"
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
              className="mt-1.5 w-full rounded-md border border-[#D8D5C9] bg-[#E3E1D5] px-3.5 py-2.5 text-sm text-[#171717] placeholder-[#44403C] focus:border-[#171717] focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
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
              className="text-sm font-semibold text-[#171717]"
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
              className="mt-1.5 w-full rounded-md border border-[#D8D5C9] bg-[#E3E1D5] px-3.5 py-2.5 text-sm text-[#171717] placeholder-[#44403C] focus:border-[#171717] focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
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
              className="text-sm font-semibold text-[#171717]"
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
                className="w-full rounded-md border border-[#D8D5C9] bg-[#E3E1D5] px-3.5 py-2.5 pr-10 text-sm text-[#171717] placeholder-[#44403C] focus:border-[#171717] focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-100"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#44403C] hover:text-[#171717]"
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
            className="w-full rounded-md bg-[#171717] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2A2A2A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D92B1F] focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>

          <p className="text-center text-sm text-[#44403C]">
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-semibold text-[#B42318] hover:text-[#B42318]"
            >
              Log in
            </Link>
          </p>
        </form>
      </div>
    </Layout>
  );
}
