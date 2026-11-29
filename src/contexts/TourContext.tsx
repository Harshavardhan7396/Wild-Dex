import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import {
  CURRENT_TOUR_VERSION,
  getLocalTourVersion,
  saveUserTourVersion,
} from '../services/userPrivateService';
import { WHATS_NEW_VERSION } from '../data/whatsNew';

export type TourMenuMode = 'none' | 'more' | 'drawer';

export interface TourStep {
  id: string;
  title: string;
  description: string;
  targetKey: string | null;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to WildDex',
    description: 'Welcome to WildDex! Let us show you around. It takes 1 minute.',
    targetKey: null,
  },
  {
    id: 'scanner',
    title: 'AI Scanner',
    description:
      'Take or upload a photo of an animal or plant. We tell you what it is.',
    targetKey: 'nav-scan',
  },
  {
    id: 'search',
    title: 'Search species',
    description: 'Search any animal, plant or mushroom by name.',
    targetKey: 'species-search',
  },
  {
    id: 'health',
    title: 'Health Help',
    description:
      'Choose your pet or plant and what you notice. Get simple care tips.',
    targetKey: 'nav-health',
  },
  {
    id: 'collection',
    title: 'My Collection',
    description: 'Everything you scan is saved here, privately.',
    targetKey: 'nav-collection',
  },
  {
    id: 'life-list',
    title: 'Life List',
    description: 'Your list of every species you have ever found.',
    targetKey: 'nav-life-list',
  },
  {
    id: 'care',
    title: 'My Care',
    description: 'Keep a diary and reminders for your pets and plants.',
    targetKey: 'nav-care',
  },
  {
    id: 'ask',
    title: 'Ask the community',
    description: 'Not sure what something is? Ask the community.',
    targetKey: 'nav-ask',
  },
  {
    id: 'groups',
    title: 'Groups',
    description: 'Join people who share your hobby.',
    targetKey: 'nav-groups',
  },
  {
    id: 'people-bell',
    title: 'Find friends & notifications',
    description: 'Find friends and follow them. Requests and news appear here.',
    targetKey: 'nav-bell',
  },
  {
    id: 'profile',
    title: 'Your profile',
    description: 'Edit your photo, name and privacy here.',
    targetKey: 'nav-profile-avatar',
  },
  {
    id: 'finish',
    title: 'You are ready!',
    description: 'You are ready! You can replay this tour any time in Settings.',
    targetKey: null,
  },
];

function isExcludedTourRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/login') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/admin')
  );
}

function hasOtherOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll('[aria-modal="true"], [role="dialog"]');
  for (const el of Array.from(dialogs)) {
    if (el.getAttribute('data-tour-card') === 'true') continue;
    const style = window.getComputedStyle(el);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      return true;
    }
  }
  return false;
}

interface TourContextValue {
  isTourOpen: boolean;
  isReplayMode: boolean;
  stepIndex: number;
  direction: 1 | -1;
  totalSteps: number;
  currentStep: TourStep;
  requestedMenu: TourMenuMode;
  setRequestedMenu: (mode: TourMenuMode) => void;
  startReplayTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  jumpToStep: (index: number, nextDirection?: 1 | -1) => void;
  skipTour: () => void;
  completeTour: () => void;
  closeQuietly: () => void;
}

const TourContext = createContext<TourContextValue | undefined>(undefined);

export const TourProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, userProfile, loading: authLoading, applyLocalProfileUpdate } =
    useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isReplayMode, setIsReplayMode] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [requestedMenu, setRequestedMenu] = useState<TourMenuMode>('none');

  const sessionDismissedRef = useRef(false);
  const startedPathnameRef = useRef<string | null>(null);
  const pendingReplayRef = useRef(false);

  // Reset per-user dismissal flag when signed-in user changes
  useEffect(() => {
    sessionDismissedRef.current = false;
  }, [currentUser?.id]);

  // Handle pending replay launch once we arrive on '/'
  useEffect(() => {
    if (!pendingReplayRef.current) return;
    if (location.pathname !== '/') return;

    pendingReplayRef.current = false;
    const timer = window.setTimeout(() => {
      startedPathnameRef.current = '/';
      setIsReplayMode(true);
      setDirection(1);
      setStepIndex(0);
      setRequestedMenu('none');
      setIsTourOpen(true);
    }, 120);

    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  // Auto-start first-time tour after sign-in + username + onboarding when tour_version < CURRENT_TOUR_VERSION
  useEffect(() => {
    if (authLoading) return;
    if (isTourOpen || pendingReplayRef.current) return;
    if (sessionDismissedRef.current) return;
    if (!currentUser || !userProfile) return;
    if (!userProfile.username?.trim() || !userProfile.onboardingCompleted) return;
    if (isExcludedTourRoute(location.pathname)) return;

    const remoteVersion = userProfile.tourVersion ?? 0;
    const localVersion = getLocalTourVersion(currentUser.id);
    if (remoteVersion >= CURRENT_TOUR_VERSION || localVersion >= CURRENT_TOUR_VERSION) {
      return;
    }

    let cancelled = false;
    const attemptStart = () => {
      if (cancelled) return;
      if (isExcludedTourRoute(location.pathname)) return;
      if (hasOtherOpenDialog()) {
        retryTimer = window.setTimeout(attemptStart, 600);
        return;
      }
      startedPathnameRef.current = location.pathname;
      setIsReplayMode(false);
      setDirection(1);
      setStepIndex(0);
      setRequestedMenu('none');
      setIsTourOpen(true);
    };

    let retryTimer: number | null = null;
    const initialTimer = window.setTimeout(attemptStart, 450);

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
    location.pathname,
    isTourOpen,
  ]);

  // End quietly if user navigates away mid-tour
  useEffect(() => {
    if (!isTourOpen) return;
    if (
      startedPathnameRef.current !== null &&
      location.pathname !== startedPathnameRef.current
    ) {
      sessionDismissedRef.current = true;
      startedPathnameRef.current = null;
      setIsTourOpen(false);
      setRequestedMenu('none');
    }
  }, [isTourOpen, location.pathname]);

  const persistCompletionIfAuto = useCallback(() => {
    if (isReplayMode || !currentUser?.id) return;
    applyLocalProfileUpdate({
      tourVersion: CURRENT_TOUR_VERSION,
      whatsNewSeen: WHATS_NEW_VERSION,
    });
    void saveUserTourVersion(
      currentUser.id,
      CURRENT_TOUR_VERSION,
      WHATS_NEW_VERSION
    );
  }, [isReplayMode, currentUser?.id, applyLocalProfileUpdate]);

  const closeQuietly = useCallback(() => {
    sessionDismissedRef.current = true;
    startedPathnameRef.current = null;
    setIsTourOpen(false);
    setRequestedMenu('none');
  }, []);

  const skipTour = useCallback(() => {
    sessionDismissedRef.current = true;
    startedPathnameRef.current = null;
    setIsTourOpen(false);
    setRequestedMenu('none');
    persistCompletionIfAuto();
  }, [persistCompletionIfAuto]);

  const completeTour = useCallback(() => {
    sessionDismissedRef.current = true;
    startedPathnameRef.current = null;
    setIsTourOpen(false);
    setRequestedMenu('none');
    persistCompletionIfAuto();
  }, [persistCompletionIfAuto]);

  const nextStep = useCallback(() => {
    setDirection(1);
    setStepIndex((prev) => {
      if (prev >= TOUR_STEPS.length - 1) return prev;
      return prev + 1;
    });
  }, []);

  const prevStep = useCallback(() => {
    setDirection(-1);
    setStepIndex((prev) => (prev <= 0 ? 0 : prev - 1));
  }, []);

  const jumpToStep = useCallback((index: number, nextDirection: 1 | -1 = 1) => {
    const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, index));
    setDirection(nextDirection);
    setStepIndex(clamped);
  }, []);

  const startReplayTour = useCallback(() => {
    setRequestedMenu('none');
    if (location.pathname === '/') {
      startedPathnameRef.current = '/';
      setIsReplayMode(true);
      setDirection(1);
      setStepIndex(0);
      setIsTourOpen(true);
    } else {
      pendingReplayRef.current = true;
      navigate('/');
    }
  }, [location.pathname, navigate]);

  const currentStep = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];

  return (
    <TourContext.Provider
      value={{
        isTourOpen,
        isReplayMode,
        stepIndex,
        direction,
        totalSteps: TOUR_STEPS.length,
        currentStep,
        requestedMenu,
        setRequestedMenu,
        startReplayTour,
        nextStep,
        prevStep,
        jumpToStep,
        skipTour,
        completeTour,
        closeQuietly,
      }}
    >
      {children}
    </TourContext.Provider>
  );
};

export const useTour = (): TourContextValue => {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useTour must be used within a TourProvider');
  }
  return ctx;
};
