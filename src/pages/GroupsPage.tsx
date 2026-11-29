import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { GroupCard } from '../components/groups/GroupCard';
import { GroupLeaveModal } from '../components/groups/GroupLeaveModal';
import {
  InterestGroupItem,
  joinGroup,
  leaveGroup,
  listGroups,
  matchGroupsToInterests,
} from '../services/groupsService';
import { fetchMyUserPrivate } from '../services/userPrivateService';

type GroupsTab = 'all' | 'mine';

interface ActionErrorState {
  message: string;
  group: InterestGroupItem;
  action: 'join' | 'leave';
}

export const GroupsPage: React.FC = () => {
  const { currentUser, userProfile } = useAuth();

  const [groups, setGroups] = useState<InterestGroupItem[]>([]);
  const [userInterests, setUserInterests] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<GroupsTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [pendingIds, setPendingIds] = useState<Record<string, boolean>>({});
  const [leaveTarget, setLeaveTarget] = useState<InterestGroupItem | null>(null);
  const [actionError, setActionError] = useState<ActionErrorState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadData = useCallback(async () => {
    if (!currentUser) {
      setGroups([]);
      setUserInterests([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    setActionError(null);

    try {
      const [loadedGroups, privateData] = await Promise.all([
        listGroups(),
        fetchMyUserPrivate().catch(() => null),
      ]);
      setGroups(loadedGroups);
      if (privateData && Array.isArray(privateData.interests)) {
        setUserInterests(privateData.interests);
      } else if (Array.isArray(userProfile?.interests)) {
        setUserInterests(userProfile.interests);
      } else {
        setUserInterests([]);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Could not load interest groups right now.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, userProfile?.interests]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const recommendedGroups = useMemo(
    () => matchGroupsToInterests(groups, userInterests, 3),
    [groups, userInterests]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter((group) => {
      if (activeTab === 'mine' && !group.isMember) {
        return false;
      }
      if (!q) return true;
      return (
        group.name.toLowerCase().includes(q) ||
        group.description.toLowerCase().includes(q)
      );
    });
  }, [groups, activeTab, searchQuery]);

  const handleJoin = async (target: InterestGroupItem) => {
    if (pendingIds[target.id]) return;

    setActionError(null);
    const prevIsMember = target.isMember;
    const prevMemberCount = target.memberCount;

    setPendingIds((prev) => ({ ...prev, [target.id]: true }));
    setGroups((prev) =>
      prev.map((g) =>
        g.id === target.id
          ? {
              ...g,
              isMember: true,
              memberCount: g.isMember ? g.memberCount : g.memberCount + 1,
            }
          : g
      )
    );

    try {
      await joinGroup(target.id);
      setToast(`Joined ${target.name}`);
    } catch (err: unknown) {
      setGroups((prev) =>
        prev.map((g) =>
          g.id === target.id
            ? {
                ...g,
                isMember: prevIsMember,
                memberCount: prevMemberCount,
              }
            : g
        )
      );
      setActionError({
        message:
          err instanceof Error ? err.message : `Could not join ${target.name}.`,
        group: target,
        action: 'join',
      });
    } finally {
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
  };

  const handleConfirmLeave = async () => {
    const target = leaveTarget;
    if (!target || pendingIds[target.id]) return;

    setLeaveTarget(null);
    setActionError(null);
    const prevIsMember = target.isMember;
    const prevMemberCount = target.memberCount;

    setPendingIds((prev) => ({ ...prev, [target.id]: true }));
    setGroups((prev) =>
      prev.map((g) =>
        g.id === target.id
          ? {
              ...g,
              isMember: false,
              memberCount: Math.max(0, g.memberCount - 1),
            }
          : g
      )
    );

    try {
      await leaveGroup(target.id);
      setToast(`Left ${target.name}`);
    } catch (err: unknown) {
      setGroups((prev) =>
        prev.map((g) =>
          g.id === target.id
            ? {
                ...g,
                isMember: prevIsMember,
                memberCount: prevMemberCount,
              }
            : g
        )
      );
      setActionError({
        message:
          err instanceof Error ? err.message : `Could not leave ${target.name}.`,
        group: target,
        action: 'leave',
      });
    } finally {
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
  };

  const handleRetryAction = () => {
    if (!actionError) return;
    const { group, action } = actionError;
    setActionError(null);
    if (action === 'join') {
      handleJoin(group);
    } else {
      setLeaveTarget(group);
    }
  };

  if (!currentUser) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pb-12 pt-4">
        <AuthPromptCard
          title="Sign in to join interest groups"
          description="Join rooms for your favorite nature hobbies, meet people with similar interests, and follow group discussions."
          icon="groups"
        />
      </div>
    );
  }

  const showRecommended =
    !loading &&
    !error &&
    activeTab === 'all' &&
    !searchQuery.trim() &&
    recommendedGroups.length > 0;

  return (
    <div className="flex flex-col w-full min-w-0 max-w-5xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-5">
      {/* Page Title */}
      <div className="space-y-1 min-w-0">
        <h1 className="font-headline-sm sm:font-headline-md text-primary font-bold">
          Interest groups
        </h1>
        <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
          Join rooms built around one nature hobby to share sightings and learn together.
        </p>
      </div>

      {/* Action Error Banner with Retry */}
      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-error-container/35 border border-error/35 flex flex-wrap items-center justify-between gap-2.5 text-sm text-on-surface"
        >
          <span className="font-medium min-w-0 break-words flex-1">
            {actionError.message}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRetryAction}
              className="px-4 py-1.5 min-h-[40px] rounded-full bg-error text-on-error font-label-md text-xs font-semibold shadow-sm"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Groups for you (up to 3 matched to user_private.interests) */}
      {showRecommended && (
        <section aria-labelledby="groups-for-you-heading" className="space-y-3 min-w-0">
          <div className="space-y-0.5 min-w-0">
            <h2
              id="groups-for-you-heading"
              className="font-headline-sm text-base sm:text-lg text-on-surface font-bold"
            >
              Groups for you
            </h2>
            <p className="font-body-sm text-xs text-on-surface-variant">
              Matched to your saved interests
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recommendedGroups.map((group) => (
              <GroupCard
                key={`rec-${group.id}`}
                group={group}
                busy={Boolean(pendingIds[group.id])}
                onJoin={handleJoin}
                onRequestLeave={setLeaveTarget}
              />
            ))}
          </div>
        </section>
      )}

      {/* Tabs & Search */}
      {!loading && !error && groups.length > 0 && (
        <div className="space-y-3 min-w-0">
          <div
            role="tablist"
            aria-label="Filter interest groups"
            className="flex items-center gap-1 p-1 rounded-2xl bg-surface-container-low border border-outline-variant/25"
          >
            {(
              [
                { id: 'all', label: 'All groups' },
                { id: 'mine', label: 'My groups' },
              ] as { id: GroupsTab; label: string }[]
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 px-3 py-2 min-h-[44px] rounded-xl font-label-md text-xs sm:text-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-primary text-on-primary font-semibold shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search groups by name or topic..."
              aria-label="Search groups"
              className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container absolute right-1 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-4 animate-pulse" aria-label="Loading interest groups">
          <div className="h-11 w-full rounded-2xl bg-surface-container-high" />
          <div className="h-11 w-full rounded-xl bg-surface-container-high" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/20 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-surface-container-high shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-2/3 rounded bg-surface-container-high" />
                    <div className="h-3.5 w-full rounded bg-surface-container-high" />
                    <div className="h-3.5 w-4/5 rounded bg-surface-container-high" />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-outline-variant/15">
                  <div className="h-3 w-32 rounded bg-surface-container-high" />
                  <div className="h-10 w-20 rounded-full bg-surface-container-high" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Initial Load Error with Retry */}
      {!loading && error && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-body-md text-on-surface font-medium max-w-md">
            {error}
          </p>
          <button
            type="button"
            onClick={loadData}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty States */}
      {!loading && !error && groups.length === 0 && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              groups
            </span>
          </div>
          <p className="font-body-md text-body-md text-on-surface font-medium">
            No interest groups are available yet.
          </p>
          <button
            type="button"
            onClick={loadData}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-primary font-label-md font-semibold"
          >
            Refresh
          </button>
        </div>
      )}

      {!loading && !error && groups.length > 0 && filteredGroups.length === 0 && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <p className="font-body-md text-body-md text-on-surface-variant">
            {searchQuery.trim()
              ? 'No groups match your search.'
              : activeTab === 'mine'
              ? 'You have not joined any groups yet.'
              : 'No groups found.'}
          </p>
          {searchQuery.trim() ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-primary font-label-md font-semibold"
            >
              Clear search
            </button>
          ) : activeTab === 'mine' ? (
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
            >
              Browse all groups
            </button>
          ) : null}
        </div>
      )}

      {/* Group Cards Grid */}
      {!loading && !error && filteredGroups.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredGroups.map((group) => (
            <GroupCard
              key={group.id}
              group={group}
              busy={Boolean(pendingIds[group.id])}
              onJoin={handleJoin}
              onRequestLeave={setLeaveTarget}
            />
          ))}
        </div>
      )}

      {/* Leave Confirmation Dialog */}
      <GroupLeaveModal
        group={leaveTarget}
        busy={leaveTarget ? Boolean(pendingIds[leaveTarget.id]) : false}
        onCancel={() => setLeaveTarget(null)}
        onConfirm={handleConfirmLeave}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};
