import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { fetchMyUserPrivate, UserPrivateData } from '../services/userPrivateService';
import { deleteAllCareData } from '../services/careService';
import { deleteAllAskData } from '../services/askService';
import { GroupIcon } from '../components/groups/GroupIcon';
import { GroupLeaveModal } from '../components/groups/GroupLeaveModal';
import {
  InterestGroupItem,
  deleteAllMyGroupData,
  leaveGroup,
  listGroups,
} from '../services/groupsService';
import { deleteAllMyTrips } from '../services/placesService';
import {
  MyPhotoEntry,
  fetchMyPhotoEntries,
  formatFeaturedDate,
  withdrawNomination,
} from '../services/photoOfTheDayService';
import { Avatar } from '../components/common/Avatar';
import { useTour } from '../contexts/TourContext';
import { useWhatsNew } from '../contexts/WhatsNewContext';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, userProfile, setAuthModalOpen, saveOnboardingPreferences, updateUserProfile } = useAuth();
  const { startReplayTour } = useTour();
  const { openWhatsNewManual } = useWhatsNew();
  const [darkMode, setDarkMode] = useState(false);
  const [language, setLanguage] = useState('English');
  const [offlineDownloaded, setOfflineDownloaded] = useState(true);
  const [obfuscateGps, setObfuscateGps] = useState(true);
  const [publicProfile, setPublicProfile] = useState<boolean>(userProfile?.isPublic ?? true);
  const [savingPublicProfile, setSavingPublicProfile] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState<string | null>(null);
  const [confirmPrivacyTarget, setConfirmPrivacyTarget] = useState<'private' | 'public' | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDeleteCareModal, setShowDeleteCareModal] = useState(false);
  const [deletingCareData, setDeletingCareData] = useState(false);
  const [deleteCareError, setDeleteCareError] = useState<string | null>(null);
  const [showDeleteAskModal, setShowDeleteAskModal] = useState(false);
  const [deletingAskData, setDeletingAskData] = useState(false);
  const [deleteAskError, setDeleteAskError] = useState<string | null>(null);
  const [showDeleteGroupModal, setShowDeleteGroupModal] = useState(false);
  const [deletingGroupData, setDeletingGroupData] = useState(false);
  const [deleteGroupError, setDeleteGroupError] = useState<string | null>(null);
  const [showDeleteTripsModal, setShowDeleteTripsModal] = useState(false);
  const [deletingTripsData, setDeletingTripsData] = useState(false);
  const [deleteTripsError, setDeleteTripsError] = useState<string | null>(null);
  const [myGroups, setMyGroups] = useState<InterestGroupItem[]>([]);
  const [myGroupsLoading, setMyGroupsLoading] = useState(false);
  const [myGroupsError, setMyGroupsError] = useState<string | null>(null);
  const [leaveGroupTarget, setLeaveGroupTarget] = useState<InterestGroupItem | null>(null);
  const [leavingGroupBusy, setLeavingGroupBusy] = useState(false);
  const [leaveGroupError, setLeaveGroupError] = useState<string | null>(null);
  const [clearingPrefs, setClearingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [privatePrefs, setPrivatePrefs] = useState<UserPrivateData | null>(null);
  const [myEntries, setMyEntries] = useState<MyPhotoEntry[]>([]);
  const [myEntriesLoading, setMyEntriesLoading] = useState(false);
  const [myEntriesError, setMyEntriesError] = useState<string | null>(null);
  const [withdrawingPostId, setWithdrawingPostId] = useState<string | null>(null);
  const [withdrawEntryErrors, setWithdrawEntryErrors] = useState<
    Record<string, string | null>
  >({});

  useEffect(() => {
    if (userProfile && typeof userProfile.isPublic === 'boolean') {
      setPublicProfile(userProfile.isPublic);
    }
  }, [userProfile?.isPublic]);

  useEffect(() => {
    if (!currentUser?.id) {
      setPrivatePrefs(null);
      return;
    }
    let active = true;
    fetchMyUserPrivate()
      .then((priv) => {
        if (active) setPrivatePrefs(priv);
      })
      .catch((err) => {
        console.warn('Could not load user_private on Settings:', err);
      });
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  const loadMyGroups = useCallback(async () => {
    if (!currentUser?.id) {
      setMyGroups([]);
      setMyGroupsLoading(false);
      setMyGroupsError(null);
      return;
    }

    setMyGroupsLoading(true);
    setMyGroupsError(null);
    try {
      const all = await listGroups();
      setMyGroups(all.filter((g) => g.isMember));
    } catch (err: unknown) {
      setMyGroupsError(
        err instanceof Error ? err.message : 'Could not load your groups.'
      );
    } finally {
      setMyGroupsLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    loadMyGroups();
  }, [loadMyGroups]);

  const loadMyEntries = useCallback(async () => {
    if (!currentUser?.id) {
      setMyEntries([]);
      setMyEntriesLoading(false);
      setMyEntriesError(null);
      return;
    }

    setMyEntriesLoading(true);
    setMyEntriesError(null);
    try {
      const list = await fetchMyPhotoEntries();
      setMyEntries(list);
    } catch (err: unknown) {
      setMyEntriesError(
        err instanceof Error ? err.message : 'Could not load your entries.'
      );
    } finally {
      setMyEntriesLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    loadMyEntries();
  }, [loadMyEntries]);

  const handleWithdrawEntry = async (postId: string) => {
    if (withdrawingPostId) return;
    setWithdrawingPostId(postId);
    setWithdrawEntryErrors((prev) => ({ ...prev, [postId]: null }));
    try {
      await withdrawNomination(postId);
      setMyEntries((prev) => prev.filter((entry) => entry.postId !== postId));
      showToast('Entry withdrawn');
    } catch (err: any) {
      setWithdrawEntryErrors((prev) => ({
        ...prev,
        [postId]: err?.message || 'Could not withdraw this entry.',
      }));
    } finally {
      setWithdrawingPostId(null);
    }
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const toggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (next) {
      document.documentElement.classList.add('dark');
      showToast('Dark mode enabled');
    } else {
      document.documentElement.classList.remove('dark');
      showToast('Light mode restored');
    }
  };

  const handleClearInterests = async () => {
    if (!currentUser || clearingPrefs) return;
    setClearingPrefs(true);
    setPrefsError(null);
    try {
      await saveOnboardingPreferences({
        interests: [],
        favoriteSpecies: [],
        onboardingDone: true,
        locationConsent: false,
        homeLat: null,
        homeLng: null,
        homeLabel: '',
      });
      setPrivatePrefs((prev) =>
        prev
          ? {
              ...prev,
              interests: [],
              favoriteSpecies: [],
              onboardingDone: true,
              locationConsent: false,
              homeLat: null,
              homeLng: null,
              homeLabel: '',
            }
          : null
      );
      showToast('Saved interests and favorites deleted');
    } catch (err: any) {
      console.error('Failed to delete saved interests & favorites:', err);
      setPrefsError(err?.message || 'Could not delete saved interests and favorites.');
    } finally {
      setClearingPrefs(false);
    }
  };

  const handleDeleteAllCareData = async () => {
    if (!currentUser || deletingCareData) return;
    setDeletingCareData(true);
    setDeleteCareError(null);
    try {
      await deleteAllCareData();
      setShowDeleteCareModal(false);
      showToast('All your care data has been deleted');
    } catch (err: any) {
      setDeleteCareError(
        err?.message || 'Could not delete your care data. Please try again.'
      );
    } finally {
      setDeletingCareData(false);
    }
  };

  const handleDeleteAllAskData = async () => {
    if (!currentUser || deletingAskData) return;
    setDeletingAskData(true);
    setDeleteAskError(null);
    try {
      await deleteAllAskData();
      setShowDeleteAskModal(false);
      showToast('All your questions and answers have been deleted');
    } catch (err: any) {
      setDeleteAskError(
        err?.message || 'Could not delete your questions and answers. Please try again.'
      );
    } finally {
      setDeletingAskData(false);
    }
  };

  const handleConfirmLeaveGroup = async () => {
    if (!leaveGroupTarget || leavingGroupBusy) return;
    const target = leaveGroupTarget;
    const previousList = myGroups;

    setLeaveGroupTarget(null);
    setLeaveGroupError(null);
    setLeavingGroupBusy(true);
    setMyGroups((prev) => prev.filter((g) => g.id !== target.id));

    try {
      await leaveGroup(target.id);
      showToast(`Left ${target.name}`);
    } catch (err: unknown) {
      setMyGroups(previousList);
      setLeaveGroupError(
        err instanceof Error ? err.message : `Could not leave ${target.name}.`
      );
    } finally {
      setLeavingGroupBusy(false);
    }
  };

  const handleDeleteAllGroupData = async () => {
    if (!currentUser || deletingGroupData) return;
    setDeletingGroupData(true);
    setDeleteGroupError(null);
    try {
      await deleteAllMyGroupData();
      setShowDeleteGroupModal(false);
      showToast('All your group posts and comments have been deleted');
    } catch (err: unknown) {
      setDeleteGroupError(
        err instanceof Error
          ? err.message
          : 'Could not delete your group posts and comments. Please try again.'
      );
    } finally {
      setDeletingGroupData(false);
    }
  };

  const handleDeleteAllTrips = async () => {
    if (!currentUser || deletingTripsData) return;
    setDeletingTripsData(true);
    setDeleteTripsError(null);
    try {
      await deleteAllMyTrips();
      setShowDeleteTripsModal(false);
      showToast('All your saved trips have been deleted');
    } catch (err: unknown) {
      setDeleteTripsError(
        err instanceof Error
          ? err.message
          : 'Could not delete your trips. Please try again.'
      );
    } finally {
      setDeletingTripsData(false);
    }
  };

  return (
    <div className="flex flex-col w-full px-3 sm:px-margin pb-12 pt-2 space-y-space-md">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-inverse-surface text-inverse-on-surface font-label-md text-label-md shadow-xl flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-primary-fixed">verified</span>
          <span>{toast}</span>
        </div>
      )}

      {/* Top Header Navigation */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigate(-1)}
          className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
          type="button"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back</span>
        </button>
        <span className="font-headline-sm text-headline-sm text-primary font-bold">Settings & Extras</span>
        <div className="w-10"></div>
      </div>

      {/* Appearance Section */}
      <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">Appearance & Language</h2>

        {/* Dark Mode */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]">dark_mode</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">Dark Mode</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Optimal for nocturnal field observations</p>
            </div>
          </div>
          <button
            onClick={toggleDarkMode}
            className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${darkMode ? 'bg-primary' : 'bg-surface-container-high'}`}
          >
            <div className={`w-5 h-5 rounded-full bg-white transition-transform ${darkMode ? 'translate-x-5' : 'translate-x-0'}`}></div>
          </button>
        </div>

        {/* Language */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-outline-variant/20 pt-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]">translate</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">Science Names</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Science names stay in Latin</p>
            </div>
          </div>
          <select
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              showToast(`Language switched to ${e.target.value}`);
            }}
            className="px-3 py-1.5 rounded-xl bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold focus:outline-none shrink-0"
          >
            <option>English</option>
            <option>Español</option>
            <option>Français</option>
            <option>Deutsch</option>
            <option>日本語</option>
          </select>
        </div>

        {/* Guided Tour */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-outline-variant/20 pt-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]">explore</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">
                App tour
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                See the quick walkthrough of WildDex again
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={startReplayTour}
            className="px-3.5 py-1.5 min-h-[38px] rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-semibold hover:opacity-95 shrink-0 transition-opacity"
          >
            Replay tour
          </button>
        </div>

        {/* What's New */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-outline-variant/20 pt-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">
                Updates
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Check recent features added to WildDex
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openWhatsNewManual}
            className="px-3.5 py-1.5 min-h-[38px] rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-semibold hover:opacity-95 shrink-0 transition-opacity"
          >
            See what&apos;s new
          </button>
        </div>
      </div>

      {/* Offline & Storage Management */}
      <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">Offline & Cache</h2>

        {/* Regional Pack */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">download_for_offline</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">Pacific Northwest Pack</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">120 MB • 3,200 species offline</p>
            </div>
          </div>
          <button
            onClick={() => {
              setOfflineDownloaded(!offlineDownloaded);
              showToast(offlineDownloaded ? 'Offline pack removed' : 'Downloaded PNW offline pack');
            }}
            className={`px-3 py-1.5 rounded-full font-label-sm text-label-sm font-semibold transition-all shrink-0 ${
              offlineDownloaded ? 'bg-secondary text-on-secondary' : 'bg-surface-container-high text-on-surface'
            }`}
          >
            {offlineDownloaded ? 'Installed' : 'Download'}
          </button>
        </div>

        {/* Clear Cache */}
        <div className="flex items-center justify-between gap-3 py-1 border-t border-outline-variant/20 pt-2">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
              <span className="material-symbols-outlined text-[20px]">cleaning_services</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">Temporary Image Cache</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">34.2 MB cached locally</p>
            </div>
          </div>
          <button
            onClick={() => showToast('Image cache cleared (34.2 MB freed)')}
            className="px-3 py-1.5 rounded-full bg-surface-container-high hover:bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Privacy & Safety Controls */}
      <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">Field Privacy & Safety</h2>

        {/* Fuzz Rare GPS */}
        <div className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-full bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">shield</span>
            </div>
            <div className="min-w-0">
              <p className="font-label-md text-label-md font-semibold text-on-surface">Protect Rare Species Locations</p>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Hide exact spot for species in danger</p>
            </div>
          </div>
          <button
            onClick={() => {
              setObfuscateGps(!obfuscateGps);
              showToast(obfuscateGps ? 'Exact location sharing turned on' : 'Location hiding turned on for rare species');
            }}
            className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${obfuscateGps ? 'bg-primary' : 'bg-surface-container-high'}`}
          >
            <div className={`w-5 h-5 rounded-full bg-white transition-transform ${obfuscateGps ? 'translate-x-5' : 'translate-x-0'}`}></div>
          </button>
        </div>

        {/* Private account */}
        <div className="flex flex-col gap-2 py-1 border-t border-outline-variant/20 pt-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
                <span className="material-symbols-outlined text-[20px]">lock</span>
              </div>
              <div className="min-w-0">
                <p className="font-label-md text-label-md font-semibold text-on-surface">
                  Private account
                </p>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  When your account is private, people must send a request, and only approved followers can see your posts.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!publicProfile}
              disabled={savingPublicProfile}
              aria-label="Private account"
              onClick={() => {
                if (savingPublicProfile) return;
                if (!currentUser) {
                  setAuthModalOpen(true);
                  return;
                }
                setPublicProfileError(null);
                setConfirmPrivacyTarget(publicProfile ? 'private' : 'public');
              }}
              className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 disabled:opacity-60 ${!publicProfile ? 'bg-primary' : 'bg-surface-container-high'}`}
            >
              <div className={`w-5 h-5 rounded-full bg-white transition-transform ${!publicProfile ? 'translate-x-5' : 'translate-x-0'}`}></div>
            </button>
          </div>
          {publicProfileError && (
            <p className="font-body-sm text-xs text-error pl-12">{publicProfileError}</p>
          )}
        </div>
      </div>

      {/* My Groups */}
      {currentUser && (
        <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              My groups
            </h2>
            <Link
              to="/groups"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Find groups
            </Link>
          </div>

          {leaveGroupError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2 text-xs text-on-error-container"
            >
              <span>{leaveGroupError}</span>
              <button
                type="button"
                onClick={loadMyGroups}
                className="px-3 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {myGroupsLoading ? (
            <div className="space-y-2 animate-pulse" aria-label="Loading my groups">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="h-12 rounded-xl bg-surface-container-high"
                />
              ))}
            </div>
          ) : myGroupsError ? (
            <div className="p-3 rounded-xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2">
              <p className="font-body-sm text-xs text-error">{myGroupsError}</p>
              <button
                type="button"
                onClick={loadMyGroups}
                className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          ) : myGroups.length === 0 ? (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              You have not joined any groups yet.
            </p>
          ) : (
            <div className="space-y-2">
              {myGroups.map((group) => (
                <div
                  key={group.id}
                  className="p-2.5 rounded-xl bg-surface-container flex items-center justify-between gap-3"
                >
                  <Link
                    to={`/groups/${encodeURIComponent(group.slug)}`}
                    className="flex items-center gap-2.5 min-w-0 flex-1 group"
                  >
                    <div className="w-9 h-9 rounded-xl bg-secondary-container/50 text-primary flex items-center justify-center shrink-0">
                      <GroupIcon icon={group.icon} className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-label-md text-sm font-semibold text-on-surface group-hover:text-primary truncate">
                        {group.name}
                      </p>
                      <p className="font-body-sm text-[11px] text-on-surface-variant tabular-nums">
                        {group.memberCount === 1
                          ? '1 member'
                          : `${group.memberCount} members`}
                      </p>
                    </div>
                  </Link>

                  <button
                    type="button"
                    disabled={leavingGroupBusy}
                    onClick={() => {
                      setLeaveGroupError(null);
                      setLeaveGroupTarget(group);
                    }}
                    className="px-3.5 py-1.5 min-h-[38px] rounded-full bg-surface-container-high hover:bg-error-container/35 hover:text-error text-on-surface font-label-sm text-xs font-semibold shrink-0 transition-colors disabled:opacity-50"
                  >
                    Leave
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* My entries (Photo of the Day) */}
      {currentUser && (
        <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              My entries
            </h2>
            <Link
              to="/photo-of-the-day"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Photo of the Day
            </Link>
          </div>

          {myEntriesLoading ? (
            <div className="space-y-2 animate-pulse" aria-label="Loading my entries">
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="h-14 rounded-xl bg-surface-container-high"
                />
              ))}
            </div>
          ) : myEntriesError ? (
            <div className="p-3 rounded-xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2">
              <p className="font-body-sm text-xs text-error">{myEntriesError}</p>
              <button
                type="button"
                onClick={loadMyEntries}
                className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          ) : myEntries.length === 0 ? (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              You have not entered any photos yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {myEntries.map((entry) => {
                const entryError = withdrawEntryErrors[entry.postId];
                const isBusy = withdrawingPostId === entry.postId;
                return (
                  <div
                    key={entry.postId}
                    className="p-2.5 rounded-xl bg-surface-container flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-11 h-11 rounded-xl bg-surface-container-high overflow-hidden flex items-center justify-center shrink-0">
                          {entry.photoUrl ? (
                            <img
                              src={entry.photoUrl}
                              alt={entry.speciesName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span
                              className="material-symbols-outlined text-[20px] text-primary"
                              aria-hidden="true"
                            >
                              photo_camera
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-label-md text-sm font-semibold text-on-surface truncate">
                            {entry.speciesName}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-variant">
                            {entry.createdAt && (
                              <span>
                                {new Date(entry.createdAt).toLocaleDateString()}
                              </span>
                            )}
                            {entry.featureDate && (
                              <span className="px-2 py-0.5 rounded-full bg-primary/12 text-primary font-semibold">
                                Featured on {formatFeaturedDate(entry.featureDate)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        {entryError && (
                          <div
                            role="alert"
                            className="p-2 rounded-xl bg-error-container/30 border border-error/35 max-w-[220px] space-y-1.5 text-right"
                          >
                            <p className="font-body-sm text-[11px] text-error font-medium break-words">
                              {entryError}
                            </p>
                            <button
                              type="button"
                              disabled={Boolean(withdrawingPostId)}
                              onClick={() => handleWithdrawEntry(entry.postId)}
                              className="px-2.5 py-1 rounded-full bg-error text-on-error font-label-sm text-[11px] font-semibold disabled:opacity-60"
                            >
                              {isBusy ? 'Retrying...' : 'Retry'}
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          disabled={Boolean(withdrawingPostId)}
                          onClick={() => handleWithdrawEntry(entry.postId)}
                          className="px-3.5 py-1.5 min-h-[38px] rounded-full bg-surface-container-high hover:bg-error-container/35 hover:text-error text-on-surface font-label-sm text-xs font-semibold shrink-0 transition-colors disabled:opacity-50"
                        >
                          {isBusy ? 'Withdrawing...' : 'Withdraw'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Account & Data Management */}
      <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
        <h2 className="font-headline-sm text-headline-sm text-on-surface">Account & Data</h2>

        {/* Real Profile Card */}
        {(() => {
          const displayName = userProfile?.displayName || currentUser?.displayName || 'Naturalist Explorer';
          const email = currentUser?.email || userProfile?.email || 'No email attached';
          const avatarUrl = userProfile?.photoURL || currentUser?.photoURL;

          return (
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3.5 p-3 rounded-2xl bg-surface-container">
              <Avatar
                src={avatarUrl}
                name={displayName}
                alt={displayName}
                size="lg"
                ring
                className="shadow-sm"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-label-lg font-bold text-on-surface truncate">{displayName}</p>
                  {currentUser && (
                    <span className="material-symbols-outlined text-[16px] text-secondary">verified</span>
                  )}
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{email}</p>
                <p className="font-label-sm text-[11px] text-primary font-medium mt-0.5">
                  {currentUser ? 'WildDex Account Active' : 'Guest Mode'}
                </p>
              </div>
              {!currentUser && (
                <button
                  onClick={() => setAuthModalOpen(true)}
                  type="button"
                  className="px-3.5 py-1.5 rounded-full bg-primary text-on-primary font-label-sm text-xs font-bold shrink-0 hover:opacity-90"
                >
                  Sign In
                </button>
              )}
            </div>
          );
        })()}

        <button
          onClick={() => showToast('Exporting saved items to JSON file...')}
          className="w-full min-h-[44px] py-2 px-4 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-surface-container-highest text-center"
        >
          <span className="material-symbols-outlined text-[18px] shrink-0">download</span>
          <span>Export Saved Items (JSON)</span>
        </button>

        <Link
          to="/onboarding?edit=1"
          className="w-full min-h-[44px] px-4 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-label-md font-bold flex items-center justify-center gap-2 hover:opacity-95"
        >
          <span className="material-symbols-outlined text-[18px]">tune</span>
          <span>Edit my interests &amp; favorites</span>
        </Link>

        {currentUser &&
          (((privatePrefs ?? userProfile)?.interests?.length ?? 0) > 0 ||
            ((privatePrefs ?? userProfile)?.favoriteSpecies?.length ?? 0) > 0) && (
            <button
              type="button"
              disabled={clearingPrefs}
              onClick={handleClearInterests}
              className="w-full min-h-[44px] px-4 rounded-full bg-surface-container text-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-error-container/25 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
              <span>{clearingPrefs ? 'Deleting...' : 'Delete saved interests & favorites'}</span>
            </button>
          )}

        {prefsError && (
          <div className="p-3 rounded-xl bg-error-container/25 border border-error/40 flex items-center justify-between gap-2">
            <p className="font-body-sm text-body-sm text-error">{prefsError}</p>
            <button
              type="button"
              onClick={handleClearInterests}
              className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-label-sm font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {currentUser && (
          <button
            type="button"
            onClick={() => {
              setDeleteCareError(null);
              setShowDeleteCareModal(true);
            }}
            className="w-full min-h-[44px] px-4 rounded-full bg-surface-container text-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-error-container/25"
          >
            <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
            <span>Delete all my care data</span>
          </button>
        )}

        {currentUser && (
          <button
            type="button"
            onClick={() => {
              setDeleteAskError(null);
              setShowDeleteAskModal(true);
            }}
            className="w-full min-h-[44px] px-4 rounded-full bg-surface-container text-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-error-container/25"
          >
            <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
            <span>Delete all my questions and answers</span>
          </button>
        )}

        {currentUser && (
          <button
            type="button"
            onClick={() => {
              setDeleteGroupError(null);
              setShowDeleteGroupModal(true);
            }}
            className="w-full min-h-[44px] px-4 rounded-full bg-surface-container text-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-error-container/25"
          >
            <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
            <span>Delete all my group posts and comments</span>
          </button>
        )}

        {currentUser && (
          <button
            type="button"
            onClick={() => {
              setDeleteTripsError(null);
              setShowDeleteTripsModal(true);
            }}
            className="w-full min-h-[44px] px-4 rounded-full bg-surface-container text-error font-label-md text-label-md font-semibold flex items-center justify-center gap-2 hover:bg-error-container/25"
          >
            <span className="material-symbols-outlined text-[18px]">delete_sweep</span>
            <span>Delete all my trips</span>
          </button>
        )}

        <button
          onClick={() => setShowDeleteModal(true)}
          className="w-full min-h-[44px] py-2 px-4 rounded-full bg-error-container text-on-error-container font-label-md text-label-md font-bold flex items-center justify-center gap-2 mt-2 text-center"
        >
          <span className="material-symbols-outlined text-[18px] shrink-0">delete_forever</span>
          <span>Delete Account & Saved Items</span>
        </button>
      </div>

      {/* Delete All Care Data Confirmation Modal */}
      {showDeleteCareModal && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingCareData) {
              setShowDeleteCareModal(false);
              setDeleteCareError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete all my care data"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30 pb-safe"
          >
            <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">warning</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">
                Delete all my care data?
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                This will permanently delete all your pets and plants in My Care, all care diary entries, all reminders, and all care photos. This cannot be undone.
              </p>
            </div>
            {deleteCareError && (
              <div className="p-3 rounded-xl bg-error-container/30 border border-error/35 text-xs text-on-error-container flex items-center justify-between gap-2 text-left">
                <span>{deleteCareError}</span>
                <button
                  type="button"
                  disabled={deletingCareData}
                  onClick={handleDeleteAllCareData}
                  className="px-2.5 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deletingCareData}
                onClick={() => {
                  setShowDeleteCareModal(false);
                  setDeleteCareError(null);
                }}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingCareData}
                onClick={handleDeleteAllCareData}
                className="flex-1 h-11 rounded-full bg-error text-on-error font-label-md text-label-md font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {deletingCareData && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>{deletingCareData ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Questions and Answers Confirmation Modal */}
      {showDeleteAskModal && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingAskData) {
              setShowDeleteAskModal(false);
              setDeleteAskError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete all my questions and answers"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30 pb-safe"
          >
            <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">warning</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">
                Delete all my questions and answers?
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                This will permanently delete all your questions, answers, and question photos in Ask the community. This cannot be undone.
              </p>
            </div>
            {deleteAskError && (
              <div className="p-3 rounded-xl bg-error-container/30 border border-error/35 text-xs text-on-error-container flex items-center justify-between gap-2 text-left">
                <span>{deleteAskError}</span>
                <button
                  type="button"
                  disabled={deletingAskData}
                  onClick={handleDeleteAllAskData}
                  className="px-2.5 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deletingAskData}
                onClick={() => {
                  setShowDeleteAskModal(false);
                  setDeleteAskError(null);
                }}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAskData}
                onClick={handleDeleteAllAskData}
                className="flex-1 h-11 rounded-full bg-error text-on-error font-label-md text-label-md font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {deletingAskData && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>{deletingAskData ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Group Confirmation Modal */}
      <GroupLeaveModal
        group={leaveGroupTarget}
        busy={leavingGroupBusy}
        onCancel={() => setLeaveGroupTarget(null)}
        onConfirm={handleConfirmLeaveGroup}
      />

      {/* Delete All Group Posts & Comments Confirmation Modal */}
      {showDeleteGroupModal && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingGroupData) {
              setShowDeleteGroupModal(false);
              setDeleteGroupError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete all my group posts and comments"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30 pb-safe"
          >
            <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">warning</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">
                Delete all my group posts and comments?
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                This will permanently delete all your posts, comments, and photos shared in Interest groups. This cannot be undone.
              </p>
            </div>
            {deleteGroupError && (
              <div className="p-3 rounded-xl bg-error-container/30 border border-error/35 text-xs text-on-error-container flex items-center justify-between gap-2 text-left">
                <span>{deleteGroupError}</span>
                <button
                  type="button"
                  disabled={deletingGroupData}
                  onClick={handleDeleteAllGroupData}
                  className="px-2.5 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deletingGroupData}
                onClick={() => {
                  setShowDeleteGroupModal(false);
                  setDeleteGroupError(null);
                }}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingGroupData}
                onClick={handleDeleteAllGroupData}
                className="flex-1 h-11 rounded-full bg-error text-on-error font-label-md text-label-md font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {deletingGroupData && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>{deletingGroupData ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All My Trips Confirmation Modal */}
      {showDeleteTripsModal && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingTripsData) {
              setShowDeleteTripsModal(false);
              setDeleteTripsError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete all my trips"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30 pb-safe"
          >
            <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">warning</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">
                Delete all my trips?
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                This will permanently delete all your saved trips, dates, notes, and packing lists in Forest Guide. This cannot be undone.
              </p>
            </div>
            {deleteTripsError && (
              <div className="p-3 rounded-xl bg-error-container/30 border border-error/35 text-xs text-on-error-container flex items-center justify-between gap-2 text-left">
                <span>{deleteTripsError}</span>
                <button
                  type="button"
                  disabled={deletingTripsData}
                  onClick={handleDeleteAllTrips}
                  className="px-2.5 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deletingTripsData}
                onClick={() => {
                  setShowDeleteTripsModal(false);
                  setDeleteTripsError(null);
                }}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingTripsData}
                onClick={handleDeleteAllTrips}
                className="flex-1 h-11 rounded-full bg-error text-on-error font-label-md text-label-md font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {deletingTripsData && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>{deletingTripsData ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Private Account Confirmation Modal */}
      {confirmPrivacyTarget && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!savingPublicProfile) setConfirmPrivacyTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={
              confirmPrivacyTarget === 'private'
                ? 'Switch to private account'
                : 'Switch to public account'
            }
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30 pb-safe"
          >
            <div className="w-14 h-14 rounded-full bg-primary/15 text-primary flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">
                {confirmPrivacyTarget === 'private' ? 'lock' : 'public'}
              </span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">
                {confirmPrivacyTarget === 'private'
                  ? 'Switch to private account?'
                  : 'Switch to public account?'}
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                {confirmPrivacyTarget === 'private'
                  ? 'When your account is private, people must send a request, and only approved followers can see your posts.'
                  : 'Anyone will be able to see your posts and follow you without approval. Anyone waiting for approval will be accepted.'}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingPublicProfile}
                onClick={() => setConfirmPrivacyTarget(null)}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingPublicProfile}
                onClick={async () => {
                  if (savingPublicProfile) return;
                  const previous = publicProfile;
                  const nextIsPublic = confirmPrivacyTarget === 'public';
                  setPublicProfile(nextIsPublic);
                  setPublicProfileError(null);
                  setSavingPublicProfile(true);
                  try {
                    if (currentUser) {
                      await updateUserProfile({ isPublic: nextIsPublic });
                    }
                    setConfirmPrivacyTarget(null);
                    showToast(
                      nextIsPublic ? 'Account is now public' : 'Account set to private'
                    );
                  } catch (err: any) {
                    setPublicProfile(previous);
                    const msg = err?.message || 'Could not update account privacy.';
                    setPublicProfileError(msg);
                    setConfirmPrivacyTarget(null);
                    showToast(msg);
                  } finally {
                    setSavingPublicProfile(false);
                  }
                }}
                className="flex-1 h-11 rounded-full bg-primary text-on-primary font-label-md text-label-md font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {savingPublicProfile && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>
                  {confirmPrivacyTarget === 'private'
                    ? 'Make private'
                    : 'Make public'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center pb-safe">
            <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[28px]">warning</span>
            </div>
            <div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface">Delete Account & Data?</h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                This cannot be undone. All saved items, notes, and photo albums will be deleted permanently.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowDeleteModal(false);
                  showToast('Account data deletion request processed');
                }}
                className="flex-1 h-11 rounded-full bg-error text-on-error font-label-md text-label-md font-bold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
