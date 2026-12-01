import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { HashRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { RouteErrorBoundary } from './components/common/RouteErrorBoundary';
import { NotFoundPage } from './components/common/NotFoundPage';
import { HomePage } from './pages/HomePage';
import { OnboardingPage } from './pages/OnboardingPage';
import { LoginPage } from './pages/LoginPage';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const delays = [250, 700];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }
    throw lastError;
  });
}

const ExplorePage = lazyWithRetry(() => import('./pages/ExplorePage').then((m) => ({ default: m.ExplorePage })));
const SpeciesDetailPage = lazyWithRetry(() => import('./pages/SpeciesDetailPage').then((m) => ({ default: m.SpeciesDetailPage })));
const ScannerPage = lazyWithRetry(() => import('./pages/ScannerPage').then((m) => ({ default: m.ScannerPage })));
const ComparisonPage = lazyWithRetry(() => import('./pages/ComparisonPage').then((m) => ({ default: m.ComparisonPage })));
const LifecyclePage = lazyWithRetry(() => import('./pages/LifecyclePage').then((m) => ({ default: m.LifecyclePage })));
const HealthCheckerPage = lazyWithRetry(() => import('./pages/HealthCheckerPage').then((m) => ({ default: m.HealthCheckerPage })));
const CollectionPage = lazyWithRetry(() => import('./pages/CollectionPage').then((m) => ({ default: m.CollectionPage })));
const ProfilePage = lazyWithRetry(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const FeedPage = lazyWithRetry(() => import('./pages/FeedPage').then((m) => ({ default: m.FeedPage })));
const InviteFriendsPage = lazyWithRetry(() => import('./pages/InviteFriendsPage').then((m) => ({ default: m.InviteFriendsPage })));
const SharedCollectionPage = lazyWithRetry(() => import('./pages/SharedCollectionPage').then((m) => ({ default: m.SharedCollectionPage })));
const JoinAlbumPage = lazyWithRetry(() => import('./pages/JoinAlbumPage').then((m) => ({ default: m.JoinAlbumPage })));
const LeaderboardPage = lazyWithRetry(() => import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })));
const SettingsPage = lazyWithRetry(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const PublicProfilePage = lazyWithRetry(() => import('./pages/PublicProfilePage').then((m) => ({ default: m.PublicProfilePage })));
const PeoplePage = lazyWithRetry(() => import('./pages/PeoplePage').then((m) => ({ default: m.PeoplePage })));
const NotificationsPage = lazyWithRetry(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const MessagesPage = lazyWithRetry(() => import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const ChatPage = lazyWithRetry(() => import('./pages/ChatPage').then((m) => ({ default: m.ChatPage })));
const CarePage = lazyWithRetry(() => import('./pages/CarePage').then((m) => ({ default: m.CarePage })));
const CareDetailPage = lazyWithRetry(() => import('./pages/CareDetailPage').then((m) => ({ default: m.CareDetailPage })));
const AskPage = lazyWithRetry(() => import('./pages/AskPage').then((m) => ({ default: m.AskPage })));
const AskDetailPage = lazyWithRetry(() => import('./pages/AskDetailPage').then((m) => ({ default: m.AskDetailPage })));
const LifeListPage = lazyWithRetry(() => import('./pages/LifeListPage').then((m) => ({ default: m.LifeListPage })));
const LifeListDetailPage = lazyWithRetry(() => import('./pages/LifeListDetailPage').then((m) => ({ default: m.LifeListDetailPage })));
const YearReviewPage = lazyWithRetry(() => import('./pages/YearReviewPage').then((m) => ({ default: m.YearReviewPage })));
const SafetyPage = lazyWithRetry(() => import('./pages/SafetyPage').then((m) => ({ default: m.SafetyPage })));
const SafetyDetailPage = lazyWithRetry(() => import('./pages/SafetyDetailPage').then((m) => ({ default: m.SafetyDetailPage })));
const GroupsPage = lazyWithRetry(() => import('./pages/GroupsPage').then((m) => ({ default: m.GroupsPage })));
const GroupDetailPage = lazyWithRetry(() => import('./pages/GroupDetailPage').then((m) => ({ default: m.GroupDetailPage })));
const PlacesPage = lazyWithRetry(() => import('./pages/PlacesPage').then((m) => ({ default: m.PlacesPage })));
const PlaceDetailPage = lazyWithRetry(() => import('./pages/PlaceDetailPage').then((m) => ({ default: m.PlaceDetailPage })));
const MyTripsPage = lazyWithRetry(() => import('./pages/MyTripsPage').then((m) => ({ default: m.MyTripsPage })));
const PhotoOfTheDayPage = lazyWithRetry(() => import('./pages/PhotoOfTheDayPage').then((m) => ({ default: m.PhotoOfTheDayPage })));
const PhotoArchivePage = lazyWithRetry(() => import('./pages/PhotoArchivePage').then((m) => ({ default: m.PhotoArchivePage })));
const AdminPage = lazyWithRetry(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TourProvider } from './contexts/TourContext';
import { WhatsNewProvider } from './contexts/WhatsNewContext';
import { AuthModal } from './components/auth/AuthModal';
import { SplashScreen } from './components/auth/SplashScreen';
import { ChooseUsernameScreen } from './components/auth/ChooseUsernameScreen';
import { GuidedTour } from './components/tour/GuidedTour';
import { WhatsNewSheet } from './components/whatsNew/WhatsNewSheet';

function PendingInviteRedirect({ enabled }: { enabled: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled) return;
    let pendingCode = '';
    try {
      pendingCode = sessionStorage.getItem('wilddex_pending_join_code') || '';
    } catch {}

    if (pendingCode && !location.pathname.startsWith('/join/')) {
      navigate(`/join/${encodeURIComponent(pendingCode)}`, { replace: true });
    }
  }, [enabled, location.pathname, navigate]);

  return null;
}

function AppContent() {
  const { currentUser, userProfile, loading: authLoading, isGuest } = useAuth();
  const [showSplash, setShowSplash] = useState(true);
  const [isExitingSplash, setIsExitingSplash] = useState(false);
  const mountTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savePendingJoinCodeFromHash = () => {
      const match = window.location.hash.match(/^#\/join\/([^/?#]+)/);
      if (match?.[1]) {
        try {
          sessionStorage.setItem('wilddex_pending_join_code', decodeURIComponent(match[1]));
        } catch {}
      }
    };
    savePendingJoinCodeFromHash();
    window.addEventListener('hashchange', savePendingJoinCodeFromHash);
    return () => window.removeEventListener('hashchange', savePendingJoinCodeFromHash);
  }, []);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Minimum 2000ms, maximum 3000ms
    const MIN_SPLASH_TIME = prefersReducedMotion ? 400 : 2000;
    const MAX_SPLASH_TIME = 3000;

    let exitTimeout: NodeJS.Timeout | null = null;
    let minTimer: NodeJS.Timeout | null = null;
    let maxTimer: NodeJS.Timeout | null = null;

    const dismissSplash = () => {
      if (prefersReducedMotion) {
        setShowSplash(false);
      } else {
        setIsExitingSplash(true);
        exitTimeout = setTimeout(() => {
          setShowSplash(false);
        }, 300);
      }
    };

    // Hard ceiling: dismiss after 3 seconds maximum
    maxTimer = setTimeout(() => {
      dismissSplash();
    }, MAX_SPLASH_TIME);

    // Keep visible until Supabase session check finishes, with minimum 2 seconds
    if (!authLoading) {
      const elapsed = Date.now() - mountTimeRef.current;
      const waitRemaining = Math.max(0, MIN_SPLASH_TIME - elapsed);
      minTimer = setTimeout(() => {
        dismissSplash();
      }, waitRemaining);
    }

    return () => {
      if (minTimer) clearTimeout(minTimer);
      if (maxTimer) clearTimeout(maxTimer);
      if (exitTimeout) clearTimeout(exitTimeout);
    };
  }, [authLoading]);

  // 1. Show Splash on fresh page load (with smooth exit fade)
  if (showSplash) {
    return <SplashScreen isExiting={isExitingSplash} />;
  }

  // 2. If nobody is signed in after splash and user has not chosen guest mode, show LoginPage
  if (!currentUser && !isGuest) {
    return <LoginPage />;
  }

  // 3. Wait briefly if signed-in user's profile is still resolving
  if (currentUser && !userProfile) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-primary font-label-lg text-label-lg">
          <span className="material-symbols-outlined text-[24px] animate-spin">
            progress_activity
          </span>
          <span>Loading your profile...</span>
        </div>
      </div>
    );
  }

  // 4. Every signed-in account must have a non-empty username before continuing
  if (currentUser && userProfile && !userProfile.username?.trim()) {
    return <ChooseUsernameScreen />;
  }

  // 5. After sign-up or sign-in, if profiles.onboarding_done is false, show full-screen onboarding flow
  if (currentUser && userProfile && !userProfile.onboardingCompleted) {
    return (
      <HashRouter>
        <OnboardingPage fullScreen />
      </HashRouter>
    );
  }

  // 6. User is signed in with onboarding done (or continuing as guest) -> full app experience
  return (
    <HashRouter>
      <PendingInviteRedirect enabled={Boolean(currentUser && userProfile?.onboardingCompleted)} />
      <TourProvider>
        <WhatsNewProvider>
          <AuthModal />
          <AppRoutesWithBoundary />
          <GuidedTour />
          <WhatsNewSheet />
        </WhatsNewProvider>
      </TourProvider>
    </HashRouter>
  );
}

function AppRoutesWithBoundary() {
  const location = useLocation();
  return (
    <RouteErrorBoundary resetKey={location.pathname}>
      <Suspense
        fallback={
          <div className="min-h-screen bg-surface flex items-center justify-center p-6">
            <div className="flex items-center gap-2.5 text-primary font-label-md">
              <span className="material-symbols-outlined text-[22px] animate-spin">
                progress_activity
              </span>
              <span>Loading...</span>
            </div>
          </div>
        }
      >
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/species/:id" element={<SpeciesDetailPage />} />
            <Route path="/scan" element={<ScannerPage />} />
            <Route path="/compare" element={<ComparisonPage />} />
            <Route path="/lifecycle" element={<LifecyclePage />} />
            <Route path="/health" element={<HealthCheckerPage />} />
            <Route path="/collection" element={<CollectionPage />} />
            <Route path="/life-list" element={<LifeListPage />} />
            <Route path="/life-list/:itemId" element={<LifeListDetailPage />} />
            <Route path="/year-review" element={<YearReviewPage />} />
            <Route path="/care" element={<CarePage />} />
            <Route path="/care/:id" element={<CareDetailPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/u/:username" element={<PublicProfilePage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/:conversationId" element={<ChatPage />} />
            <Route path="/feed" element={<FeedPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="/ask/:id" element={<AskDetailPage />} />
            <Route path="/safety" element={<SafetyPage />} />
            <Route path="/safety/:slug" element={<SafetyDetailPage />} />
            <Route path="/groups" element={<GroupsPage />} />
            <Route path="/groups/:slug" element={<GroupDetailPage />} />
            <Route path="/places" element={<PlacesPage />} />
            <Route path="/places/:slug" element={<PlaceDetailPage />} />
            <Route path="/my-trips" element={<MyTripsPage />} />
            <Route path="/photo-of-the-day" element={<PhotoOfTheDayPage />} />
            <Route path="/photo-of-the-day/archive" element={<PhotoArchivePage />} />
            <Route path="/invite" element={<InviteFriendsPage />} />
            <Route path="/shared-collection" element={<SharedCollectionPage />} />
            <Route path="/shared-collection/:albumId" element={<SharedCollectionPage />} />
            <Route path="/join/:code" element={<JoinAlbumPage />} />
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
