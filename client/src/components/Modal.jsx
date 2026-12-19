import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Modal
 * Accessible dialog primitive with focus trapping, focus restoration,
 * scroll locking, and Escape/backdrop handling.
 */
const Modal = ({
  isOpen,
  onClose,
  preventClose = false,
  maxWidth = 'max-w-md',
  labelledBy,
  describedBy,
  children,
  className = '',
}) => {
  const panelRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    previousFocusRef.current = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel) {
      const focusable = panel.querySelectorAll(FOCUSABLE_SELECTOR);
      const target = focusable[0] || panel;
      if (typeof target?.focus === 'function') {
        target.focus();
      }
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (!preventClose) {
          e.stopPropagation();
          onClose?.();
        }
        return;
      }

      if (e.key === 'Tab' && panel) {
        const focusable = Array.from(panel.querySelectorAll(FOCUSABLE_SELECTOR));
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first || !panel.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, preventClose, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop animate-fade-in overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventClose) {
          onClose?.();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`surface-card w-full ${maxWidth} max-h-[90vh] flex flex-col animate-scale-in focus:outline-none ${className}`}
        style={{ boxShadow: 'var(--shadow-lg)' }}
      >
        {children}
      </div>
    </div>
  );
};

export default Modal;
