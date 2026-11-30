import React, { useState } from 'react';
import type { PublicUserPost } from '../../services/publicProfileService';

interface PostsPhotoGridProps {
  posts: PublicUserPost[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  emptyText?: string;
  isOwnProfile?: boolean;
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
  onCreatePost,
}) => {
  const [selectedPost, setSelectedPost] = useState<PublicUserPost | null>(null);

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
        {posts.map((post) => (
          <button
            key={post.id}
            type="button"
            onClick={() => setSelectedPost(post)}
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
          </button>
        ))}
      </div>

      {/* Post Detail Modal */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedPost.speciesName}
          onClick={() => setSelectedPost(null)}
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
                onClick={() => setSelectedPost(null)}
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

              <div className="p-4 space-y-2">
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
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
