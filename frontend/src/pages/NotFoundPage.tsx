import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Layout narrow>
      <div className="py-16 text-center">
        <p className="text-xs font-semibold tracking-widest text-body">
          Error 404
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-ink">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-body">
          The page you are looking for doesn&apos;t exist or has moved.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-md bg-cta btn-press px-5 py-2.5 text-sm font-semibold text-on-cta transition hover:bg-ink-soft"
        >
          Return home
        </Link>
      </div>
    </Layout>
  );
}
