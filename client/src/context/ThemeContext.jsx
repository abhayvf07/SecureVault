import { createContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  THEME_STORAGE_KEY,
  getInitialTheme,
  applyThemeToDocument,
} from '../utils/theme';

const ThemeContext = createContext(null);

export const ThemeProvider = ({ children, initialTheme }) => {
  const [theme, setThemeState] = useState(() => initialTheme || getInitialTheme());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
    const handleSystemChange = (event) => {
      try {
        const stored = window.localStorage?.getItem(THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') {
          return;
        }
      } catch {
        // Continue with OS update if storage is inaccessible
      }
      setThemeState(event.matches ? 'light' : 'dark');
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleSystemChange);
      return () => mediaQuery.removeEventListener('change', handleSystemChange);
    }
    return undefined;
  }, []);

  const setTheme = useCallback((nextTheme) => {
    const normalized = nextTheme === 'light' ? 'light' : 'dark';
    setThemeState(normalized);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem(THEME_STORAGE_KEY, normalized);
      }
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        if (typeof window !== 'undefined') {
          window.localStorage?.setItem(THEME_STORAGE_KEY, next);
        }
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      theme,
      isDark: theme === 'dark',
      isLight: theme === 'light',
      setTheme,
      toggleTheme,
    }),
    [theme, setTheme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export default ThemeContext;
