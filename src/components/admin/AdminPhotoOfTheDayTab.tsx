import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../common/Avatar';
import { formatRelativeTime } from '../../services/communityService';
import { formatFeaturedDate } from '../../services/photoOfTheDayService';
import {
  AdminNominationItem,
  AdminScheduledDay,
  adminFeaturePhoto,
  adminUnfeaturePhoto,
  fetchAdminNominations,
  fetchAdminScheduledWeek,
  getLocalIsoDateOffset,
  sortAdminNominations,
} from '../../services/adminService';

interface AdminPhotoOfTheDayTabProps {
  onToast: (message: string) => void;
}

function formatStripDayLabel(isoDate: string, dayOffset: number): string {
  if (dayOffset === 0) return 'Today';
  if (dayOffset === 1) return 'Tomorrow';
  try {
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return parsed.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

const NominationPhoto: React.FC<{ url: string; alt: string }> = ({ url, alt }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return (
      <div className="w-full aspect-[4/3] sm:w-36 sm:h-36 sm:aspect-square rounded-2xl bg-surface-container flex items-center justify-center text-on-surface-variant shrink-0">
        <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
          photo_camera
        </span>
      </div>
    );
  }

  return (
    <div className="w-full aspect-[4/3] sm:w-36 sm:h-36 sm:aspect-square rounded-2xl overflow-hidden bg-surface-container border border-outline-variant/20 shrink-0">
      <img
        src={url}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
};

export const AdminPhotoOfTheDayTab: React.FC<AdminPhotoOfTheDayTabProps> = ({
  onToast,
}) => {
  // 7-day strip state
  const [weekDays, setWeekDays] = useState<AdminScheduledDay[]>([]);
  const [weekLoading, setWeekLoading] = useState(true);
  const [weekError, setWeekError] = useState<string | null>(null);

  // Nominations list state
  const [nominations, setNominations] = useState<AdminNominationItem[]>([]);
  const [nomsLoading, setNomsLoading] = useState(true);
  const [nomsError, setNomsError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  // Feature dialog state
  const [featureTarget, setFeatureTarget] = useState<AdminNominationItem | null>(null);
  const [featureDate, setFeatureDate] = useState<string>(() => getLocalIsoDateOffset(0));
  const [featureNote, setFeatureNote] = useState<string>('');
  const [featureBusy, setFeatureBusy] = useState(false);
  const [featureError, setFeatureError] = useState<string | null>(null);

  // Unfeature confirm dialog state
  const [unfeatureTarget, setUnfeatureTarget] = useState<AdminScheduledDay | null>(null);
  const [unfeatureBusy, setUnfeatureBusy] = useState(false);
  const [unfeatureError, setUnfeatureError] = useState<string | null>(null);

  const minDate = getLocalIsoDateOffset(0);
  const maxDate = getLocalIsoDateOffset(14);

  const loadWeek = useCallback(async () => {
    setWeekLoading(true);
    setWeekError(null);
    try {
      const days = await fetchAdminScheduledWeek();
      setWeekDays(days);
    } catch (err: unknown) {
      setWeekError(
        err instanceof Error ? err.message : 'Could not load scheduled photos.'
      );
    } finally {
      setWeekLoading(false);
    }
  }, []);

  const loadNominations = useCallback(async () => {
    setNomsLoading(true);
    setNomsError(null);
    setLoadMoreError(null);
    try {
      const res = await fetchAdminNominations({ offset: 0 });
      setNominations(res.nominations);
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setNominations([]);
      setHasMore(false);
      setNomsError(
        err instanceof Error ? err.message : 'Could not load entries.'
      );
    } finally {
      setNomsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWeek();
    loadNominations();
  }, [loadWeek, loadNominations]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (featureTarget && !featureBusy) {
        setFeatureTarget(null);
        setFeatureError(null);
      } else if (unfeatureTarget && !unfeatureBusy) {
        setUnfeatureTarget(null);
        setUnfeatureError(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [featureTarget, featureBusy, unfeatureTarget, unfeatureBusy]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetchAdminNominations({ offset: nominations.length });
      setNominations((prev) => {
        const seen = new Set(prev.map((n) => n.postId));
        const uniqueNext = res.nominations.filter((n) => !seen.has(n.postId));
        return sortAdminNominations([...prev, ...uniqueNext]);
      });
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setLoadMoreError(
        err instanceof Error ? err.message : 'Could not load more entries.'
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const openFeatureDialog = (item: AdminNominationItem) => {
    setFeatureTarget(item);
    setFeatureDate(getLocalIsoDateOffset(0));
    setFeatureNote('');
    setFeatureError(null);
  };

  const handleConfirmFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!featureTarget || featureBusy) return;

    setFeatureBusy(true);
    setFeatureError(null);
    const chosenDate = featureDate;
    const chosenPostId = featureTarget.postId;

    try {
      await adminFeaturePhoto({
        postId: chosenPostId,
        date: chosenDate,
        note: featureNote,
      });

      setNominations((prev) =>
        sortAdminNominations(
          prev.map((item) => {
            if (item.postId === chosenPostId) {
              return { ...item, featuredOn: chosenDate };
            }
            if (item.featuredOn === chosenDate) {
              return { ...item, featuredOn: null };
            }
            return item;
          })
        )
      );

      setFeatureTarget(null);
      onToast(`Scheduled for ${formatFeaturedDate(chosenDate)}.`);
      loadWeek();
    } catch (err: unknown) {
      setFeatureError(
        err instanceof Error ? err.message : 'Could not feature this photo.'
      );
    } finally {
      setFeatureBusy(false);
    }
  };

  const handleConfirmUnfeature = async () => {
    if (!unfeatureTarget || unfeatureBusy) return;
    const targetDate = unfeatureTarget.date;

    setUnfeatureBusy(true);
    setUnfeatureError(null);

    try {
      await adminUnfeaturePhoto(targetDate);

      setWeekDays((prev) =>
        prev.map((day) =>
          day.date === targetDate ? { ...day, scheduledPhoto: null } : day
        )
      );
      setNominations((prev) =>
        sortAdminNominations(
          prev.map((item) =>
            item.featuredOn === targetDate ? { ...item, featuredOn: null } : item
          )
        )
      );

      setUnfeatureTarget(null);
      onToast(`Unfeatured ${formatFeaturedDate(targetDate)}.`);
      loadWeek();
    } catch (err: unknown) {
      setUnfeatureError(
        err instanceof Error ? err.message : 'Could not unfeature this day.'
      );
    } finally {
      setUnfeatureBusy(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* 7-Day Schedule Strip */}
      <section
        aria-label="Scheduled Photo of the Day for the next 7 days"
        className="p-3.5 sm:p-4 rounded-3xl bg-surface-container-low border border-outline-variant/25 space-y-3"
      >
        <div className="space-y-1">
          <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
            Next 7 days
          </h2>
          <p className="font-body-sm text-xs text-on-surface-variant leading-relaxed">
            If no photo is scheduled for today, the most-liked entry from the last 7 days is shown automatically.
          </p>
        </div>

        {weekLoading ? (
          <div
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 animate-pulse"
            aria-label="Loading 7-day schedule"
          >
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="h-40 rounded-2xl bg-surface-container-high"
              />
            ))}
          </div>
        ) : weekError ? (
          <div className="p-3.5 rounded-2xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2.5">
            <p className="font-body-sm text-xs sm:text-sm text-error font-medium">
              {weekError}
            </p>
            <button
              type="button"
              onClick={loadWeek}
              className="px-4 py-1.5 min-h-[38px] rounded-full bg-error text-on-error font-label-md text-xs font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {weekDays.map((day) => {
              const photo = day.scheduledPhoto;
              return (
                <div
                  key={day.date}
                  className="p-2 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 flex flex-col justify-between gap-2 min-w-0"
                >
                  <div className="space-y-1.5 min-w-0">
                    <p className="font-label-sm text-[11px] font-bold text-on-surface truncate">
                      {formatStripDayLabel(day.date, day.dayOffset)}
                    </p>

                    {photo ? (
                      <>
                        <div className="w-full aspect-square rounded-xl overflow-hidden bg-surface-container">
                          {photo.photoUrl ? (
                            <img
                              src={photo.photoUrl}
                              alt={photo.speciesName}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-on-surface-variant">
                              <span
                                className="material-symbols-outlined text-[20px]"
                                aria-hidden="true"
                              >
                                photo_camera
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-label-sm text-[11px] font-semibold text-on-surface truncate">
                            {photo.speciesName}
                          </p>
                          <p className="font-body-sm text-[10px] text-on-surface-variant truncate">
                            @{photo.username}
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="w-full aspect-square rounded-xl bg-surface-container-low border border-dashed border-outline-variant/40 flex flex-col items-center justify-center text-center p-2 gap-1 text-on-surface-variant">
                        <span
                          className="material-symbols-outlined text-[18px]"
                          aria-hidden="true"
                        >
                          auto_awesome
                        </span>
                        <span className="font-label-sm text-[11px] font-medium">
                          Auto pick
                        </span>
                      </div>
                    )}
                  </div>

                  {photo && (
                    <button
                      type="button"
                      onClick={() => {
                        setUnfeatureError(null);
                        setUnfeatureTarget(day);
                      }}
                      className="w-full py-1.5 px-2 min-h-[34px] rounded-full bg-surface-container hover:bg-error-container/30 hover:text-error text-on-surface font-label-sm text-[11px] font-semibold transition-colors"
                    >
                      Unfeature
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Entered Photos List */}
      <section aria-label="Entered photos" className="space-y-3">
        <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface">
          Entered photos
        </h2>

        {nomsLoading ? (
          <div className="space-y-3 animate-pulse" aria-label="Loading entries">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="p-4 rounded-3xl bg-surface-container-lowest border border-outline-variant/20 flex flex-col sm:flex-row gap-3"
              >
                <div className="w-full aspect-[4/3] sm:w-36 sm:h-36 rounded-2xl bg-surface-container-high shrink-0" />
                <div className="flex-1 space-y-2.5">
                  <div className="h-5 w-40 rounded bg-surface-container-high" />
                  <div className="h-4 w-28 rounded bg-surface-container-high" />
                  <div className="h-12 w-full rounded-xl bg-surface-container-high" />
                </div>
              </div>
            ))}
          </div>
        ) : nomsError ? (
          <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
            <span
              className="material-symbols-outlined text-[30px] text-error"
              aria-hidden="true"
            >
              error_outline
            </span>
            <p className="font-body-md text-sm text-on-surface font-medium max-w-md">
              {nomsError}
            </p>
            <button
              type="button"
              onClick={loadNominations}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
            >
              Retry
            </button>
          </div>
        ) : nominations.length === 0 ? (
          <div className="p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-secondary-container/50 text-primary mx-auto flex items-center justify-center">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                photo_camera
              </span>
            </div>
            <p className="font-headline-sm text-base text-on-surface font-bold">
              No entries yet
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {nominations.map((item) => {
              const enteredTime = formatRelativeTime(item.nominatedAt);
              return (
                <article
                  key={item.postId}
                  className="p-3.5 sm:p-4 rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm flex flex-col sm:flex-row gap-3.5 min-w-0"
                >
                  <NominationPhoto url={item.photoUrl} alt={item.speciesName} />

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-headline-sm text-base font-bold text-on-surface break-words">
                            {item.speciesName}
                          </h3>
                          {item.scientificName && (
                            <p className="font-body-sm text-xs text-on-surface-variant italic truncate">
                              {item.scientificName}
                            </p>
                          )}
                        </div>

                        {item.featuredOn && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/12 text-primary font-label-sm text-xs font-semibold shrink-0">
                            <span
                              className="material-symbols-outlined text-[14px]"
                              aria-hidden="true"
                            >
                              photo_camera
                            </span>
                            <span>
                              Featured on {formatFeaturedDate(item.featuredOn)}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
                        <Link
                          to={`/u/${encodeURIComponent(item.username)}`}
                          className="inline-flex items-center gap-1.5 font-semibold text-on-surface hover:text-primary transition-colors min-w-0"
                        >
                          <Avatar
                            src={item.avatarUrl}
                            name={item.username}
                            size="sm"
                          />
                          <span className="truncate">@{item.username}</span>
                        </Link>

                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <span
                            className="material-symbols-outlined text-[14px] text-secondary"
                            aria-hidden="true"
                          >
                            favorite
                          </span>
                          <span>
                            {item.likes} {item.likes === 1 ? 'like' : 'likes'}
                          </span>
                        </span>

                        {enteredTime && <span>entered {enteredTime}</span>}
                      </div>

                      {item.caption && (
                        <p className="font-body-sm text-xs sm:text-sm text-on-surface whitespace-pre-wrap break-words line-clamp-3">
                          {item.caption}
                        </p>
                      )}
                    </div>

                    {!item.featuredOn && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => openFeatureDialog(item)}
                          className="w-full sm:w-auto px-4 py-2 min-h-[40px] rounded-full bg-primary text-on-primary font-label-md text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity"
                        >
                          Feature this
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            {loadMoreError && (
              <div className="p-3.5 rounded-2xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2 text-xs">
                <span className="text-on-surface font-medium">{loadMoreError}</span>
                <button
                  type="button"
                  onClick={handleLoadMore}
                  className="px-4 py-1.5 min-h-[36px] rounded-full bg-primary text-on-primary font-semibold shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {hasMore && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className="px-6 py-2.5 min-h-[44px] rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/35 text-on-surface text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {loadingMore ? 'Loading...' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Feature Photo Dialog */}
      {featureTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-feature-photo-title"
          onClick={() => {
            if (!featureBusy) {
              setFeatureTarget(null);
              setFeatureError(null);
            }
          }}
        >
          <form
            onSubmit={handleConfirmFeature}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-surface p-5 sm:p-6 shadow-2xl border border-outline-variant/30 space-y-4"
          >
            <div className="space-y-1">
              <h3
                id="admin-feature-photo-title"
                className="font-headline-sm text-lg font-bold text-on-surface"
              >
                Feature this photo
              </h3>
              <p className="font-body-sm text-xs text-on-surface-variant truncate">
                {featureTarget.speciesName} by @{featureTarget.username}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-feature-date"
                className="block font-label-sm text-xs font-semibold text-on-surface"
              >
                Feature date
              </label>
              <input
                id="admin-feature-date"
                type="date"
                required
                min={minDate}
                max={maxDate}
                disabled={featureBusy}
                value={featureDate}
                onChange={(e) => setFeatureDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-sm text-on-surface focus:outline-none focus:border-primary disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="admin-feature-note"
                  className="font-label-sm text-xs font-semibold text-on-surface"
                >
                  Why we picked it (optional)
                </label>
                <span className="font-label-sm text-[11px] text-on-surface-variant tabular-nums">
                  {featureNote.length}/300
                </span>
              </div>
              <textarea
                id="admin-feature-note"
                rows={3}
                maxLength={300}
                disabled={featureBusy}
                value={featureNote}
                onChange={(e) => setFeatureNote(e.target.value.slice(0, 300))}
                placeholder="Why we picked it..."
                className="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-sm text-on-surface placeholder:text-on-surface-variant/75 resize-none focus:outline-none focus:border-primary disabled:opacity-60"
              />
            </div>

            {featureError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-error-container/30 border border-error/35 text-xs text-error font-medium break-words"
              >
                {featureError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={featureBusy}
                onClick={() => {
                  setFeatureTarget(null);
                  setFeatureError(null);
                }}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={featureBusy}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {featureBusy ? 'Saving...' : 'Feature'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unfeature Confirmation Dialog */}
      {unfeatureTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-unfeature-title"
          onClick={() => {
            if (!unfeatureBusy) {
              setUnfeatureTarget(null);
              setUnfeatureError(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-surface p-5 sm:p-6 shadow-2xl border border-outline-variant/30 space-y-4"
          >
            <div className="space-y-1.5">
              <h3
                id="admin-unfeature-title"
                className="font-headline-sm text-lg font-bold text-on-surface"
              >
                Unfeature {formatFeaturedDate(unfeatureTarget.date)}?
              </h3>
              <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
                This removes the scheduled photo for that day so it falls back to Auto pick.
              </p>
            </div>

            {unfeatureError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-error-container/30 border border-error/35 flex items-center justify-between gap-2 text-xs text-error font-medium"
              >
                <span className="min-w-0 flex-1 break-words">{unfeatureError}</span>
                <button
                  type="button"
                  disabled={unfeatureBusy}
                  onClick={handleConfirmUnfeature}
                  className="px-2.5 py-1 rounded-full bg-error text-on-error font-semibold shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={unfeatureBusy}
                onClick={() => {
                  setUnfeatureTarget(null);
                  setUnfeatureError(null);
                }}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={unfeatureBusy}
                onClick={handleConfirmUnfeature}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] rounded-full bg-error text-on-error font-label-md text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {unfeatureBusy ? 'Removing...' : 'Unfeature'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
