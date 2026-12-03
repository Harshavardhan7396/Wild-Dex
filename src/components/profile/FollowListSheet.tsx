import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  FOLLOWERS_REFRESH_EVENT,
  FollowListKind,
  FollowListUser,
  emitFollowersRefresh,
  fetchFollowList,
  followUser,
  removeFollower,
  unfollowUser,
} from '../../services/publicProfileService';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { Avatar } from '../common/Avatar';
import { FollowRequestsListView } from '../notifications/FollowRequestsListView';
import {
  FollowRequestItem,
  NOTIFICATIONS_REFRESH_EVENT,
  emitNotificationsRefresh,
  listFollowRequests,
  respondFollowRequest,
} from '../../services/notificationsService';

export interface FollowCountsDelta {
  followersDelta?: number;
  followingDelta?: number;
}

interface FollowListSheetProps {
  open: boolean;
  initialTab: FollowListKind;
  targetUserId: string;
  targetUsername: string;
  currentUserId?: string;
  isOwner: boolean;
  isPublic: boolean;
  canView?: boolean;
  followersCount?: number;
  followingCount?: number;
  onClose: () => void;
  onRequireAuth?: () => void;
  onCountsDelta?: (delta: FollowCountsDelta) => void;
  onListCountSynced?: (kind: FollowListKind, count: number) => void;
  onViewerFollowTargetChange?: (
    targetId: string,
    state: { iFollow: boolean; requested: boolean }
  ) => void;
}

export const FollowListSheet: React.FC<FollowListSheetProps> = ({
  open,
  initialTab,
  targetUserId,
  targetUsername,
  currentUserId,
  isOwner,
  isPublic,
  canView,
  followersCount,
  followingCount,
  onClose,
  onRequireAuth,
  onCountsDelta,
  onListCountSynced,
  onViewerFollowTargetChange,
}) => {
  const [activeTab, setActiveTab] = useState<FollowListKind>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [listsByTab, setListsByTab] = useState<Record<FollowListKind, FollowListUser[]>>({
    followers: [],
    following: [],
  });
  const [loadingByTab, setLoadingByTab] = useState<Record<FollowListKind, boolean>>({
    followers: false,
    following: false,
  });
  const [errorsByTab, setErrorsByTab] = useState<Record<FollowListKind, string | null>>({
    followers: null,
    following: null,
  });
  const [succeededByTab, setSucceededByTab] = useState<Record<FollowListKind, boolean>>({
    followers: false,
    following: false,
  });
  const [privateBlocked, setPrivateBlocked] = useState(false);

  const requestSeqRef = useRef<Record<FollowListKind, number>>({
    followers: 0,
    following: 0,
  });

  const [busyUserIds, setBusyUserIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const [confirmRemoveUser, setConfirmRemoveUser] = useState<FollowListUser | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);

  const [confirmUnfollowUser, setConfirmUnfollowUser] = useState<{
    user: FollowListUser;
    mode: 'unfollow' | 'cancel_request';
  } | null>(null);

  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [showRequestsView, setShowRequestsView] = useState(false);
  const [requestBusyIds, setRequestBusyIds] = useState<Record<string, boolean>>({});
  const [requestActionError, setRequestActionError] = useState<string | null>(null);
  const [requestToast, setRequestToast] = useState<string | null>(null);

  const viewerCanSee = canView !== undefined ? canView : isPublic;

  const users = listsByTab[activeTab];
  const loading = loadingByTab[activeTab];
  const error = errorsByTab[activeTab];
  const hasSucceeded = succeededByTab[activeTab];

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmUnfollowUser) {
          setConfirmUnfollowUser(null);
        } else if (confirmRemoveUser && !removingBusy) {
          setConfirmRemoveUser(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, confirmRemoveUser, confirmUnfollowUser, removingBusy, onClose]);

  const loadList = useCallback(
    async (kind: FollowListKind) => {
      if (!open || !targetUserId) return;

      if (!viewerCanSee && !isOwner) {
        setPrivateBlocked(true);
        setListsByTab({ followers: [], following: [] });
        setLoadingByTab({ followers: false, following: false });
        setErrorsByTab({ followers: null, following: null });
        setSucceededByTab({ followers: false, following: false });
        return;
      }

      const seq = ++requestSeqRef.current[kind];
      setPrivateBlocked(false);
      setLoadingByTab((prev) => ({ ...prev, [kind]: true }));
      setErrorsByTab((prev) => ({ ...prev, [kind]: null }));
      setActionError(null);

      try {
        const list = await fetchFollowList({
          targetUserId,
          kind,
        });
        if (seq !== requestSeqRef.current[kind]) return;
        setListsByTab((prev) => ({ ...prev, [kind]: list }));
        setSucceededByTab((prev) => ({ ...prev, [kind]: true }));
        setErrorsByTab((prev) => ({ ...prev, [kind]: null }));
        onListCountSynced?.(kind, list.length);
      } catch (err: any) {
        if (seq !== requestSeqRef.current[kind]) return;
        console.error(`Failed to load ${kind} list:`, err);
        const msg = String(err?.message || 'Could not load list.');
        setErrorsByTab((prev) => ({ ...prev, [kind]: msg }));
        setListsByTab((prev) => ({ ...prev, [kind]: [] }));
        setSucceededByTab((prev) => ({ ...prev, [kind]: false }));
      } finally {
        if (seq === requestSeqRef.current[kind]) {
          setLoadingByTab((prev) => ({ ...prev, [kind]: false }));
        }
      }
    },
    [open, targetUserId, viewerCanSee, isOwner, onListCountSynced]
  );

  const loadPendingRequests = useCallback(async () => {
    if (!open || !isOwner || isPublic || !currentUserId) {
      setFollowRequests([]);
      setRequestsLoading(false);
      setRequestsError(null);
      return;
    }

    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const list = await listFollowRequests();
      setFollowRequests(list);
    } catch (err: any) {
      setRequestsError(err?.message || 'Could not load follow requests.');
      setFollowRequests([]);
    } finally {
      setRequestsLoading(false);
    }
  }, [open, isOwner, isPublic, currentUserId]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setSearchQuery('');
    setActionError(null);
    setConfirmRemoveUser(null);
    setConfirmUnfollowUser(null);
    setShowRequestsView(false);
    setRequestActionError(null);
    setRequestToast(null);
    setListsByTab({ followers: [], following: [] });
    setErrorsByTab({ followers: null, following: null });
    setSucceededByTab({ followers: false, following: false });

    loadList('followers');
    loadList('following');
    loadPendingRequests();
  }, [open, initialTab, targetUserId, loadList, loadPendingRequests]);

  // Refresh Followers list when a follow request is accepted, someone follows me, or window regains focus
  useEffect(() => {
    if (!open || !targetUserId || (!viewerCanSee && !isOwner)) return;

    const handleFollowersEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ userId?: string } | undefined>;
      const eventUserId = customEvt?.detail?.userId;
      if (!eventUserId || eventUserId === targetUserId) {
        loadList('followers');
      }
    };

    const handleNotifEvent = () => {
      if (isOwner) {
        loadList('followers');
        loadPendingRequests();
      }
    };

    const handleWindowFocus = () => {
      loadList('followers');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadList('followers');
      }
    };

    window.addEventListener(FOLLOWERS_REFRESH_EVENT, handleFollowersEvent);
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, handleNotifEvent);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isSupabaseConfigured) {
      channel = supabase.channel(`follow-sheet-${targetUserId}`);
      if (isOwner) {
        channel = channel.on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${targetUserId}`,
          },
          () => {
            loadList('followers');
            loadPendingRequests();
          }
        );
      }
      channel = channel
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'user_follows',
          },
          () => {
            loadList('followers');
          }
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener(FOLLOWERS_REFRESH_EVENT, handleFollowersEvent);
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, handleNotifEvent);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [open, targetUserId, viewerCanSee, isOwner, loadList, loadPendingRequests]);

  const handleSelectTab = (tab: FollowListKind) => {
    setActiveTab(tab);
    if (!loadingByTab[tab] && (!succeededByTab[tab] || errorsByTab[tab])) {
      loadList(tab);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const handleFollowRow = async (row: FollowListUser) => {
    if (busyUserIds[row.id]) return;
    if (!currentUserId) {
      onRequireAuth?.();
      return;
    }
    if (row.id === currentUserId) return;

    setActionError(null);
    setBusyUserIds((prev) => ({ ...prev, [row.id]: true }));

    try {
      const result = await followUser(row.id);
      const nowFollowing = result === 'following';
      const nowRequested = result === 'requested';

      setListsByTab((prev) => ({
        followers: prev.followers.map((u) =>
          u.id === row.id
            ? { ...u, iFollow: nowFollowing, requested: nowRequested }
            : u
        ),
        following: prev.following.map((u) =>
          u.id === row.id
            ? { ...u, iFollow: nowFollowing, requested: nowRequested }
            : u
        ),
      }));

      if (isOwner && nowFollowing) {
        onCountsDelta?.({ followingDelta: 1 });
      }
      onViewerFollowTargetChange?.(row.id, {
        iFollow: nowFollowing,
        requested: nowRequested,
      });
    } catch (err: any) {
      setActionError(err?.message || 'Could not follow user.');
    } finally {
      setBusyUserIds((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }
  };

  const handleConfirmUnfollowOrCancel = async () => {
    if (!confirmUnfollowUser) return;
    const { user: row, mode } = confirmUnfollowUser;
    if (busyUserIds[row.id] || !currentUserId) return;

    const prevFollowing = row.iFollow;
    const prevRequested = row.requested;

    setConfirmUnfollowUser(null);
    setActionError(null);
    setBusyUserIds((prev) => ({ ...prev, [row.id]: true }));

    // Optimistic update
    setListsByTab((prev) => ({
      followers: prev.followers.map((u) =>
        u.id === row.id ? { ...u, iFollow: false, requested: false } : u
      ),
      following: prev.following.map((u) =>
        u.id === row.id ? { ...u, iFollow: false, requested: false } : u
      ),
    }));
    if (isOwner && mode === 'unfollow' && prevFollowing) {
      onCountsDelta?.({ followingDelta: -1 });
    }
    onViewerFollowTargetChange?.(row.id, { iFollow: false, requested: false });

    try {
      await unfollowUser(row.id);
    } catch (err: any) {
      // Roll back on failure
      setListsByTab((prev) => ({
        followers: prev.followers.map((u) =>
          u.id === row.id
            ? { ...u, iFollow: prevFollowing, requested: prevRequested }
            : u
        ),
        following: prev.following.map((u) =>
          u.id === row.id
            ? { ...u, iFollow: prevFollowing, requested: prevRequested }
            : u
        ),
      }));
      if (isOwner && mode === 'unfollow' && prevFollowing) {
        onCountsDelta?.({ followingDelta: 1 });
      }
      onViewerFollowTargetChange?.(row.id, {
        iFollow: prevFollowing,
        requested: prevRequested,
      });
      setActionError(err?.message || 'Could not update follow status.');
    } finally {
      setBusyUserIds((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }
  };

  const handleRowButtonClick = (row: FollowListUser) => {
    if (busyUserIds[row.id]) return;
    if (!currentUserId) {
      onRequireAuth?.();
      return;
    }
    if (row.id === currentUserId) return;

    if (row.iFollow) {
      setConfirmUnfollowUser({ user: row, mode: 'unfollow' });
      return;
    }
    if (row.requested) {
      setConfirmUnfollowUser({ user: row, mode: 'cancel_request' });
      return;
    }
    handleFollowRow(row);
  };

  const handleConfirmRemove = async () => {
    if (!confirmRemoveUser || removingBusy || !isOwner) return;

    const target = confirmRemoveUser;
    const previousFollowers = listsByTab.followers;
    setRemovingBusy(true);
    setActionError(null);

    // Optimistic removal and count decrement
    setListsByTab((prev) => ({
      ...prev,
      followers: prev.followers.filter((u) => u.id !== target.id),
    }));
    onCountsDelta?.({ followersDelta: -1 });
    setConfirmRemoveUser(null);

    try {
      await removeFollower(target.id);
    } catch (err: any) {
      // Roll back on failure
      setListsByTab((prev) => ({
        ...prev,
        followers: previousFollowers,
      }));
      onCountsDelta?.({ followersDelta: 1 });
      setActionError(err?.message || 'Could not remove follower.');
    } finally {
      setRemovingBusy(false);
    }
  };

  const handleRespondToRequest = async (
    req: FollowRequestItem,
    accept: boolean
  ) => {
    if (!req.requesterId || requestBusyIds[req.requesterId]) return;

    const prevRequests = followRequests;
    setRequestActionError(null);
    setRequestBusyIds((prev) => ({ ...prev, [req.requesterId]: true }));

    setFollowRequests((prev) =>
      prev.filter((r) => r.requesterId !== req.requesterId)
    );
    if (accept) {
      onCountsDelta?.({ followersDelta: 1 });
    }

    try {
      await respondFollowRequest(req.requesterId, accept);
      const msg = accept
        ? `${req.username} is now following you`
        : 'Request deleted';
      setRequestToast(msg);
      emitNotificationsRefresh();
      if (accept) {
        await loadList('followers');
        emitFollowersRefresh(targetUserId);
      }
    } catch (err: any) {
      setFollowRequests(prevRequests);
      if (accept) {
        onCountsDelta?.({ followersDelta: -1 });
      }
      setRequestActionError(err?.message || 'Could not update follow request.');
    } finally {
      setRequestBusyIds((prev) => {
        const next = { ...prev };
        delete next[req.requesterId];
        return next;
      });
    }
  };

  if (!open) return null;

  const isPrivateView = (!viewerCanSee && !isOwner) || privateBlocked;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${targetUsername} followers and following`}
      onClick={() => {
        if (confirmUnfollowUser) {
          setConfirmUnfollowUser(null);
        } else if (confirmRemoveUser && !removingBusy) {
          setConfirmRemoveUser(null);
        } else if (!removingBusy) {
          onClose();
        }
      }}
    >
      {/* Sheet / Dialog Panel */}
      <div
        className="relative w-full sm:max-w-md bg-surface-container-lowest border border-outline-variant/25 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[85vh] sm:max-h-[78vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-outline-variant/50" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-2 sm:pt-4 pb-2 border-b border-outline-variant/20">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold truncate">
            {targetUsername || 'Connections'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-outline-variant/20 px-2">
          <button
            type="button"
            onClick={() => handleSelectTab('followers')}
            className={`flex-1 py-2.5 text-center font-label-md text-label-md font-semibold border-b-2 transition-colors ${
              activeTab === 'followers'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Followers
            {succeededByTab.followers
              ? ` (${listsByTab.followers.length})`
              : !errorsByTab.followers && typeof followersCount === 'number'
              ? ` (${followersCount})`
              : ''}
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab('following')}
            className={`flex-1 py-2.5 text-center font-label-md text-label-md font-semibold border-b-2 transition-colors ${
              activeTab === 'following'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Following
            {succeededByTab.following
              ? ` (${listsByTab.following.length})`
              : !errorsByTab.following && typeof followingCount === 'number'
              ? ` (${followingCount})`
              : ''}
          </button>
        </div>

        {/* Private profile guard */}
        {showRequestsView ? (
          <div className="flex-1 overflow-y-auto px-4 py-3 min-h-[280px]">
            <FollowRequestsListView
              requests={followRequests}
              loading={requestsLoading}
              error={requestsError}
              busyIds={requestBusyIds}
              actionError={requestActionError}
              statusMessage={requestToast}
              onRetry={loadPendingRequests}
              onConfirm={(req) => handleRespondToRequest(req, true)}
              onDelete={(req) => handleRespondToRequest(req, false)}
              onBack={() => setShowRequestsView(false)}
              onNavigateProfile={onClose}
            />
          </div>
        ) : isPrivateView ? (
          <div className="p-8 text-center flex flex-col items-center justify-center gap-2.5">
            <span className="material-symbols-outlined text-[36px] text-on-surface-variant">
              lock
            </span>
            <p className="font-headline-sm text-headline-sm text-on-surface font-bold">
              This account is private
            </p>
            <p className="font-body-sm text-body-sm text-on-surface-variant max-w-xs">
              Follow to see their posts and collection
            </p>
          </div>
        ) : (
          <>
            {/* Own Private Profile Pending Follow Requests Link */}
            {isOwner && !isPublic && followRequests.length > 0 && (
              <div className="px-4 pt-2.5 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setRequestToast(null);
                    setRequestActionError(null);
                    setShowRequestsView(true);
                  }}
                  className="w-full px-3.5 py-2 rounded-2xl bg-primary/10 hover:bg-primary/15 border border-primary/20 flex items-center justify-between gap-2 transition-colors text-left"
                >
                  <span className="font-label-md text-xs font-bold text-primary">
                    Follow requests ({followRequests.length})
                  </span>
                  <span className="material-symbols-outlined text-[18px] text-primary">
                    chevron_right
                  </span>
                </button>
              </div>
            )}

            {/* Search box */}
            <div className="px-4 py-3 border-b border-outline-variant/15">
              <div className="relative flex items-center">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant absolute left-3 pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search people..."
                  aria-label="Search followers or following"
                  className="w-full pl-9 pr-9 py-2 rounded-full bg-surface-container-low border border-outline-variant/30 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 w-6 h-6 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                )}
              </div>
              {actionError && (
                <p className="mt-2 font-body-sm text-xs text-error px-1">{actionError}</p>
              )}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 min-h-[240px]">
              {loading ? (
                <div className="space-y-3 animate-pulse" aria-label="Loading list">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 py-1">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 w-28 rounded bg-surface-container-high" />
                          <div className="h-3 w-20 rounded bg-surface-container-high" />
                        </div>
                      </div>
                      <div className="h-8 w-20 rounded-full bg-surface-container-high shrink-0" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-2.5 my-4">
                  <span className="material-symbols-outlined text-[28px] text-error">
                    error_outline
                  </span>
                  <p className="font-body-sm text-body-sm text-on-surface font-medium">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => loadList(activeTab)}
                    className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label-sm font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : hasSucceeded && filteredUsers.length === 0 ? (
                <div className="py-10 px-4 text-center flex flex-col items-center gap-2">
                  <span className="material-symbols-outlined text-[36px] text-on-surface-variant">
                    {searchQuery.trim() ? 'search_off' : 'group'}
                  </span>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    {searchQuery.trim()
                      ? `No results for "${searchQuery.trim()}".`
                      : activeTab === 'followers'
                      ? 'No followers yet'
                      : 'Not following anyone yet.'}
                  </p>
                </div>
              ) : (
                filteredUsers.map((row) => {
                  const isSelfRow = Boolean(currentUserId && currentUserId === row.id);
                  const isBusy = Boolean(busyUserIds[row.id]);
                  const followLabel = row.iFollow
                    ? 'Following'
                    : row.requested
                    ? 'Requested'
                    : row.followsMe
                    ? 'Follow back'
                    : 'Follow';
                  const isOutline = row.iFollow || row.requested;

                  return (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2.5 py-1.5"
                    >
                      <Link
                        to={`/u/${encodeURIComponent(row.username)}`}
                        onClick={onClose}
                        className="flex items-center gap-3 min-w-0 flex-1 group"
                      >
                        <Avatar
                          src={row.avatarUrl}
                          name={row.displayName || row.username}
                          alt={row.username}
                          className="w-11 h-11 text-base"
                          ring
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-label-md text-label-md font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                              {row.username}
                            </span>
                            {isOwner && row.followsMe && (
                              <span className="px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-[10px] font-semibold shrink-0">
                                Follows you
                              </span>
                            )}
                          </div>
                          {row.displayName &&
                            row.displayName.toLowerCase() !== row.username.toLowerCase() && (
                              <p className="font-body-sm text-xs text-on-surface-variant truncate">
                                {row.displayName}
                              </p>
                            )}
                        </div>
                      </Link>

                      {!isSelfRow && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRowButtonClick(row)}
                            className={`px-3.5 py-1.5 rounded-full font-label-sm text-xs font-semibold transition-colors disabled:opacity-60 ${
                              isOutline
                                ? 'bg-transparent text-on-surface border border-outline-variant/60 hover:bg-surface-container'
                                : 'bg-primary text-on-primary hover:opacity-95'
                            }`}
                          >
                            {isBusy ? '...' : followLabel}
                          </button>

                          {isOwner && activeTab === 'followers' && (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveUser(row)}
                              className="px-3 py-1.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-on-surface-variant hover:text-error hover:border-error/40 font-label-sm text-xs font-semibold transition-colors"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* Confirm Unfollow / Cancel Follow Request Dialog */}
        {confirmUnfollowUser && (
          <div
            className="absolute inset-0 z-10 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label={
              confirmUnfollowUser.mode === 'cancel_request'
                ? 'Cancel follow request'
                : 'Unfollow user'
            }
            onClick={() => setConfirmUnfollowUser(null)}
          >
            <div
              className="w-full max-w-xs rounded-2xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-xl space-y-3 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-headline-sm text-base font-bold text-on-surface">
                {confirmUnfollowUser.mode === 'cancel_request'
                  ? 'Cancel follow request?'
                  : `Unfollow ${confirmUnfollowUser.user.username}?`}
              </h3>
              <p className="font-body-sm text-xs text-on-surface-variant">
                {confirmUnfollowUser.mode === 'cancel_request'
                  ? `Cancel your pending follow request to ${confirmUnfollowUser.user.username}?`
                  : `You will no longer see ${confirmUnfollowUser.user.username}'s follower-only posts.`}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmUnfollowUser(null)}
                  className="flex-1 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold hover:bg-surface-container-high transition-colors"
                >
                  Keep
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUnfollowOrCancel}
                  className="flex-1 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold hover:opacity-95 transition-opacity"
                >
                  {confirmUnfollowUser.mode === 'cancel_request'
                    ? 'Cancel request'
                    : 'Unfollow'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirm Remove Follower Dialog */}
        {confirmRemoveUser && (
          <div
            className="absolute inset-0 z-10 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="Confirm remove follower"
            onClick={() => {
              if (!removingBusy) setConfirmRemoveUser(null);
            }}
          >
            <div
              className="w-full max-w-xs rounded-2xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-xl space-y-3 text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-11 h-11 rounded-full bg-error-container/40 text-error flex items-center justify-center mx-auto">
                <span className="material-symbols-outlined text-[22px]">person_remove</span>
              </div>
              <h3 className="font-headline-sm text-base font-bold text-on-surface">
                Remove follower?
              </h3>
              <p className="font-body-sm text-xs text-on-surface-variant">
                WildDex won&apos;t tell {confirmRemoveUser.username} they were removed from your followers.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={removingBusy}
                  onClick={() => setConfirmRemoveUser(null)}
                  className="flex-1 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold hover:bg-surface-container-high transition-colors disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={removingBusy}
                  onClick={handleConfirmRemove}
                  className="flex-1 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold hover:opacity-95 transition-opacity disabled:opacity-60"
                >
                  {removingBusy ? 'Removing...' : 'Remove'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
