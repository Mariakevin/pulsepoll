import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Spinner } from './components/Spinner';
import { AuthProvider } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';

// Route-level code splitting (bundle-dynamic-imports): only the landing page
// ships in the initial chunk; every other route loads on demand.
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const SignupPage = lazy(() => import('./pages/SignupPage').then((m) => ({ default: m.SignupPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const CreatePollPage = lazy(() => import('./pages/CreatePollPage').then((m) => ({ default: m.CreatePollPage })));
const EditPollPage = lazy(() => import('./pages/EditPollPage').then((m) => ({ default: m.EditPollPage })));
const PollPage = lazy(() => import('./pages/PollPage').then((m) => ({ default: m.PollPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <Spinner label="Loading page…" />
    </div>
  );
}

function protectedElement(element: React.ReactNode) {
  return (
    <ProtectedRoute>
      <Suspense fallback={<PageFallback />}>{element}</Suspense>
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/dashboard" element={protectedElement(<DashboardPage />)} />
            <Route path="/polls/new" element={protectedElement(<CreatePollPage />)} />
            <Route path="/polls/:id/edit" element={protectedElement(<EditPollPage />)} />
            <Route path="/polls/:id" element={<PollPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
