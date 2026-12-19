import { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Shield,
  LogOut,
  Activity,
  LayoutDashboard,
  Crown,
  Menu,
  X,
  KeyRound,
  ChevronDown,
  Search,
} from 'lucide-react';
import ChangePasswordModal from './ChangePasswordModal';
import ThemeToggle from './ThemeToggle';

/**
 * Navbar
 * Compact sticky navigation header with logo, route navigation,
 * file search, theme toggle, user dropdown, and responsive mobile drawer.
 */
const Navbar = ({ searchQuery = '', onSearchChange, showSearch = true }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const userMenuRef = useRef(null);

  const handleLogout = async () => {
    setUserMenuOpen(false);
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  useEffect(() => {
    const handleClick = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const navItems = [
    { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/activity', label: 'Activity', icon: Activity },
    ...(user?.role === 'admin' ? [{ path: '/admin', label: 'Admin', icon: Crown }] : []),
  ];

  const userInitials = (user?.name || user?.email || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  return (
    <>
      <nav
        id="app-navbar"
        aria-label="Primary navigation"
        className="sticky top-0 z-40 bg-navbar border-b border-border px-4 sm:px-6 py-2.5 transition-colors duration-150"
      >
        <div className="flex items-center justify-between gap-3">
          {/* Left: Mobile hamburger + Brand + Desktop Nav */}
          <div className="flex items-center gap-2 sm:gap-5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="btn-icon md:hidden shrink-0"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              id="mobile-menu-btn"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <Link
              to="/dashboard"
              className="flex items-center gap-2.5 shrink-0 rounded-lg focus-visible:outline-2"
            >
              <div className="w-9 h-9 rounded-xl bg-primary-600 flex items-center justify-center shadow-sm">
                <Shield className="w-5 h-5 text-white" aria-hidden="true" />
              </div>
              <span className="text-lg font-bold tracking-tight text-ink hidden sm:inline">
                <span className="text-accent">Secure</span>Vault
              </span>
            </Link>

            {/* Desktop & Tablet Nav Links */}
            <div className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = location.pathname === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => navigate(item.path)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                      isActive
                        ? 'bg-accent-soft text-accent border border-accent-border'
                        : 'text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent'
                    }`}
                  >
                    <item.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center: File Search (Desktop/Tablet) */}
          {showSearch ? (
            <div className="hidden sm:block flex-1 max-w-md lg:max-w-lg mx-2">
              <div className="relative">
                <Search
                  className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder="Search files..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange?.(e.target.value)}
                  className="input-field pl-9 pr-8 py-2 text-sm"
                  id="search-input"
                  aria-label="Search files"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange?.('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 btn-ghost p-1"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1" />
          )}

          {/* Right: Theme Toggle + User Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />

            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 p-1 pr-2 rounded-xl border border-transparent hover:border-border hover:bg-surface-hover transition-colors duration-150"
                id="user-menu-btn"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
              >
                <div className="w-8 h-8 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                  {userInitials}
                </div>
                <span className="text-sm font-medium text-ink hidden lg:block max-w-[140px] truncate">
                  {user?.name}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-ink-muted hidden sm:block transition-transform duration-150 ${
                    userMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  aria-label="User account actions"
                  className="absolute right-0 mt-2 w-60 rounded-xl border border-border bg-surface p-2 animate-scale-in origin-top-right z-50"
                  style={{ boxShadow: 'var(--shadow-lg)' }}
                >
                  <div className="px-3 py-2.5 border-b border-border mb-1.5">
                    <p className="text-sm font-semibold text-ink truncate">{user?.name}</p>
                    <p className="text-xs text-ink-muted truncate">{user?.email}</p>
                    {user?.role === 'admin' && (
                      <span className="badge-primary mt-2 text-[11px]">
                        <Crown className="w-3 h-3" aria-hidden="true" /> Administrator
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setShowChangePassword(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors duration-150"
                    id="change-password-menu-btn"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Change Password
                  </button>

                  <div className="border-t border-border my-1.5" role="separator" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-status-danger hover:bg-red-500/10 transition-colors duration-150"
                    id="logout-btn"
                  >
                    <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Log Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Search Bar */}
        {showSearch && (
          <div className="mt-2.5 sm:hidden">
            <div className="relative">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Search files..."
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                className="input-field pl-9 pr-8 py-2 text-sm"
                aria-label="Search files"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange?.('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 btn-ghost p-1"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div
            className="absolute inset-0 modal-backdrop animate-fade-in"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            className="absolute top-0 left-0 w-72 max-w-[85vw] h-full bg-navbar border-r border-border p-4 flex flex-col animate-slide-right"
            style={{ boxShadow: 'var(--shadow-lg)' }}
          >
            <div className="flex items-center justify-between mb-5 pb-4 border-b border-border">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary-600 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-white" aria-hidden="true" />
                </div>
                <span className="text-lg font-bold text-ink">
                  <span className="text-accent">Secure</span>Vault
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="btn-icon"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="space-y-1 flex-1" aria-label="Mobile pages">
              {navItems.map((item) => {
                const isActive = location.pathname === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      navigate(item.path);
                      setMobileMenuOpen(false);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-accent-soft text-accent border border-accent-border'
                        : 'text-ink-secondary hover:bg-surface-hover hover:text-ink border border-transparent'
                    }`}
                  >
                    <item.icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pt-4 mt-4 border-t border-border space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-medium text-ink-muted">Appearance</span>
                <ThemeToggle showLabel />
              </div>

              <div className="surface-secondary p-3 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-primary-600 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                  {userInitials}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">{user?.name}</p>
                  <p className="text-xs text-ink-muted truncate">{user?.email}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowChangePassword(true);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors"
              >
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                Change Password
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-status-danger hover:bg-red-500/10 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      <ChangePasswordModal
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
      />
    </>
  );
};

export default Navbar;
