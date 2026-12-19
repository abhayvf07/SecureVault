import { BrowserRouter as Router, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import toast, { Toaster, resolveValue } from 'react-hot-toast';
import { CheckCircle2, AlertCircle, Info, Loader2, X } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import ProtectedRoute from './components/ProtectedRoute';
import AdminRoute from './components/AdminRoute';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ActivityPage from './pages/ActivityPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import SharedFilePage from './pages/SharedFilePage';

const LogoutRedirector = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const handleLogout = () => navigate('/login');
    window.addEventListener('sv_logout', handleLogout);
    return () => window.removeEventListener('sv_logout', handleLogout);
  }, [navigate]);

  return null;
};

const getToastMeta = (type) => {
  switch (type) {
    case 'success':
      return {
        Icon: CheckCircle2,
        accentClass: 'bg-emerald-500',
        iconClass: 'text-status-success',
        role: 'status',
      };
    case 'error':
      return {
        Icon: AlertCircle,
        accentClass: 'bg-red-500',
        iconClass: 'text-status-danger',
        role: 'alert',
      };
    case 'loading':
      return {
        Icon: Loader2,
        accentClass: 'bg-primary-500',
        iconClass: 'text-accent animate-spin',
        role: 'status',
      };
    default:
      return {
        Icon: Info,
        accentClass: 'bg-blue-500',
        iconClass: 'text-status-info',
        role: 'status',
      };
  }
};

/**
 * NotificationToaster
 * Positions toast notifications at top-left, dynamically offset below sticky navbar
 * when present so logo and navigation remain unobstructed across all screen sizes.
 */
const NotificationToaster = () => {
  const location = useLocation();
  const [navbarHeight, setNavbarHeight] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const updateHeight = () => {
      const nav = document.getElementById('app-navbar');
      if (!nav) {
        setNavbarHeight(0);
        return;
      }
      const rect = nav.getBoundingClientRect();
      setNavbarHeight(Math.ceil(rect.height));
    };

    updateHeight();

    const nav = document.getElementById('app-navbar');
    let observer;
    if (nav && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateHeight);
      observer.observe(nav);
    }

    window.addEventListener('resize', updateHeight);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, [location.pathname]);

  const topOffset = navbarHeight > 0
    ? `${navbarHeight + 12}px`
    : 'max(14px, env(safe-area-inset-top, 14px))';

  return (
    <Toaster
      position="top-left"
      gutter={10}
      containerStyle={{
        top: topOffset,
        left: 'max(14px, env(safe-area-inset-left, 14px))',
        right: 'max(14px, env(safe-area-inset-right, 14px))',
        zIndex: 70,
      }}
      toastOptions={{
        duration: 3500,
      }}
    >
      {(t) => {
        const meta = getToastMeta(t.type);
        const { Icon } = meta;

        return (
          <div
            role={meta.role}
            aria-live={t.type === 'error' ? 'assertive' : 'polite'}
            className={`relative overflow-hidden flex items-start gap-2.5 w-full max-w-[min(24rem,calc(100vw-28px))] rounded-xl border border-border bg-surface text-ink px-3.5 py-3 pr-2.5 transition-all duration-150 ${
              t.visible ? 'animate-toast-in opacity-100' : 'opacity-0 -translate-x-2'
            }`}
            style={{ boxShadow: 'var(--shadow-lg)' }}
          >
            <span
              aria-hidden="true"
              className={`absolute left-0 top-0 bottom-0 w-1 ${meta.accentClass}`}
            />
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
            <div className="flex-1 min-w-0 text-sm leading-snug break-words">
              {resolveValue(t.message, t)}
            </div>
            {t.type !== 'loading' && (
              <button
                type="button"
                onClick={() => toast.dismiss(t.id)}
                className="btn-ghost p-1 -mt-0.5 shrink-0 rounded-md"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        );
      }}
    </Toaster>
  );
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <NotificationToaster />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/activity"
              element={
                <ProtectedRoute>
                  <ActivityPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminDashboardPage />
                </AdminRoute>
              }
            />
            <Route path="/shared/:token" element={<SharedFilePage />} />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          <LogoutRedirector />
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
