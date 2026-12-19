import { useId } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import Modal from './Modal';

/**
 * ConfirmModal
 * Accessible confirmation dialog for destructive or high-impact actions.
 */
const ConfirmModal = ({
  isOpen,
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger', // 'danger' | 'warning'
  onConfirm,
  onCancel,
  loading = false,
}) => {
  const titleId = useId();
  const descId = useId();

  const variantStyles = {
    danger: {
      icon: 'bg-red-500/12 text-status-danger border border-red-500/25',
      button: 'bg-red-600 hover:bg-red-700 text-white border-transparent shadow-sm',
    },
    warning: {
      icon: 'bg-amber-500/12 text-status-warning border border-amber-500/25',
      button: 'bg-amber-600 hover:bg-amber-700 text-white border-transparent shadow-sm',
    },
  };

  const styles = variantStyles[variant] || variantStyles.danger;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      preventClose={loading}
      maxWidth="max-w-sm"
      labelledBy={titleId}
      describedBy={message ? descId : undefined}
      className="p-6"
    >
      <div className="flex items-start gap-3.5">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${styles.icon}`}>
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 id={titleId} className="text-base font-semibold text-ink">
            {title}
          </h3>
          {message && (
            <p id={descId} className="text-sm text-ink-secondary mt-1.5 leading-relaxed break-words">
              {message}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="btn-icon -mt-1 -mr-1 shrink-0"
          aria-label="Close dialog"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-2.5 mt-6">
        <button
          type="button"
          onClick={onCancel}
          className="btn-secondary"
          disabled={loading}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`inline-flex items-center justify-center gap-2 h-10 px-4 rounded-[10px] text-sm font-medium border transition-colors duration-150 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${styles.button}`}
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              Processing...
            </>
          ) : (
            confirmLabel
          )}
        </button>
      </div>
    </Modal>
  );
};

export default ConfirmModal;
