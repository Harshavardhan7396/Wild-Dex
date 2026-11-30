import { useCallback, useEffect, useState } from 'react';

interface MobileKeyboardViewportState {
  isMobile: boolean;
  viewportHeight: number | null;
  viewportOffsetTop: number;
  handleFocusScrollIntoView: (e: React.FocusEvent<HTMLElement>) => void;
}

/**
 * Tracks mobile (< 768px) visualViewport dimensions so full-screen sheets and
 * modals shrink cleanly above the on-screen keyboard and scroll focused inputs into view.
 */
export function useMobileKeyboardViewport(
  isOpen: boolean
): MobileKeyboardViewportState {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [viewportOffsetTop, setViewportOffsetTop] = useState<number>(0);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setViewportHeight(null);
      setViewportOffsetTop(0);
      return;
    }

    const syncViewport = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (!mobile) {
        setViewportHeight(null);
        setViewportOffsetTop(0);
        return;
      }

      const vv = window.visualViewport;
      if (vv) {
        setViewportHeight(Math.round(vv.height));
        setViewportOffsetTop(Math.max(0, Math.round(vv.offsetTop)));
      } else {
        setViewportHeight(window.innerHeight);
        setViewportOffsetTop(0);
      }
    };

    syncViewport();

    window.addEventListener('resize', syncViewport);
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', syncViewport);
      vv.addEventListener('scroll', syncViewport);
    }

    return () => {
      window.removeEventListener('resize', syncViewport);
      if (vv) {
        vv.removeEventListener('resize', syncViewport);
        vv.removeEventListener('scroll', syncViewport);
      }
    };
  }, [isOpen]);

  const handleFocusScrollIntoView = useCallback(
    (e: React.FocusEvent<HTMLElement>) => {
      if (typeof window === 'undefined' || window.innerWidth >= 768) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
      if ((target as HTMLInputElement).type === 'file') return;

      window.setTimeout(() => {
        try {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch {
          // Ignore browsers without smooth scrollIntoView support
        }
      }, 150);
    },
    []
  );

  return {
    isMobile,
    viewportHeight,
    viewportOffsetTop,
    handleFocusScrollIntoView,
  };
}
