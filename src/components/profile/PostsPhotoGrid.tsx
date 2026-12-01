import React, { useState } from 'react';
import type { PublicUserPost } from '../../services/publicProfileService';
import {
  formatFeaturedDate,
  isPostEligibleForContest,
  nominatePost,
  withdrawNomination,
} from '../../services/photoOfTheDayService';
import { NominateConfirmModal } from '../photo/NominateConfirmModal';

interface PostsPhotoGridProps {
  posts: PublicUserPost[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  emptyText?: string;
  isOwnProfile?: boolean;
  isAccountPublic?: boolean;
  featuredByPostId?: Record<string, string>;
  nominatedPostIds?: Set<string>;
  onNominationChange?: (postId: string, nominated: boolean) => void;
  onCreatePost?: () => void;
}

function formatRelativeDate(isoDate: string): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString();
}

export const PostsPhotoGrid: React.FC<PostsPhotoGridProps> = ({
  posts,
  loading,
  error,
  onRetry,
  emptyText = 'No posts yet.',
  isOwnProfile = false,
  isAccountPublic = true,
  featuredByPostId = {},
  nominatedPostIds = new Set<string>(),
  onNominationChange,
  onCreatePost,
}) => {
  const [selectedPost, setSelectedPost] = useState<PublicUserPost | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<'enter' | 'withdraw' | null>(null);

  const openPostModal = (post: PublicUserPost) => {
    setSelectedPost(post);
    setActionError(null);
    setLastFailedAction(null);
    setConfirmOpen(false);
  };

  const closePostModal = () => {
    if (actionBusy) return;
    setSelectedPost(null);
    setActionError(null);
    setLastFailedAction(null);
    setConfirmOpen(false);
  };

  const handleConfirmEnter = async () => {
    if (!selectedPost || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    setLastFailedAction(null);
    try {
      await nominatePost(selectedPost.id);
      onNominationChange?.(selectedPost.id, true);
      setConfirmOpen(false);
    } catch (err: any) {
      setActionError(err?.message || 'Could not enter this photo.');
      setLastFailedAction('enter');
    } finally {
      setActionBusy(false);
    }
  };

  const handleWithdraw = async () => {
    if (!selectedPost || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    setLastFailedAction(null);
    try {
      await withdrawNomination(selectedPost.id);
      onNominationChange?.(selectedPost.id, false);
    } catch (err: any) {
      setActionError(err?.message || 'Could not withdraw this entry.');
      setLastFailedAction('withdraw');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRetryAction = () => {
    if (lastFailedAction === 'withdraw') {
      handleWithdraw();
    } else {
      handleConfirmEnter();
    }
  };

  if (loading) {
    return (
      <div className="grid grid-cols-3 gap-1 sm:gap-1.5 animate-pulse" aria-label="Loading posts">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="aspect-square rounded-lg bg-surface-container-high"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-5 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-2.5">
        <p className="font-body-sm text-body-sm text-error font-medium">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label-sm font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  if (posts.length === 0) {
    if (isOwnProfile && onCreatePost) {
      return (
        <div className="p-8 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
              photo_camera
            </span>
          </div>
          <p className="font-body-md text-body-md text-on-surface font-medium">
            Share your first discovery
          </p>
          <button
            type="button"
            onClick={onCreatePost}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-sm hover:opacity-95 active:scale-95 transition-all"
          >
            Create post
          </button>
        </div>
      );
    }

    return (
      <div className="p-8 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-center flex flex-col items-center gap-2">
        <span className="material-symbols-outlined text-[32px] text-on-surface-variant">
          photo_camera
        </span>
        <p className="font-body-md text-body-md text-on-surface-variant">
          {emptyText}
        </p>
      </div>
    );
  }

  const selectedFeaturedDate = selectedPost ? featuredByPostId[selectedPost.id] : undefined;
  const selectedIsNominated = selectedPost ? nominatedPostIds.has(selectedPost.id) : false;
  const selectedEligible = selectedPost
    ? isPostEligibleForContest({
        isOwnPost: isOwnProfile,
        visibility: selectedPost.visibility ?? 'public',
        photoUrl: selectedPost.photoUrl,
        createdAt: selectedPost.createdAt,
      })
    : false;
  const showOwnNominationSection = Boolean(
    selectedPost &&
      isOwnProfile &&
      !selectedFeaturedDate &&
      selectedPost.visibility !== 'followers' &&
      Boolean(selectedPost.photoUrl) &&
      (selectedEligible || selectedIsNominated)
  );

  return (
    <>
      <div className="grid grid-cols-3 gap-1 sm:gap-1.5">
        {isOwnProfile && onCreatePost && (
          <button
            type="button"
            onClick={onCreatePost}
            aria-label="Create post"
            className="aspect-square rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary flex flex-col items-center justify-center gap-1 text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
              add
            </span>
            <span className="font-label-sm text-[11px] font-bold">New post</span>
          </button>
        )}
        {posts.map((post) => {
          const isFeatured = Boolean(featuredByPostId[post.id]);
          return (
            <button
              key={post.id}
              type="button"
              onClick={() => openPostModal(post)}
              aria-label={post.speciesName || 'View post'}
              className="relative aspect-square rounded-lg overflow-hidden bg-surface-container group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {post.photoUrl ? (
                <img
                  src={post.photoUrl}
                  alt={post.speciesName}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full p-2 flex flex-col items-center justify-center text-center bg-surface-container-high">
                  <span className="material-symbols-outlined text-[24px] text-primary mb-1">
                    eco
                  </span>
                  <span className="font-label-sm text-[11px] font-semibold text-on-surface line-clamp-2">
                    {post.speciesName}
                  </span>
                </div>
              )}

              {isFeatured && (
                <div className="absolute inset-x-1 bottom-1 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-[2px] text-white flex items-center gap-1 pointer-events-none">
                  <span
                    className="material-symbols-outlined text-[12px] shrink-0"
                    aria-hidden="true"
                  >
                    photo_camera
                  </span>
                  <span className="text-[10px] font-semibold leading-tight truncate">
                    Photo of the Day
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Post Detail Modal */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedPost.speciesName}
          onClick={closePostModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-surface rounded-3xl overflow-hidden shadow-2xl border border-outline-variant/30 max-h-[88dvh] flex flex-col"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/20 shrink-0">
              <div className="min-w-0">
                <h3 className="font-headline-sm text-base font-bold text-on-surface truncate">
                  {selectedPost.speciesName}
                </h3>
                {selectedPost.scientificName && (
                  <p className="font-body-sm text-xs text-on-surface-variant italic truncate">
                    {selectedPost.scientificName}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closePostModal}
                aria-label="Close post"
                className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface shrink-0 ml-2"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="overflow-y-auto">
              {selectedPost.photoUrl && (
                <div className="w-full bg-black">
                  <img
                    src={selectedPost.photoUrl}
                    alt={selectedPost.speciesName}
                    className="w-full max-h-[55vh] object-contain mx-auto"
                  />
                </div>
              )}

              <div className="p-4 space-y-3">
                {selectedFeaturedDate && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/12 text-primary font-label-sm text-xs font-semibold">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        photo_camera
                      </span>
                      <span>Photo of the Day</span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-surface-container text-on-surface-variant font-label-sm text-xs font-medium">
                      Featured on {formatFeaturedDate(selectedFeaturedDate)}
                    </span>
                  </div>
                )}

                {selectedPost.caption && (
                  <p className="font-body-md text-sm text-on-surface whitespace-pre-wrap break-words">
                    {selectedPost.caption}
                  </p>
                )}
                {selectedPost.createdAt && (
                  <p className="font-label-sm text-xs text-on-surface-variant">
                    {formatRelativeDate(selectedPost.createdAt)}
                  </p>
                )}

                {showOwnNominationSection && (
                  <div className="pt-2 border-t border-outline-variant/20 space-y-2">
                    {actionError && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-xl bg-error-container/30 border border-error/35 space-y-1.5"
                      >
                        <p className="font-body-sm text-xs text-error font-medium break-words">
                          {actionError}
                        </p>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleRetryAction}
                          className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold disabled:opacity-60"
                        >
                          {actionBusy ? 'Retrying...' : 'Retry'}
                        </button>
                      </div>
                    )}

                    {!isAccountPublic && !selectedIsNominated ? (
                      <p className="font-body-sm text-xs text-on-surface-variant flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          lock
                        </span>
                        <span>Switch to a public account to enter</span>
                      </p>
                    ) : selectedIsNominated ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleWithdraw}
                        className="w-full py-2.5 px-4 min-h-[42px] rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-xs font-bold flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity disabled:opacity-60"
                      >
                        {actionBusy ? (
                          <span
                            className="material-symbols-outlined text-[16px] animate-spin"
                            aria-hidden="true"
                          >
                            progress_activity
                          </span>
                        ) : (
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            photo_camera
                          </span>
                        )}
                        <span>{actionBusy ? 'Updating...' : 'Entered. Tap to withdraw'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => {
                          setActionError(null);
                          setLastFailedAction(null);
                          setConfirmOpen(true);
                        }}
                        className="w-full py-2.5 px-4 min-h-[42px] rounded-full bg-primary text-on-primary font-label-sm text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          photo_camera
                        </span>
                        <span>Enter in Photo of the Day</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <NominateConfirmModal
        open={confirmOpen && Boolean(selectedPost)}
        speciesName={selectedPost?.speciesName}
        busy={actionBusy}
        error={actionError}
        onCancel={() => {
          if (!actionBusy) setConfirmOpen(false);
        }}
        onConfirm={handleConfirmEnter}
      />
    </>
  );
};
