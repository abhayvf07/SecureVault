import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * ContextMenu
 * Accessible floating context menu with click/keyboard submenu support
 * and viewport boundary clamping.
 */
const ContextMenu = ({ position, items, onClose }) => {
  const containerRef = useRef(null);
  const menuRef = useRef(null);
  const [activeSubmenu, setActiveSubmenu] = useState(null);
  const [submenuPosition, setSubmenuPosition] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let x = position.x;
    let y = position.y;

    if (x + rect.width > vw - 10) x = vw - rect.width - 10;
    if (y + rect.height > vh - 10) y = vh - rect.height - 10;
    x = Math.max(10, x);
    y = Math.max(10, y);

    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
  }, [position]);

  useEffect(() => {
    const firstBtn = menuRef.current?.querySelector('button:not([disabled])');
    if (firstBtn && typeof firstBtn.focus === 'function') {
      firstBtn.focus();
    }
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        onClose();
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (activeSubmenu !== null) {
          setActiveSubmenu(null);
        } else {
          onClose();
        }
      }
    };

    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }, 0);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, activeSubmenu]);

  const handleSubmenuClick = useCallback(
    (index, e) => {
      e.stopPropagation();
      if (activeSubmenu === index) {
        setActiveSubmenu(null);
        return;
      }
      const itemRect = e.currentTarget.getBoundingClientRect();
      setSubmenuPosition({
        x: itemRect.right + 4,
        y: itemRect.top,
      });
      setActiveSubmenu(index);
    },
    [activeSubmenu]
  );

  return (
    <div ref={containerRef}>
      <div
        ref={menuRef}
        role="menu"
        aria-label="File actions"
        className="fixed z-[100] min-w-[210px] py-1.5 rounded-xl border border-border bg-surface text-ink animate-scale-in"
        style={{
          left: position.x,
          top: position.y,
          transformOrigin: 'top left',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {items.map((item, index) => {
          if (item.divider) {
            return <div key={`div-${index}`} role="separator" className="border-t border-border my-1.5" />;
          }

          const hasSubmenu = item.submenu && item.submenu.length > 0;
          const isSubmenuOpen = activeSubmenu === index;
          const Icon = item.icon;

          return (
            <div key={item.label || index} className="relative px-1.5">
              <button
                type="button"
                role="menuitem"
                aria-haspopup={hasSubmenu ? 'menu' : undefined}
                aria-expanded={hasSubmenu ? isSubmenuOpen : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors duration-150 ${
                  item.danger
                    ? 'text-status-danger hover:bg-red-500/10 focus-visible:bg-red-500/10'
                    : isSubmenuOpen
                      ? 'bg-surface-hover text-ink'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink focus-visible:bg-surface-hover focus-visible:text-ink'
                } ${item.disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
                onClick={(e) => {
                  if (item.disabled) return;
                  if (hasSubmenu) {
                    handleSubmenuClick(index, e);
                  } else if (item.onClick) {
                    item.onClick();
                    onClose();
                  }
                }}
                disabled={item.disabled}
              >
                {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                <span className="flex-1 text-left font-medium">{item.label}</span>
                {hasSubmenu && (
                  <ChevronRight
                    className={`w-3.5 h-3.5 text-ink-muted transition-transform duration-150 ${
                      isSubmenuOpen ? 'rotate-90 text-accent' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {activeSubmenu !== null && items[activeSubmenu]?.submenu && (
        <SubmenuPanel
          items={items[activeSubmenu].submenu}
          position={submenuPosition}
          onClose={onClose}
        />
      )}
    </div>
  );
};

const SubmenuPanel = ({ items, position, onClose }) => {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let x = position.x;
    let y = position.y;

    if (x + rect.width > vw - 10) {
      x = Math.max(10, position.x - rect.width - 216);
    }
    if (y + rect.height > vh - 10) {
      y = vh - rect.height - 10;
    }
    y = Math.max(10, y);

    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
  }, [position]);

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Destination folder"
      className="fixed z-[101] min-w-[200px] max-w-[260px] max-h-[280px] overflow-y-auto py-1.5 rounded-xl border border-border bg-surface text-ink animate-fade-in"
      style={{ left: position.x, top: position.y, boxShadow: 'var(--shadow-lg)' }}
    >
      {items.map((item, index) => {
        if (item.divider) {
          return <div key={`subdiv-${index}`} role="separator" className="border-t border-border my-1.5" />;
        }

        const Icon = item.icon;

        return (
          <div key={item.label || index} className="px-1.5">
            <button
              type="button"
              role="menuitem"
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm transition-colors duration-150 cursor-pointer ${
                item.active
                  ? 'text-accent bg-accent-soft font-medium'
                  : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
              }`}
              onClick={() => {
                item.onClick?.();
                onClose();
              }}
            >
              {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
              <span className="flex-1 text-left truncate" title={item.label}>
                {item.label}
              </span>
              {item.active && (
                <span className="text-[11px] font-medium text-accent shrink-0">Current</span>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default ContextMenu;
