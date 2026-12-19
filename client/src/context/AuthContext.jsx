import { createContext, useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { authAPI, setApiToken, setTokenUpdater } from '../services/api';

/**
 * Auth Context
 * Manages authentication state across the app.
 * - Access token stored in React memory only (never localStorage/sessionStorage)
 * - Refresh token stored in httpOnly cookie
 * - Session version ref prevents logout/login from racing with in-flight restoration
 */

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const sessionGenerationRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const generation = sessionGenerationRef.current;

    const verifySession = async () => {
      try {
        const refreshRes = await authAPI.refresh();
        if (cancelled || sessionGenerationRef.current !== generation) return;

        const refreshedToken = refreshRes.data.data.token;
        setToken(refreshedToken);
        setApiToken(refreshedToken);

        const meRes = await authAPI.getMe();
        if (cancelled || sessionGenerationRef.current !== generation) return;

        setUser(meRes.data.data.user);
      } catch {
        if (cancelled || sessionGenerationRef.current !== generation) return;
        setUser(null);
        setToken(null);
        setApiToken(null);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    verifySession();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setTokenUpdater(setToken);
    return () => setTokenUpdater(null);
  }, []);

  useEffect(() => {
    const handleLogoutEvent = () => {
      sessionGenerationRef.current += 1;
      setUser(null);
      setToken(null);
      setApiToken(null);
    };

    window.addEventListener('sv_logout', handleLogoutEvent);
    return () => {
      window.removeEventListener('sv_logout', handleLogoutEvent);
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await authAPI.login({ email, password });
    const { user: userData, token: newToken } = res.data.data;

    sessionGenerationRef.current += 1;
    setUser(userData);
    setToken(newToken);
    setApiToken(newToken);

    return res.data;
  }, []);

  const register = useCallback(async (name, email, password) => {
    const res = await authAPI.register({ name, email, password });
    const { user: userData, token: newToken } = res.data.data;

    sessionGenerationRef.current += 1;
    setUser(userData);
    setToken(newToken);
    setApiToken(newToken);

    return res.data;
  }, []);

  const logout = useCallback(async () => {
    sessionGenerationRef.current += 1;
    try {
      await authAPI.logout();
    } catch {
      toast.error('Logout failed. Clearing local session.');
    }
    setUser(null);
    setToken(null);
    setApiToken(null);
  }, []);

  const value = {
    user,
    token,
    loading,
    isAuthenticated: Boolean(user && token),
    login,
    register,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export default AuthContext;
