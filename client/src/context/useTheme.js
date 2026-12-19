import { useContext } from 'react';
import ThemeContext from './ThemeContext';

export { ThemeContext };

const FALLBACK_THEME = {
  theme: 'dark',
  isDark: true,
  isLight: false,
  setTheme: () => {},
  toggleTheme: () => {},
};

/**
 * useTheme
 * Returns the active visual theme ('light' | 'dark') and theme controls.
 * Falls back safely to dark defaults if rendered standalone in tests.
 */
export const useTheme = () => {
  const context = useContext(ThemeContext);
  return context || FALLBACK_THEME;
};
