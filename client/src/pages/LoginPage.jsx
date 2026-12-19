import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import {
  Shield,
  Eye,
  EyeOff,
  ArrowRight,
  Loader2,
  FolderKanban,
  Share2,
  Activity,
  Check,
  Circle,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import ThemeToggle from '../components/ThemeToggle';
import BackgroundPattern from '../components/BackgroundPattern';

/**
 * LoginPage
 * Two-column SaaS authentication entry point supporting Sign In and Create Account.
 */
const LoginPage = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
  });

  const { login, register } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => {
    setFormError('');
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setFormError('');

    try {
      if (isLogin) {
        await login(form.email, form.password);
        toast.success('Welcome back!', { id: 'auth-welcome' });
      } else {
        await register(form.name, form.email, form.password);
        toast.success('Account created successfully!', { id: 'auth-welcome' });
      }
      navigate('/dashboard');
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.response?.data?.errors?.[0]?.message ||
        'Something went wrong';
      setFormError(message);
      toast.error(message, { id: 'auth-error' });
    } finally {
      setLoading(false);
    }
  };

  const toggleMode = () => {
    setIsLogin((prev) => !prev);
    setForm({ name: '', email: '', password: '' });
    setFormError('');
    setShowPassword(false);
  };

  const passwordRules = [
    { test: form.password.length >= 8, label: '8+ characters' },
    { test: /[A-Z]/.test(form.password), label: 'Uppercase letter' },
    { test: /[a-z]/.test(form.password), label: 'Lowercase letter' },
    { test: /[0-9]/.test(form.password), label: 'Number' },
    { test: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(form.password), label: 'Special character' },
  ];

  const capabilities = [
    {
      icon: FolderKanban,
      title: 'Structured file & folder organization',
      desc: 'Upload, preview, sort, filter, rename, copy, and move files across folders.',
    },
    {
      icon: Share2,
      title: 'Configurable sharing links',
      desc: 'Add optional link passwords, expiry durations, download limits, and instant revocation.',
    },
    {
      icon: Activity,
      title: 'Activity logs & storage visibility',
      desc: 'Monitor account actions and track real-time storage quota usage.',
    },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink relative flex flex-col overflow-x-hidden">
      <BackgroundPattern variant="auth" />

      {/* Top utility header */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-primary-600 flex items-center justify-center shadow-sm">
            <Shield className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <span className="text-lg font-bold tracking-tight text-ink">
            <span className="text-accent">Secure</span>Vault
          </span>
        </div>
        <ThemeToggle showLabel />
      </header>

      {/* Main content */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-12 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Branding & Capabilities Column */}
          <section className="lg:col-span-6 hidden lg:flex flex-col space-y-6 pr-4">
            <div className="inline-flex items-center gap-2 w-fit px-3 py-1 rounded-full bg-accent-soft border border-accent-border text-accent text-xs font-medium">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              Cloud File Storage & Sharing
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl xl:text-4xl font-bold tracking-tight text-ink leading-tight">
                Your files. Organized, accessible and protected.
              </h1>
              <p className="text-base text-ink-secondary leading-relaxed max-w-lg">
                Store, organize and share your files with configurable access controls.
              </p>
            </div>

            <div className="space-y-3.5 pt-2">
              {capabilities.map((item) => (
                <div
                  key={item.title}
                  className="surface-card p-4 flex items-start gap-3.5"
                >
                  <div className="w-9 h-9 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center shrink-0 mt-0.5">
                    <item.icon className="w-4 h-4 text-accent" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-ink">{item.title}</h2>
                    <p className="text-xs text-ink-secondary mt-0.5 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Right Form Card */}
          <section className="lg:col-span-6 w-full max-w-md mx-auto">
            <div className="surface-card p-6 sm:p-8 animate-scale-in" style={{ boxShadow: 'var(--shadow-lg)' }}>
              <div className="mb-6">
                <h2 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink">
                  {isLogin ? 'Welcome back' : 'Create account'}
                </h2>
                <p className="text-sm text-ink-secondary mt-1.5">
                  {isLogin
                    ? 'Sign in to access your files and shared links.'
                    : 'Register an account to start organizing your files.'}
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-status-danger text-sm"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="break-words">{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {!isLogin && (
                  <div className="animate-slide-down">
                    <label htmlFor="name-input" className="block text-sm font-medium text-ink-secondary mb-1.5">
                      Full name
                    </label>
                    <input
                      type="text"
                      name="name"
                      value={form.name}
                      onChange={handleChange}
                      placeholder="Your full name"
                      className="input-field"
                      required={!isLogin}
                      autoComplete="name"
                      id="name-input"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="email-input" className="block text-sm font-medium text-ink-secondary mb-1.5">
                    Email address
                  </label>
                  <input
                    type="email"
                    name="email"
                    value={form.email}
                    onChange={handleChange}
                    placeholder="you@example.com"
                    className="input-field"
                    required
                    autoComplete="email"
                    id="email-input"
                  />
                </div>

                <div>
                  <label htmlFor="password-input" className="block text-sm font-medium text-ink-secondary mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      value={form.password}
                      onChange={handleChange}
                      placeholder={isLogin ? 'Enter your password' : 'Create a strong password'}
                      className="input-field pr-11"
                      required
                      minLength={8}
                      maxLength={72}
                      autoComplete={isLogin ? 'current-password' : 'new-password'}
                      id="password-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 btn-ghost p-1.5"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {!isLogin && (
                    <div className="mt-2.5 p-3 rounded-xl bg-surface-secondary border border-border-subtle">
                      <p className="text-xs font-medium text-ink-secondary mb-2">
                        Password requirements (8–72 characters):
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {passwordRules.map(({ test, label }) => {
                          const activeCheck = form.password.length > 0 && test;
                          return (
                            <p
                              key={label}
                              className={`text-xs flex items-center gap-1.5 transition-colors duration-150 ${
                                activeCheck ? 'text-status-success font-medium' : 'text-ink-muted'
                              }`}
                            >
                              {activeCheck ? (
                                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              ) : (
                                <Circle className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
                              )}
                              {label}
                            </p>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full h-11 text-sm font-semibold mt-2"
                  id="submit-btn"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      {isLogin ? 'Signing in...' : 'Creating account...'}
                    </>
                  ) : (
                    <>
                      {isLogin ? 'Sign in' : 'Create account'}
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-border text-center">
                <p className="text-sm text-ink-secondary">
                  {isLogin ? "Don't have an account?" : 'Already have an account?'}
                  <button
                    type="button"
                    onClick={toggleMode}
                    className="text-accent hover:underline font-semibold ml-1.5 cursor-pointer"
                    id="toggle-auth-btn"
                  >
                    {isLogin ? 'Sign up' : 'Sign in'}
                  </button>
                </p>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default LoginPage;
