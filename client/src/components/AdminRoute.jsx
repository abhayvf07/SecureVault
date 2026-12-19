import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { Loader2, Shield } from 'lucide-react';

/**
 * AdminRoute
 * Wraps routes that require administrator privileges.
 */
const AdminRoute = ({ children }) => {
  const { user, isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas px-4">
        <div className="surface-card px-6 py-5 flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center">
            <Shield className="w-5 h-5 text-accent" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-2 text-ink-secondary text-sm">
            <Loader2 className="w-4 h-4 text-accent animate-spin" aria-hidden="true" />
            <span>Loading...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

export default AdminRoute;
