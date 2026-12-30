import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Layout narrow>
      <div className="py-16 text-center">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[#64748B]">
          Error 404
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-[#312E81]">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-[#475569]">
          The page you are looking for doesn&apos;t exist or has moved.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
        >
          Return home
        </Link>
      </div>
    </Layout>
  );
}
