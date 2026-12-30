import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <Layout narrow>
      <div className="py-16 text-center">
        <p className="text-xs font-semibold tracking-widest text-[#44403C]">
          Error 404
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold text-[#171717]">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-[#44403C]">
          The page you are looking for doesn&apos;t exist or has moved.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-md bg-[#171717] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2A2A]"
        >
          Return home
        </Link>
      </div>
    </Layout>
  );
}
