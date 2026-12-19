import { useState, useId } from 'react';
import { X, Lock, Eye, EyeOff, Loader2, KeyRound, Check, Circle } from 'lucide-react';
import toast from 'react-hot-toast';
import { authAPI, setApiToken } from '../services/api';
import Modal from './Modal';

/**
 * ChangePasswordModal
 * Accessible modal for updating the user's password with strength guidance.
 */
const ChangePasswordModal = ({ isOpen, onClose }) => {
  const titleId = useId();
  const [form, setForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleClose = () => {
    if (loading) return;
    setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    onClose?.();
  };

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (form.newPassword !== form.confirmPassword) {
      toast.error('New passwords do not match', { id: 'pwd-mismatch' });
      return;
    }

    setLoading(true);
    try {
      const res = await authAPI.changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });

      const newToken = res.data.data?.token;
      if (newToken) {
        setApiToken(newToken);
      }

      toast.success('Password changed successfully!', { id: 'pwd-changed' });
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      onClose?.();
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.response?.data?.errors?.[0]?.message ||
        'Failed to change password';
      toast.error(message, { id: 'pwd-error' });
    } finally {
      setLoading(false);
    }
  };

  const passwordChecks = [
    { test: form.newPassword.length >= 8, label: '8+ characters' },
    { test: /[A-Z]/.test(form.newPassword), label: 'Uppercase letter' },
    { test: /[a-z]/.test(form.newPassword), label: 'Lowercase letter' },
    { test: /[0-9]/.test(form.newPassword), label: 'Number' },
    { test: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(form.newPassword), label: 'Special character' },
  ];

  const passwordsMatch = !form.confirmPassword || form.newPassword === form.confirmPassword;
  const allValid =
    passwordChecks.every((c) => c.test) &&
    form.newPassword === form.confirmPassword &&
    Boolean(form.currentPassword);

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      preventClose={loading}
      maxWidth="max-w-md"
      labelledBy={titleId}
      className="p-6 overflow-y-auto"
    >
      <div className="flex items-center justify-between mb-5 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4 text-accent" aria-hidden="true" />
          </div>
          <div>
            <h3 id={titleId} className="text-base font-semibold text-ink">
              Change Password
            </h3>
            <p className="text-xs text-ink-muted">Update your account credentials</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={loading}
          className="btn-icon shrink-0"
          aria-label="Close change password dialog"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="current-password-input" className="flex items-center gap-2 text-sm font-medium text-ink-secondary mb-1.5">
            <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            Current Password
          </label>
          <div className="relative">
            <input
              type={showCurrent ? 'text' : 'password'}
              name="currentPassword"
              value={form.currentPassword}
              onChange={handleChange}
              placeholder="Enter current password"
              className="input-field pr-10"
              required
              autoComplete="current-password"
              id="current-password-input"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 btn-ghost p-1.5"
              aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="new-password-input" className="flex items-center gap-2 text-sm font-medium text-ink-secondary mb-1.5">
            <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            New Password
          </label>
          <div className="relative">
            <input
              type={showNew ? 'text' : 'password'}
              name="newPassword"
              value={form.newPassword}
              onChange={handleChange}
              placeholder="Enter new password"
              className="input-field pr-10"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              id="new-password-input"
            />
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 btn-ghost p-1.5"
              aria-label={showNew ? 'Hide new password' : 'Show new password'}
            >
              {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {form.newPassword.length > 0 && (
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 p-2.5 rounded-lg bg-surface-secondary border border-border-subtle animate-slide-down">
              {passwordChecks.map(({ test, label }) => (
                <p
                  key={label}
                  className={`text-xs flex items-center gap-1.5 transition-colors duration-150 ${
                    test ? 'text-status-success font-medium' : 'text-ink-muted'
                  }`}
                >
                  {test ? (
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
                  )}
                  {label}
                </p>
              ))}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="confirm-password-input" className="flex items-center gap-2 text-sm font-medium text-ink-secondary mb-1.5">
            <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            Confirm New Password
          </label>
          <div className="relative">
            <input
              type={showConfirm ? 'text' : 'password'}
              name="confirmPassword"
              value={form.confirmPassword}
              onChange={handleChange}
              placeholder="Re-enter new password"
              className={`input-field pr-10 ${!passwordsMatch ? 'border-status-danger' : ''}`}
              required
              autoComplete="new-password"
              aria-invalid={!passwordsMatch}
              id="confirm-password-input"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 btn-ghost p-1.5"
              aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
            >
              {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {!passwordsMatch && (
            <p className="text-xs text-status-danger mt-1.5" role="alert">
              Passwords do not match
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={handleClose} disabled={loading} className="btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading || !allValid}
            className="btn-primary"
            id="change-password-btn"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Updating...
              </>
            ) : (
              'Update Password'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default ChangePasswordModal;
