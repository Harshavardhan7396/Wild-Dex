import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWhatsNew } from '../../contexts/WhatsNewContext';
import { WHATS_NEW_CONTENT } from '../../data/whatsNew';

function normalizeRoute(route: string): string {
  const trimmed = (route || '/').trim();
  if (trimmed.startsWith('/#/')) {
    return trimmed.slice(2);
  }
  if (trimmed.startsWith('#/')) {
    return trimmed.slice(1);
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export const WhatsNewSheet: React.FC = () => {
  const { isWhatsNewOpen, acknowledgeWhatsNew, dismissWhatsNewLater } = useWhatsNew();
  const navigate = useNavigate();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const navigatingAwayRef = useRef(false);

  useEffect(() => {
    if (!isWhatsNewOpen) return;

    navigatingAwayRef.current = false;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.focus({ preventScroll: true });
    }, 30);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissWhatsNewLater();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (!navigatingAwayRef.current) {
        previousFocusRef.current?.focus?.();
      }
    };
  }, [isWhatsNewOpen, dismissWhatsNewLater]);

  if (!isWhatsNewOpen) return null;

  const handleTryIt = (route: string) => {
    navigatingAwayRef.current = true;
    acknowledgeWhatsNew();
    navigate(normalizeRoute(route));
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6 motion-reduce:transition-none"
      onClick={dismissWhatsNewLater}
    >
      <div
        ref={dialogRef}
        data-whats-new-dialog="true"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        aria-describedby="whats-new-subtitle"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-surface-container-lowest text-on-surface border border-outline-variant/40 shadow-2xl max-h-[88vh] sm:max-h-[84vh] flex flex-col overflow-hidden focus:outline-none motion-reduce:transition-none motion-reduce:animate-none"
      >
        {/* Mobile Sheet Grab Handle */}
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-outline-variant/50" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-6 pt-3 sm:pt-5 pb-3 border-b border-outline-variant/20 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary-container text-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                auto_awesome
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <h2
                id="whats-new-title"
                className="font-headline-sm text-lg sm:text-xl font-bold text-on-surface leading-snug"
              >
                {WHATS_NEW_CONTENT.title}
              </h2>
              <p
                id="whats-new-subtitle"
                className="font-body-sm text-xs text-on-surface-variant"
              >
                New tools to explore nature and share finds.
              </p>
            </div>
          </div>
        </div>

        {/* Feature Items List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-2.5">
          {WHATS_NEW_CONTENT.items.map((item) => (
            <div
              key={`${item.title}-${item.route}`}
              className="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/20 flex items-center gap-3 min-w-0"
            >
              <div className="w-10 h-10 rounded-xl bg-secondary-container/60 text-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {item.icon}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="font-label-md text-sm font-bold text-on-surface leading-snug">
                  {item.title}
                </h3>
                <p className="font-body-sm text-xs text-on-surface-variant leading-relaxed mt-0.5 break-words">
                  {item.text}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleTryIt(item.route)}
                className="px-3 py-1.5 min-h-[36px] rounded-full bg-surface-container-high hover:bg-primary hover:text-on-primary text-primary font-label-sm text-xs font-semibold shrink-0 transition-colors motion-reduce:transition-none whitespace-nowrap"
              >
                Try it
              </button>
            </div>
          ))}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-outline-variant/20 bg-surface-container-lowest flex flex-col sm:flex-row-reverse sm:items-center sm:justify-between gap-2 pb-safe shrink-0">
          <button
            type="button"
            onClick={acknowledgeWhatsNew}
            className="w-full sm:w-auto px-6 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity motion-reduce:transition-none"
          >
            Got it
          </button>

          <button
            type="button"
            onClick={dismissWhatsNewLater}
            className="w-full sm:w-auto px-3 py-2 min-h-[38px] rounded-full text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors motion-reduce:transition-none text-center"
          >
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
};
