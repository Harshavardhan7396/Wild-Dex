import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FeaturedPhoto,
  PHOTO_ARCHIVE_PAGE_SIZE,
  fetchPhotoArchive,
  formatFeaturedDate,
} from '../services/photoOfTheDayService';

export const PhotoArchivePage: React.FC = () => {
  const [photos, setPhotos] = useState<FeaturedPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    setLoadMoreError(null);

    try {
      const rows = await fetchPhotoArchive(PHOTO_ARCHIVE_PAGE_SIZE, 0);
      setPhotos(rows);
      setHasMore(rows.length >= PHOTO_ARCHIVE_PAGE_SIZE);
    } catch (err: any) {
      setError(err?.message || 'Could not load past featured photos.');
      setPhotos([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const nextRows = await fetchPhotoArchive(PHOTO_ARCHIVE_PAGE_SIZE, photos.length);
      setPhotos((prev) => {
        const seen = new Set(prev.map((item) => `${item.featureDate}:${item.postId}`));
        const uniqueNext = nextRows.filter(
          (item) => !seen.has(`${item.featureDate}:${item.postId}`)
        );
        return [...prev, ...uniqueNext];
      });
      setHasMore(nextRows.length >= PHOTO_ARCHIVE_PAGE_SIZE);
    } catch (err: any) {
      setLoadMoreError(err?.message || 'Could not load more photos.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="flex flex-col w-full min-w-0 max-w-5xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            to="/photo-of-the-day"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-full bg-surface-container-low border border-outline-variant/30 text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Today&apos;s photo</span>
          </Link>
        </div>
      </div>

      <div className="space-y-1 min-w-0">
        <h1 className="font-headline-sm sm:font-headline-md text-primary font-bold">
          Past photos
        </h1>
        <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
          A calm look back at wildlife moments featured on WildDex.
        </p>
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse"
          aria-label="Loading past photos"
        >
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-surface-container-lowest border border-outline-variant/20 overflow-hidden"
            >
              <div className="aspect-[4/3] bg-surface-container-high" />
              <div className="p-3.5 space-y-2">
                <div className="h-3 w-24 rounded bg-surface-container-high" />
                <div className="h-4 w-3/4 rounded bg-surface-container-high" />
                <div className="h-3 w-1/2 rounded bg-surface-container-high" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State with Retry */}
      {!loading && error && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-sm text-on-surface font-medium max-w-md">
            {error}
          </p>
          <button
            type="button"
            onClick={loadInitial}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && photos.length === 0 && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              photo_library
            </span>
          </div>
          <div className="space-y-1 max-w-md">
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              No past photos yet
            </h2>
            <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
              Featured photos will appear here each day after they are picked.
            </p>
          </div>
          <Link
            to="/feed"
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <span>Visit Community</span>
          </Link>
        </div>
      )}

      {/* Calm Archive Grid */}
      {!loading && !error && photos.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {photos.map((item) => {
              const targetUrl = item.featureDate
                ? `/photo-of-the-day?date=${encodeURIComponent(item.featureDate)}`
                : '/photo-of-the-day';
              const dateText = formatFeaturedDate(item.featureDate);

              return (
                <Link
                  key={`${item.featureDate}-${item.postId}`}
                  to={targetUrl}
                  className="group rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm hover:border-primary/40 hover:shadow-md transition-all overflow-hidden flex flex-col min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="aspect-[4/3] w-full bg-surface-container overflow-hidden shrink-0">
                    {item.photoUrl ? (
                      <img
                        src={item.photoUrl}
                        alt={`${item.speciesName} photographed by ${item.username}`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-on-surface-variant">
                        <span className="material-symbols-outlined text-[36px]" aria-hidden="true">
                          photo_camera
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 space-y-1 min-w-0">
                    {dateText && (
                      <p className="text-[11px] font-semibold text-secondary">
                        {dateText}
                      </p>
                    )}
                    <h2 className="font-headline-sm text-base font-bold text-on-surface group-hover:text-primary transition-colors truncate">
                      {item.speciesName}
                    </h2>
                    <p className="text-xs text-on-surface-variant truncate">
                      by @{item.username}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          {loadMoreError && (
            <div className="p-3 rounded-xl bg-error-container/25 border border-error/35 flex flex-wrap items-center justify-between gap-2 text-xs text-on-error-container">
              <span>{loadMoreError}</span>
              <button
                type="button"
                onClick={handleLoadMore}
                className="px-3 py-1 rounded-full bg-surface text-primary font-semibold border border-outline-variant/40 shrink-0"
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
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-surface-container-low border border-outline-variant/35 text-on-surface font-label-md text-sm font-semibold hover:bg-surface-container inline-flex items-center gap-2 disabled:opacity-60"
              >
                {loadingMore && (
                  <span className="material-symbols-outlined text-[18px] animate-spin" aria-hidden="true">
                    progress_activity
                  </span>
                )}
                <span>{loadingMore ? 'Loading...' : 'Load more'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
