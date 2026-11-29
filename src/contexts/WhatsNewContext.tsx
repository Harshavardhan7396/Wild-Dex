import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useTour } from './TourContext';
import { WHATS_NEW_VERSION } from '../data/whatsNew';
import {
  getLocalTourVersion,
  getLocalWhatsNewSeen,
  saveUserWhatsNewSeen,
} from '../services/userPrivateService';

function isExcludedWhatsNewRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/login') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/admin')
  );
}

function hasAnyOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll('[aria-modal="true"], [role="dialog"]');
  for (const el of Array.from(dialogs)) {
    if (el.getAttribute('data-whats-new-dialog') === 'true') continue;
    const style = window.getComputedStyle(el);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      return true;
    }
  }
  return false;
}

interface WhatsNewContextValue {
  isWhatsNewOpen: boolean;
  isManualOpen: boolean;
  openWhatsNewManual: () => void;
  acknowledgeWhatsNew: () => void;
  dismissWhatsNewLater: () => void;
}

const WhatsNewContext = createContext<WhatsNewContextValue | undefined>(undefined);

export const WhatsNewProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { currentUser, userProfile, loading: authLoading, applyLocalProfileUpdate } =
    useAuth();
  const { isTourOpen } = useTour();
  const location = useLocation();

  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  const sessionDismissedRef = useRef(false);

  // Reset per-session dismissal when signed-in user changes
  useEffect(() => {
    sessionDismissedRef.current = false;
  }, [currentUser?.id]);

  // Never keep What's new open if the guided tour starts
  useEffect(() => {
    if (isTourOpen && isWhatsNewOpen) {
      setIsWhatsNewOpen(false);
    }
  }, [isTourOpen, isWhatsNewOpen]);

  // Auto-open ~2 seconds after app loads if tour finished (tour_version >= 1) and whats_new_seen < WHATS_NEW_VERSION
  useEffect(() => {
    if (authLoading) return;
    if (isTourOpen || isWhatsNewOpen) return;
    if (sessionDismissedRef.current) return;
    if (!currentUser || !userProfile) return;
    if (!userProfile.username?.trim() || !userProfile.onboardingCompleted) return;
    if (isExcludedWhatsNewRoute(location.pathname)) return;

    const effectiveTourVersion = Math.max(
      userProfile.tourVersion ?? 0,
      getLocalTourVersion(currentUser.id)
    );
    if (effectiveTourVersion < 1) {
      return;
    }

    const effectiveWhatsNewSeen = Math.max(
      userProfile.whatsNewSeen ?? 0,
      getLocalWhatsNewSeen(currentUser.id)
    );
    if (effectiveWhatsNewSeen >= WHATS_NEW_VERSION) {
      return;
    }

    let cancelled = false;
    let retryTimer: number | null = null;

    const tryOpen = () => {
      if (cancelled) return;
      if (isTourOpen || sessionDismissedRef.current) return;
      if (isExcludedWhatsNewRoute(location.pathname)) return;

      if (hasAnyOpenDialog()) {
        retryTimer = window.setTimeout(tryOpen, 1000);
        return;
      }

      setIsManualOpen(false);
      setIsWhatsNewOpen(true);
    };

    const initialTimer = window.setTimeout(tryOpen, 2000);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [
    authLoading,
    currentUser?.id,
    userProfile?.username,
    userProfile?.onboardingCompleted,
    userProfile?.tourVersion,
    userProfile?.whatsNewSeen,
    location.pathname,
    isTourOpen,
    isWhatsNewOpen,
  ]);

  const openWhatsNewManual = useCallback(() => {
    setIsManualOpen(true);
    setIsWhatsNewOpen(true);
  }, []);

  const acknowledgeWhatsNew = useCallback(() => {
    setIsWhatsNewOpen(false);
    sessionDismissedRef.current = true;

    if (!isManualOpen && currentUser?.id) {
      applyLocalProfileUpdate({ whatsNewSeen: WHATS_NEW_VERSION });
      void saveUserWhatsNewSeen(currentUser.id, WHATS_NEW_VERSION);
    }
  }, [isManualOpen, currentUser?.id, applyLocalProfileUpdate]);

  const dismissWhatsNewLater = useCallback(() => {
    setIsWhatsNewOpen(false);
    sessionDismissedRef.current = true;
  }, []);

  return (
    <WhatsNewContext.Provider
      value={{
        isWhatsNewOpen,
        isManualOpen,
        openWhatsNewManual,
        acknowledgeWhatsNew,
        dismissWhatsNewLater,
      }}
    >
      {children}
    </WhatsNewContext.Provider>
  );
};

export const useWhatsNew = (): WhatsNewContextValue => {
  const ctx = useContext(WhatsNewContext);
  if (!ctx) {
    throw new Error('useWhatsNew must be used within a WhatsNewProvider');
  }
  return ctx;
};
