import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { Avatar } from '../components/common/Avatar';
import { FollowRequestsListView } from '../components/notifications/FollowRequestsListView';
import { formatRelativeTime } from '../services/communityService';
import { emitFollowersRefresh, followUser } from '../services/publicProfileService';
import {
  AppNotification,
  FollowRequestItem,
  emitNotificationsRefresh,
  listFollowRequests,
  listNotifications,
  markNotificationsRead,
  respondFollowRequest,
} from '../services/notificationsService';

const PAGE_SIZE = 30;

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, loading: authLoading } = useAuth();

  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [showRequestsView, setShowRequestsView] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const [requestBusyIds, setRequestBusyIds] = useState<Record<string, boolean>>({});
  const [notifFollowBusyIds, setNotifFollowBusyIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const loadInitialData = useCallback(async () => {
    if (!currentUser) return;

    setLoading(true);
    setRequestsLoading(true);
    setError(null);
    setRequestsError(null);
    setLoadMoreError(null);
    setActionError(null);

    const [requestsRes, notificationsRes] = await Promise.allSettled([
      listFollowRequests(),
      listNotifications(PAGE_SIZE, 0),
    ]);

    if (requestsRes.status === 'fulfilled') {
      setFollowRequests(requestsRes.value);
    } else {
      setRequestsError(
        requestsRes.reason?.message || 'Could not load follow requests.'
      );
      setFollowRequests([]);
    }
    setRequestsLoading(false);

    if (notificationsRes.status === 'fulfilled') {
      const list = notificationsRes.value;
      setNotifications(list);
      setHasMore(list.length === PAGE_SIZE);
    } else {
      setError(
        notificationsRes.reason?.message || 'Could not load notifications.'
      );
      setNotifications([]);
      setHasMore(false);
    }
    setLoading(false);

    try {
      await markNotificationsRead();
      emitNotificationsRefresh(0);
    } catch {
      emitNotificationsRefresh(0);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      loadInitialData();
    } else {
      setFollowRequests([]);
      setNotifications([]);
      setShowRequestsView(false);
      setError(null);
      setRequestsError(null);
    }
  }, [currentUser?.id, loadInitialData]);

  const handleLoadMore = async () => {
    if (!currentUser || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const nextRows = await listNotifications(PAGE_SIZE, notifications.length);
      setNotifications((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        const uniqueNext = nextRows.filter((n) => !seen.has(n.id));
        return [...prev, ...uniqueNext];
      });
      setHasMore(nextRows.length === PAGE_SIZE);
    } catch (err: any) {
      setLoadMoreError(err?.message || 'Could not load more notifications.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleRetryRequests = async () => {
    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const rows = await listFollowRequests();
      setFollowRequests(rows);
    } catch (err: any) {
      setRequestsError(err?.message || 'Could not load follow requests.');
    } finally {
      setRequestsLoading(false);
    }
  };

  const handleRespondToRequest = async (params: {
    requesterId: string;
    username: string;
    accept: boolean;
  }) => {
    const { requesterId, username, accept } = params;
    if (!requesterId || requestBusyIds[requesterId]) return;

    const prevRequests = followRequests;
    const prevNotifications = notifications;

    setActionError(null);
    setRequestBusyIds((prev) => ({ ...prev, [requesterId]: true }));

    // Optimistic removal from requests list & update matching notification row immediately
    setFollowRequests((prev) => prev.filter((r) => r.requesterId !== requesterId));
    setNotifications((prev) =>
      prev.map((n) => {
        if (n.type === 'follow_request' && n.actorId === requesterId) {
          return {
            ...n,
            requestPending: false,
            type: accept ? 'new_follower' : n.type,
          };
        }
        return n;
      })
    );

    try {
      await respondFollowRequest(requesterId, accept);
      showToast(accept ? `${username} is now following you` : 'Request deleted');
      emitNotificationsRefresh();
      if (accept) {
        emitFollowersRefresh(currentUser?.id);
      }
    } catch (err: any) {
      // Roll back on error
      setFollowRequests(prevRequests);
      setNotifications(prevNotifications);
      setActionError(err?.message || 'Could not update follow request.');
    } finally {
      setRequestBusyIds((prev) => {
        const next = { ...prev };
        delete next[requesterId];
        return next;
      });
    }
  };

  const handleFollowBackFromNotification = async (
    e: React.MouseEvent,
    notif: AppNotification
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (!notif.actorId || notifFollowBusyIds[notif.id]) return;

    const prevNotifications = notifications;
    setActionError(null);
    setNotifFollowBusyIds((prev) => ({ ...prev, [notif.id]: true }));

    try {
      const status = await followUser(notif.actorId);
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === notif.id || n.actorId === notif.actorId
            ? {
                ...n,
                iFollow: status === 'following',
                outgoingRequested: status === 'requested',
              }
            : n
        )
      );
      showToast(
        status === 'following'
          ? `Following ${notif.username}`
          : `Follow request sent to ${notif.username}`
      );
    } catch (err: any) {
      setNotifications(prevNotifications);
      setActionError(err?.message || 'Could not follow back.');
    } finally {
      setNotifFollowBusyIds((prev) => {
        const next = { ...prev };
        delete next[notif.id];
        return next;
      });
    }
  };

  if (authLoading) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pt-4 pb-16 space-y-3 animate-pulse">
        <div className="h-7 w-40 rounded bg-surface-container-high" />
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="flex items-center gap-3 py-2">
            <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-3/4 rounded bg-surface-container-high" />
              <div className="h-3 w-20 rounded bg-surface-container-high" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pt-6 pb-16">
        <AuthPromptCard
          title="Sign in to view notifications"
          description="See new followers, follow requests, and accepted requests when you sign in."
          icon="notifications"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full px-3 sm:px-margin pt-3 pb-16">
      {/* Toast Message */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-inverse-surface text-inverse-on-surface font-label-md text-xs sm:text-label-md shadow-xl flex items-center gap-2 max-w-[92vw]">
          <span className="material-symbols-outlined text-[18px] text-primary-fixed shrink-0">
            check_circle
          </span>
          <span className="truncate">{toast}</span>
        </div>
      )}

      <div className="w-full max-w-2xl mx-auto">
        {showRequestsView ? (
          <FollowRequestsListView
            requests={followRequests}
            loading={requestsLoading}
            error={requestsError}
            busyIds={requestBusyIds}
            actionError={actionError}
            statusMessage={toast}
            onRetry={handleRetryRequests}
            onConfirm={(req) =>
              handleRespondToRequest({
                requesterId: req.requesterId,
                username: req.username,
                accept: true,
              })
            }
            onDelete={(req) =>
              handleRespondToRequest({
                requesterId: req.requesterId,
                username: req.username,
                accept: false,
              })
            }
            onBack={() => setShowRequestsView(false)}
          />
        ) : (
          <div className="space-y-4">
            {/* Page Header */}
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-headline-md text-headline-md text-primary font-bold">
                Notifications
              </h1>
            </div>

            {actionError && (
              <div className="p-3 rounded-xl bg-error-container/25 border border-error/30 text-xs font-medium text-error">
                {actionError}
              </div>
            )}

            {/* Follow Requests Error (non-blocking) */}
            {!requestsLoading && requestsError && (
              <div className="p-3.5 rounded-2xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2">
                <p className="font-body-sm text-xs text-error">{requestsError}</p>
                <button
                  type="button"
                  onClick={handleRetryRequests}
                  className="px-3 py-1 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Top "Follow requests" Banner Row when follow requests exist */}
            {!requestsLoading && followRequests.length > 0 && (
              <button
                type="button"
                onClick={() => setShowRequestsView(true)}
                className="w-full p-3.5 rounded-2xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/25 shadow-sm flex items-center justify-between gap-3 text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="relative shrink-0">
                    <Avatar
                      src={followRequests[0].avatarUrl}
                      name={
                        followRequests[0].displayName || followRequests[0].username
                      }
                      alt={followRequests[0].username}
                      size="md"
                      ring
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-label-lg text-sm font-bold text-on-surface">
                        Follow requests
                      </span>
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-error text-on-error text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                        {followRequests.length}
                      </span>
                    </div>
                    <p className="font-body-sm text-xs text-on-surface-variant truncate">
                      {followRequests.length === 1
                        ? `${followRequests[0].username} wants to follow you`
                        : `${followRequests[0].username} + ${
                            followRequests.length - 1
                          } more`}
                    </p>
                  </div>
                </div>
                <span className="material-symbols-outlined text-[20px] text-on-surface-variant shrink-0">
                  chevron_right
                </span>
              </button>
            )}

            {/* Loading Skeletons */}
            {loading && (
              <div
                className="space-y-2.5 animate-pulse"
                aria-label="Loading notifications"
              >
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-surface-container-low"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="h-3.5 w-3/4 rounded bg-surface-container-high" />
                        <div className="h-3 w-20 rounded bg-surface-container-high" />
                      </div>
                    </div>
                    <div className="h-8 w-20 rounded-full bg-surface-container-high shrink-0" />
                  </div>
                ))}
              </div>
            )}

            {/* Main Error State */}
            {!loading && error && (
              <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
                <span className="material-symbols-outlined text-[32px] text-error">
                  error_outline
                </span>
                <p className="font-body-md text-sm text-on-surface font-medium">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={loadInitialData}
                  className="px-5 py-2 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Empty State */}
            {!loading &&
              !error &&
              notifications.length === 0 &&
              followRequests.length === 0 && (
                <div className="p-10 rounded-3xl bg-surface-container-low border border-outline-variant/20 text-center flex flex-col items-center gap-2.5">
                  <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant mb-1">
                    <span className="material-symbols-outlined text-[26px]">
                      notifications_none
                    </span>
                  </div>
                  <p className="font-body-md text-sm text-on-surface-variant max-w-xs leading-relaxed">
                    No notifications yet. When someone follows you, you will see it here.
                  </p>
                </div>
              )}

            {/* Notifications Feed */}
            {!loading && !error && notifications.length > 0 && (
              <div className="space-y-2">
                <ul className="space-y-2" aria-label="Notifications list">
                  {notifications.map((item) => {
                    const isUnread = !item.readAt;
                    const profileHref = `/u/${encodeURIComponent(item.username)}`;
                    const reqBusy = Boolean(requestBusyIds[item.actorId]);
                    const followBusy = Boolean(notifFollowBusyIds[item.id]);

                    let messageSuffix = 'started following you';
                    if (item.type === 'follow_request') {
                      messageSuffix = 'requested to follow you';
                    } else if (item.type === 'request_accepted') {
                      messageSuffix = 'accepted your follow request';
                    }

                    return (
                      <li
                        key={item.id}
                        onClick={() => navigate(profileHref)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(profileHref);
                          }
                        }}
                        className={`p-3 rounded-2xl border transition-colors cursor-pointer flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                          isUnread
                            ? 'bg-primary/10 border-primary/25 hover:bg-primary/15'
                            : 'bg-surface-container-low border-outline-variant/20 hover:bg-surface-container'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <Avatar
                            src={item.avatarUrl}
                            name={item.displayName || item.username}
                            alt={item.username}
                            size="md"
                            ring
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-body-sm text-xs sm:text-sm text-on-surface leading-snug break-words">
                              <span className="font-bold">{item.username}</span>{' '}
                              <span>{messageSuffix}</span>
                            </p>
                            {item.createdAt && (
                              <p className="font-label-sm text-[11px] text-on-surface-variant mt-0.5">
                                {formatRelativeTime(item.createdAt)}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Contextual Right-Side Actions */}
                        <div
                          className="flex items-center gap-1.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {item.type === 'follow_request' && item.requestPending && (
                            <>
                              <button
                                type="button"
                                disabled={reqBusy}
                                onClick={() =>
                                  handleRespondToRequest({
                                    requesterId: item.actorId,
                                    username: item.username,
                                    accept: true,
                                  })
                                }
                                className="min-h-[34px] px-3 py-1 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                disabled={reqBusy}
                                onClick={() =>
                                  handleRespondToRequest({
                                    requesterId: item.actorId,
                                    username: item.username,
                                    accept: false,
                                  })
                                }
                                className="min-h-[34px] px-3 py-1 rounded-full bg-surface-container text-on-surface border border-outline-variant/40 hover:bg-surface-container-high font-label-sm text-xs font-semibold disabled:opacity-60"
                              >
                                Delete
                              </button>
                            </>
                          )}

                          {item.type === 'new_follower' &&
                            !item.iFollow &&
                            !item.outgoingRequested && (
                              <button
                                type="button"
                                disabled={followBusy}
                                onClick={(e) =>
                                  handleFollowBackFromNotification(e, item)
                                }
                                className="min-h-[34px] px-3.5 py-1 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
                              >
                                {followBusy ? '...' : 'Follow back'}
                              </button>
                            )}

                          {item.type === 'new_follower' && item.outgoingRequested && (
                            <span className="px-3 py-1 rounded-full border border-outline-variant/50 text-on-surface-variant font-label-sm text-xs font-semibold">
                              Requested
                            </span>
                          )}

                          {item.type === 'request_accepted' && (
                            <Link
                              to={profileHref}
                              onClick={(e) => e.stopPropagation()}
                              className="min-h-[34px] inline-flex items-center px-3 py-1 rounded-full bg-surface-container text-primary hover:bg-surface-container-high font-label-sm text-xs font-semibold whitespace-nowrap"
                            >
                              View profile
                            </Link>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {loadMoreError && (
                  <div className="p-3 rounded-xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2">
                    <p className="font-body-sm text-xs text-error">
                      {loadMoreError}
                    </p>
                    <button
                      type="button"
                      onClick={handleLoadMore}
                      className="px-3 py-1 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {hasMore && (
                  <div className="pt-2 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={handleLoadMore}
                      className="min-h-[40px] px-6 py-2 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-xs sm:text-sm font-semibold border border-outline-variant/30 transition-colors disabled:opacity-60"
                    >
                      {loadingMore ? 'Loading...' : 'Load more'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
