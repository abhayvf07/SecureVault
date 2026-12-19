import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../context/useTheme';

/**
 * ThemeToggle
 * Accessible theme switcher button using Sun/Moon icons.
 */
const ThemeToggle = ({ className = '', showLabel = false }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const nextLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-secondary/70 hover:bg-surface-hover text-ink-secondary hover:text-ink transition-colors duration-150 ${
        showLabel ? 'h-9 px-3 text-xs font-medium' : 'w-9 h-9'
      } ${className}`}
      aria-label={nextLabel}
      aria-pressed={isDark}
      title={nextLabel}
      id="theme-toggle-btn"
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-primary-600 shrink-0" aria-hidden="true" />
      )}
      {showLabel && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
};

export default ThemeToggle;
