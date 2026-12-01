import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Avatar } from '../components/common/Avatar';
import {
  FeaturedPhoto,
  fetchHasLikedFeaturedPhoto,
  fetchPhotoOfTheDay,
  formatFeaturedDate,
  toggleFeaturedPhotoLike,
} from '../services/photoOfTheDayService';

const SHARE_BASE_URL = 'https://wild-dex-pearl.vercel.app/#/photo-of-the-day';

export const PhotoOfTheDayPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const dateParam = (searchParams.get('date') || '').trim();
  const { currentUser, loading: authLoading, setAuthModalOpen } = useAuth();

  const [photo, setPhoto] = useState<FeaturedPhoto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isLiked, setIsLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadPhoto = useCallback(async () => {
    setLoading(true);
    setError(null);
    setImgFailed(false);

    try {
      const result = await fetchPhotoOfTheDay(dateParam || undefined);
      setPhoto(result);

      if (result) {
        setLikesCount(result.likes);
        if (currentUser && result.postId) {
          const liked = await fetchHasLikedFeaturedPhoto(result.postId);
          setIsLiked(liked);
        } else {
          setIsLiked(false);
        }
      } else {
        setLikesCount(0);
        setIsLiked(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load Photo of the Day right now.');
      setPhoto(null);
    } finally {
      setLoading(false);
    }
  }, [dateParam, currentUser?.id]);

  useEffect(() => {
    if (authLoading) return;
    loadPhoto();
  }, [authLoading, loadPhoto]);

  const handleToggleLike = async () => {
    if (!photo || !photo.postId) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    if (likeBusy) return;

    const prevLiked = isLiked;
    const prevCount = likesCount;
    const nextLiked = !prevLiked;

    setLikeBusy(true);
    setIsLiked(nextLiked);
    setLikesCount(Math.max(0, prevCount + (nextLiked ? 1 : -1)));

    try {
      const savedLiked = await toggleFeaturedPhotoLike(photo.postId, prevLiked);
      setIsLiked(savedLiked);
    } catch (err: any) {
      setIsLiked(prevLiked);
      setLikesCount(prevCount);
      setToast(err?.message || 'Could not update like right now.');
    } finally {
      setLikeBusy(false);
    }
  };

  const handleShare = async () => {
    if (!photo) return;
    const shareUrl = dateParam
      ? `${SHARE_BASE_URL}?date=${encodeURIComponent(dateParam)}`
      : SHARE_BASE_URL;
    const shareTitle = `${photo.speciesName} — Photo of the Day on WildDex`;
    const shareText = photo.caption
      ? `${photo.speciesName} by @${photo.username}: ${photo.caption}`
      : `${photo.speciesName} photographed by @${photo.username}`;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setToast('Link copied to share.');
        return;
      }
      setToast('Sharing is not supported in this browser.');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          setToast('Link copied to share.');
          return;
        }
      } catch {
        // Ignore clipboard fallback error
      }
      setToast('Could not share right now.');
    }
  };

  const formattedDate = formatFeaturedDate(photo?.featureDate || dateParam);
  const imageAlt = photo
    ? `${photo.speciesName} photographed by ${photo.username}`
    : 'Photo of the Day';

  return (
    <div className="flex flex-col w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-8 left-1/2 -translate-x-1/2 z-[70] px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface text-xs font-semibold shadow-xl max-w-[90vw] truncate"
        >
          {toast}
        </div>
      )}

      {/* Top Navigation Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to={dateParam ? '/photo-of-the-day/archive' : '/'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-full bg-surface-container-low border border-outline-variant/30 text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              arrow_back
            </span>
            <span>{dateParam ? 'Past photos' : 'Home'}</span>
          </Link>

          {dateParam && (
            <Link
              to="/photo-of-the-day"
              className="inline-flex items-center px-3.5 py-2 min-h-[44px] rounded-full bg-surface-container-low border border-outline-variant/30 text-primary font-label-md text-xs font-semibold hover:bg-surface-container shrink-0"
            >
              Today&apos;s photo
            </Link>
          )}
        </div>

        <Link
          to="/photo-of-the-day/archive"
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs font-semibold hover:opacity-95 shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            photo_library
          </span>
          <span>Past photos</span>
        </Link>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div
          className="rounded-3xl bg-surface-container-lowest border border-outline-variant/20 overflow-hidden animate-pulse"
          aria-label="Loading Photo of the Day"
        >
          <div className="w-full h-72 sm:h-[420px] bg-surface-container-high" />
          <div className="p-4 sm:p-6 space-y-3">
            <div className="h-4 w-32 rounded bg-surface-container-high" />
            <div className="h-7 w-2/3 rounded bg-surface-container-high" />
            <div className="h-4 w-1/3 rounded bg-surface-container-high" />
            <div className="flex items-center gap-3 pt-2">
              <div className="w-10 h-10 rounded-full bg-surface-container-high" />
              <div className="h-4 w-40 rounded bg-surface-container-high" />
            </div>
            <div className="h-4 w-full rounded bg-surface-container-high pt-2" />
            <div className="h-4 w-4/5 rounded bg-surface-container-high" />
          </div>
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
            onClick={loadPhoto}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && !photo && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              photo_camera
            </span>
          </div>
          <div className="space-y-1 max-w-md">
            <h1 className="font-headline-sm text-lg font-bold text-on-surface">
              Photo of the Day
            </h1>
            <p className="font-body-md text-sm text-on-surface-variant leading-relaxed">
              No photo today yet. Check back tomorrow, or enter yours!
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Link
              to="/feed"
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                dynamic_feed
              </span>
              <span>Go to Community</span>
            </Link>
            <Link
              to="/photo-of-the-day/archive"
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-surface border border-outline-variant/40 text-on-surface font-label-md text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <span>Browse past photos</span>
            </Link>
          </div>
        </div>
      )}

      {/* Full Magazine Feature */}
      {!loading && !error && photo && (
        <article className="rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm overflow-hidden">
          {/* Full Photo */}
          <div className="w-full bg-surface-container flex items-center justify-center overflow-hidden">
            {photo.photoUrl && !imgFailed ? (
              <img
                src={photo.photoUrl}
                alt={imageAlt}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full max-h-[75vh] object-contain bg-surface-container"
              />
            ) : (
              <div className="w-full h-64 sm:h-80 flex flex-col items-center justify-center gap-2 text-on-surface-variant">
                <span className="material-symbols-outlined text-[48px]" aria-hidden="true">
                  broken_image
                </span>
                <span className="text-xs">Photo could not be displayed</span>
              </div>
            )}
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {/* Editorial Date + Species */}
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-secondary">
                <span>Photo of the Day</span>
                {formattedDate && (
                  <>
                    <span aria-hidden="true">·</span>
                    <time dateTime={photo.featureDate}>{formattedDate}</time>
                  </>
                )}
              </div>

              <h1 className="font-headline-md sm:font-headline-lg text-on-surface font-bold break-words leading-tight">
                {photo.speciesName}
              </h1>

              {photo.scientificName && (
                <p className="text-sm sm:text-base italic text-on-surface-variant break-words">
                  {photo.scientificName}
                </p>
              )}
            </div>

            {/* Photographer & Place */}
            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-outline-variant/20">
              <Link
                to={`/u/${encodeURIComponent(photo.username)}`}
                className="flex items-center gap-3 min-w-0 group min-h-[44px]"
              >
                <Avatar
                  src={photo.avatarUrl}
                  name={photo.username}
                  alt={photo.username}
                  size="md"
                  ring
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-on-surface group-hover:text-primary transition-colors truncate">
                    @{photo.username}
                  </p>
                  <p className="text-xs text-on-surface-variant">Photographer</p>
                </div>
              </Link>

              {photo.placeLabel && (
                <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-on-surface-variant font-medium min-w-0">
                  <span className="material-symbols-outlined text-[18px] text-secondary shrink-0" aria-hidden="true">
                    location_on
                  </span>
                  <span className="break-words">{photo.placeLabel}</span>
                </div>
              )}
            </div>

            {/* Caption */}
            {photo.caption && (
              <p className="font-body-lg text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line break-words">
                {photo.caption}
              </p>
            )}

            {/* Editor Note ("Why we picked it") */}
            {photo.editorNote && (
              <blockquote className="p-4 rounded-2xl bg-surface-container-low border-l-4 border-secondary space-y-1">
                <p className="text-xs font-semibold text-secondary">Why we picked it</p>
                <p className="text-sm sm:text-base italic text-on-surface leading-relaxed break-words">
                  &ldquo;{photo.editorNote}&rdquo;
                </p>
              </blockquote>
            )}

            {/* Like & Share Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={likeBusy}
                  onClick={handleToggleLike}
                  aria-pressed={isLiked}
                  className={`min-h-[44px] px-4 py-2 rounded-full font-label-md text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 ${
                    isLiked
                      ? 'bg-error-container/50 text-error border border-error/25'
                      : 'bg-surface-container-low border border-outline-variant/35 text-on-surface hover:bg-surface-container'
                  }`}
                >
                  <span
                    className="material-symbols-outlined text-[20px]"
                    style={{ fontVariationSettings: isLiked ? "'FILL' 1" : "'FILL' 0" }}
                    aria-hidden="true"
                  >
                    favorite
                  </span>
                  <span className="tabular-nums">{likesCount}</span>
                  <span>{likesCount === 1 ? 'Like' : 'Likes'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-sm font-semibold hover:opacity-95 inline-flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    share
                  </span>
                  <span>Share</span>
                </button>
              </div>
            </div>

            {/* Rights Notice */}
            <p className="text-xs text-on-surface-variant pt-2 border-t border-outline-variant/15">
              Photographer keeps all rights to their photo
            </p>
          </div>
        </article>
      )}
    </div>
  );
};
