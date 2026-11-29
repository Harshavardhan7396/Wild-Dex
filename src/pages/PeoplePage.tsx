import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { Avatar } from '../components/common/Avatar';
import {
  PersonSearchResult,
  followUser,
  searchPeople,
  unfollowUser,
} from '../services/publicProfileService';

const RECENT_SEARCHES_KEY = 'wilddex_recent_people_searches';
const MAX_RECENT_SEARCHES = 8;

interface RecentPersonEntry {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isPublic: boolean;
}

function loadRecentSearches(): RecentPersonEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.username === 'string' && item.username.trim())
      .slice(0, MAX_RECENT_SEARCHES)
      .map((item) => ({
        id: String(item.id || ''),
        username: String(item.username),
        displayName: String(item.displayName || ''),
        avatarUrl: String(item.avatarUrl || ''),
        isPublic: item.isPublic !== false,
      }));
  } catch {
    return [];
  }
}

function saveRecentSearches(entries: RecentPersonEntry[]): void {
  try {
    localStorage.setItem(
      RECENT_SEARCHES_KEY,
      JSON.stringify(entries.slice(0, MAX_RECENT_SEARCHES))
    );
  } catch {
    // Ignore localStorage quota/privacy mode errors
  }
}

export const PeoplePage: React.FC = () => {
  const { currentUser, loading: authLoading, setAuthModalOpen } = useAuth();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [results, setResults] = useState<PersonSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const [recentSearches, setRecentSearches] = useState<RecentPersonEntry[]>(() =>
    loadRecentSearches()
  );

  const [busyUserIds, setBusyUserIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmUnfollowTarget, setConfirmUnfollowTarget] = useState<{
    person: PersonSearchResult;
    mode: 'unfollow' | 'cancel_request';
  } | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  // Autofocus search box when signed-in page mounts
  useEffect(() => {
    if (!authLoading && currentUser) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [authLoading, currentUser]);

  // 300ms debounce, cancel any active request immediately when typing changes
  useEffect(() => {
    const trimmed = query.trim();

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    if (trimmed.length < 2) {
      requestSeqRef.current += 1;
      setDebouncedQuery('');
      setResults([]);
      setError(null);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [query]);

  // Execute search RPC when debouncedQuery updates (>= 2 chars)
  useEffect(() => {
    if (!currentUser || debouncedQuery.length < 2) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    const run = async () => {
      setLoading(true);
      setError(null);
      setActionError(null);

      try {
        const people = await searchPeople(debouncedQuery, controller.signal);
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setResults(people);
      } catch (err: any) {
        if (
          err?.name === 'AbortError' ||
          controller.signal.aborted ||
          seq !== requestSeqRef.current
        ) {
          return;
        }
        setError(err?.message || 'Could not search people.');
        setResults([]);
      } finally {
        if (!controller.signal.aborted && seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    };

    run();

    return () => {
      controller.abort();
    };
  }, [currentUser, debouncedQuery, retryCounter]);

  const handleOpenProfile = useCallback((entry: RecentPersonEntry) => {
    setRecentSearches((prev) => {
      const filtered = prev.filter(
        (item) =>
          item.username.toLowerCase() !== entry.username.toLowerCase() &&
          (!entry.id || item.id !== entry.id)
      );
      const updated = [
        {
          id: entry.id,
          username: entry.username,
          displayName: entry.displayName,
          avatarUrl: entry.avatarUrl,
          isPublic: entry.isPublic,
        },
        ...filtered,
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(updated);
      return updated;
    });
  }, []);

  const handleRemoveRecent = (usernameToRemove: string) => {
    setRecentSearches((prev) => {
      const updated = prev.filter(
        (item) => item.username.toLowerCase() !== usernameToRemove.toLowerCase()
      );
      saveRecentSearches(updated);
      return updated;
    });
  };

  const handleClearAllRecent = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {}
  };

  const handleClearInput = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    requestSeqRef.current += 1;
    setQuery('');
    setDebouncedQuery('');
    setResults([]);
    setError(null);
    setActionError(null);
    setLoading(false);
    inputRef.current?.focus();
  };

  const handleRetry = () => {
    setRetryCounter((c) => c + 1);
  };

  const handleFollowPerson = async (person: PersonSearchResult) => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!person.id || person.id === currentUser.id || busyUserIds[person.id]) return;

    setActionError(null);
    setBusyUserIds((prev) => ({ ...prev, [person.id]: true }));

    try {
      const status = await followUser(person.id);
      const nowFollowing = status === 'following';
      const nowRequested = status === 'requested';

      setResults((prev) =>
        prev.map((row) =>
          row.id === person.id
            ? { ...row, iFollow: nowFollowing, requested: nowRequested }
            : row
        )
      );
    } catch (err: any) {
      setActionError(err?.message || 'Could not follow account.');
    } finally {
      setBusyUserIds((prev) => {
        const next = { ...prev };
        delete next[person.id];
        return next;
      });
    }
  };

  const handleConfirmUnfollowOrCancel = async () => {
    if (!confirmUnfollowTarget || !currentUser) return;
    const { person } = confirmUnfollowTarget;
    if (!person.id || busyUserIds[person.id]) return;

    const prevFollowing = person.iFollow;
    const prevRequested = person.requested;

    setConfirmUnfollowTarget(null);
    setActionError(null);
    setBusyUserIds((prev) => ({ ...prev, [person.id]: true }));

    setResults((prev) =>
      prev.map((row) =>
        row.id === person.id ? { ...row, iFollow: false, requested: false } : row
      )
    );

    try {
      await unfollowUser(person.id);
    } catch (err: any) {
      setResults((prev) =>
        prev.map((row) =>
          row.id === person.id
            ? { ...row, iFollow: prevFollowing, requested: prevRequested }
            : row
        )
      );
      setActionError(err?.message || 'Could not update follow status.');
    } finally {
      setBusyUserIds((prev) => {
        const next = { ...prev };
        delete next[person.id];
        return next;
      });
    }
  };

  const handleFollowButtonClick = (
    e: React.MouseEvent,
    person: PersonSearchResult
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (busyUserIds[person.id]) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    if (person.id === currentUser.id) return;

    if (person.iFollow) {
      setConfirmUnfollowTarget({ person, mode: 'unfollow' });
      return;
    }
    if (person.requested) {
      setConfirmUnfollowTarget({ person, mode: 'cancel_request' });
      return;
    }
    handleFollowPerson(person);
  };

  if (authLoading) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pt-4 pb-24 space-y-3 animate-pulse">
        <div className="h-12 rounded-full bg-surface-container-high" />
        <div className="space-y-2.5 pt-2">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-center gap-3 p-2">
              <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-32 rounded bg-surface-container-high" />
                <div className="h-3 w-24 rounded bg-surface-container-high" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pt-6 pb-16">
        <AuthPromptCard
          title="Sign in to find people"
          description="Sign in to search accounts, follow naturalists, and see their profiles."
          icon="person_search"
        />
      </div>
    );
  }

  const trimmedQuery = query.trim();
  const showRecent = trimmedQuery.length === 0 && recentSearches.length > 0;
  const showMinCharsHint = trimmedQuery.length === 1;
  const showSearchResults = trimmedQuery.length >= 2 && debouncedQuery.length >= 2;

  return (
    <div className="flex flex-col w-full min-h-[calc(100dvh-5rem)] pb-28 scroll-pb-28">
      {/* Sticky top search box so mobile keyboard never pushes results below the fold */}
      <div className="sticky top-16 z-20 bg-surface/95 backdrop-blur-md px-3 sm:px-margin pt-2.5 pb-2.5 border-b border-outline-variant/15">
        <div className="max-w-2xl mx-auto space-y-2">
          <div className="relative flex items-center">
            <span
              className="material-symbols-outlined text-[22px] text-on-surface-variant absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people"
              aria-label="Search people"
              autoFocus
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="w-full min-h-[48px] pl-11 pr-11 py-2.5 rounded-full bg-surface-container-lowest border border-outline-variant/40 text-base text-on-surface placeholder:text-on-surface-variant/75 shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-colors"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={handleClearInput}
                aria-label="Clear search"
                className="absolute right-1.5 w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                <span className="material-symbols-outlined text-[19px]">close</span>
              </button>
            )}
          </div>

          {actionError && (
            <p className="font-body-sm text-xs text-error px-2">{actionError}</p>
          )}
        </div>
      </div>

      {/* Results & Recent Searches Body */}
      <div className="flex-1 px-3 sm:px-margin pt-3">
        <div className="max-w-2xl mx-auto">
          {/* Recent searches (before typing; hidden if empty) */}
          {showRecent && (
            <section aria-label="Recent searches" className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <h1 className="font-headline-sm text-sm font-bold text-on-surface">
                  Recent searches
                </h1>
                <button
                  type="button"
                  onClick={handleClearAllRecent}
                  className="font-label-sm text-xs font-semibold text-primary hover:underline py-1 px-1.5"
                >
                  Clear all
                </button>
              </div>

              <ul className="divide-y divide-outline-variant/15">
                {recentSearches.map((item) => (
                  <li
                    key={`${item.id}-${item.username}`}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <Link
                      to={`/u/${encodeURIComponent(item.username)}`}
                      onClick={() => handleOpenProfile(item)}
                      className="flex items-center gap-3 min-w-0 flex-1 py-1 px-1 rounded-xl hover:bg-surface-container-low transition-colors group"
                    >
                      <Avatar
                        src={item.avatarUrl}
                        name={item.displayName || item.username}
                        alt={item.username}
                        size="md"
                        ring
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-label-md text-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                            {item.username}
                          </span>
                          {!item.isPublic && (
                            <span
                              className="material-symbols-outlined text-[14px] text-on-surface-variant shrink-0"
                              title="Private account"
                              aria-label="Private account"
                            >
                              lock
                            </span>
                          )}
                        </div>
                        {item.displayName && (
                          <p className="font-body-sm text-xs text-on-surface-variant truncate">
                            {item.displayName}
                          </p>
                        )}
                      </div>
                    </Link>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleRemoveRecent(item.username);
                      }}
                      aria-label={`Remove ${item.username} from recent searches`}
                      className="w-10 h-10 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]">close</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Subtle prompt when fewer than 2 characters typed and no recent searches */}
          {trimmedQuery.length === 0 && recentSearches.length === 0 && (
            <div className="py-12 px-4 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant mb-1">
                <span className="material-symbols-outlined text-[24px]">
                  person_search
                </span>
              </div>
              <p className="font-headline-sm text-base font-bold text-on-surface">
                Find naturalists
              </p>
              <p className="font-body-sm text-xs text-on-surface-variant max-w-xs">
                Type at least 2 characters to search by username or display name.
              </p>
            </div>
          )}

          {/* 1-character hint */}
          {showMinCharsHint && (
            <p className="py-6 text-center font-body-sm text-xs text-on-surface-variant">
              Type at least 2 characters to search.
            </p>
          )}

          {/* Loading skeletons (round photo + two lines) */}
          {trimmedQuery.length >= 2 && (loading || debouncedQuery !== trimmedQuery) && !error && (
            <div className="space-y-3 py-1 animate-pulse" aria-label="Searching accounts">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 py-1.5 px-1"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="h-3.5 w-32 rounded bg-surface-container-high" />
                      <div className="h-3 w-24 rounded bg-surface-container-high" />
                    </div>
                  </div>
                  <div className="h-8 w-20 rounded-full bg-surface-container-high shrink-0" />
                </div>
              ))}
            </div>
          )}

          {/* Error State with Retry */}
          {!loading && error && trimmedQuery.length >= 2 && (
            <div className="my-4 p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-2.5">
              <span className="material-symbols-outlined text-[28px] text-error">
                error_outline
              </span>
              <p className="font-body-sm text-sm text-on-surface font-medium">
                {error}
              </p>
              <button
                type="button"
                onClick={handleRetry}
                className="px-4 py-2 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {/* Empty State */}
          {!loading &&
            !error &&
            showSearchResults &&
            debouncedQuery === trimmedQuery &&
            results.length === 0 && (
              <div className="py-12 px-4 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[36px] text-on-surface-variant">
                  search_off
                </span>
                <p className="font-body-md text-sm text-on-surface-variant">
                  No accounts found for &apos;{debouncedQuery}&apos;
                </p>
              </div>
            )}

          {/* Search Results */}
          {!loading &&
            !error &&
            showSearchResults &&
            debouncedQuery === trimmedQuery &&
            results.length > 0 && (
              <ul className="divide-y divide-outline-variant/15" aria-label="Search results">
                {results.map((person) => {
                  const isSelf = Boolean(currentUser && person.id === currentUser.id);
                  const isBusy = Boolean(busyUserIds[person.id]);
                  const buttonLabel = person.iFollow
                    ? 'Following'
                    : person.requested
                    ? 'Requested'
                    : person.followsMe
                    ? 'Follow back'
                    : 'Follow';
                  const isOutlineState = person.iFollow || person.requested;

                  return (
                    <li
                      key={person.id || person.username}
                      className="flex items-center justify-between gap-2.5 py-2"
                    >
                      <Link
                        to={`/u/${encodeURIComponent(person.username)}`}
                        onClick={() => handleOpenProfile(person)}
                        className="flex items-center gap-3 min-w-0 flex-1 py-1 px-1 rounded-xl hover:bg-surface-container-low transition-colors group"
                      >
                        <Avatar
                          src={person.avatarUrl}
                          name={person.displayName || person.username}
                          alt={person.username}
                          size="md"
                          ring
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-label-md text-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                              {person.username}
                            </span>
                            {!person.isPublic && (
                              <span
                                className="material-symbols-outlined text-[14px] text-on-surface-variant shrink-0"
                                title="Private account"
                                aria-label="Private account"
                              >
                                lock
                              </span>
                            )}
                          </div>
                          {person.displayName && (
                            <p className="font-body-sm text-xs text-on-surface-variant truncate">
                              {person.displayName}
                            </p>
                          )}
                        </div>
                      </Link>

                      {!isSelf && person.id && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => handleFollowButtonClick(e, person)}
                          className={`min-h-[36px] px-3.5 py-1.5 rounded-full font-label-sm text-xs font-semibold transition-colors shrink-0 disabled:opacity-60 whitespace-nowrap ${
                            isOutlineState
                              ? 'bg-transparent text-on-surface border border-outline-variant/60 hover:bg-surface-container'
                              : 'bg-primary text-on-primary hover:opacity-95'
                          }`}
                        >
                          {isBusy ? '...' : buttonLabel}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
        </div>
      </div>

      {/* Confirm Unfollow / Cancel Follow Request Dialog */}
      {confirmUnfollowTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label={
            confirmUnfollowTarget.mode === 'cancel_request'
              ? 'Cancel follow request'
              : 'Unfollow account'
          }
          onClick={() => setConfirmUnfollowTarget(null)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-2xl space-y-3 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              {confirmUnfollowTarget.mode === 'cancel_request'
                ? 'Cancel follow request?'
                : `Unfollow ${confirmUnfollowTarget.person.username}?`}
            </h2>
            <p className="font-body-sm text-xs text-on-surface-variant">
              {confirmUnfollowTarget.mode === 'cancel_request'
                ? `Cancel your pending follow request to ${confirmUnfollowTarget.person.username}?`
                : `You will no longer see ${confirmUnfollowTarget.person.username}'s follower-only posts.`}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmUnfollowTarget(null)}
                className="flex-1 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold hover:bg-surface-container-high transition-colors"
              >
                Keep
              </button>
              <button
                type="button"
                onClick={handleConfirmUnfollowOrCancel}
                className="flex-1 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold hover:opacity-95 transition-opacity"
              >
                {confirmUnfollowTarget.mode === 'cancel_request'
                  ? 'Cancel request'
                  : 'Unfollow'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
