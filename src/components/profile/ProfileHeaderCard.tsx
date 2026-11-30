import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../common/Avatar';
import { GroupIcon } from '../groups/GroupIcon';
import type { JoinedGroupSummary } from '../../services/groupsService';
import type {
  ProfileHighlightAlbum,
  UserRelationship,
} from '../../services/publicProfileService';

interface ProfileHeaderCardProps {
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  isPublic: boolean;
  isOwnProfile: boolean;
  postsCount: number;
  followersCount: number;
  followingCount: number;
  onPostsTap: () => void;
  onFollowersTap: () => void;
  onFollowingTap: () => void;

  // Own profile actions
  onEditProfile?: () => void;
  onShareProfile?: () => void;
  onCreatePost?: () => void;

  // Visitor profile actions
  relationship?: UserRelationship;
  followBusy?: boolean;
  messageBusy?: boolean;
  followError?: string | null;
  relationshipError?: string | null;
  onRetryRelationship?: () => void;
  onFollow?: () => void;
  onUnfollow?: () => void;
  onCancelRequest?: () => void;
  onToggleFollow?: () => void;
  onStartMessage?: () => void;
  onOpenBlockConfirm?: () => void;
  onOpenReportModal?: () => void;

  // Secondary metadata
  joinedGroups?: JoinedGroupSummary[];
  showGroups?: boolean;

  // Own profile Highlights (hidden when empty)
  highlights?: ProfileHighlightAlbum[];
  onNewHighlight?: () => void;
}

export const ProfileHeaderCard: React.FC<ProfileHeaderCardProps> = ({
  username,
  displayName,
  bio,
  avatarUrl,
  isPublic,
  isOwnProfile,
  postsCount,
  followersCount,
  followingCount,
  onPostsTap,
  onFollowersTap,
  onFollowingTap,
  onEditProfile,
  onShareProfile,
  onCreatePost,
  relationship,
  followBusy = false,
  messageBusy = false,
  followError,
  relationshipError,
  onRetryRelationship,
  onFollow,
  onUnfollow,
  onCancelRequest,
  onToggleFollow,
  onStartMessage,
  onOpenBlockConfirm,
  onOpenReportModal,
  joinedGroups = [],
  showGroups = true,
  highlights = [],
  onNewHighlight,
}) => {
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [followingMenuOpen, setFollowingMenuOpen] = useState(false);

  const isFollowing = Boolean(relationship?.iFollow);
  const isRequested = Boolean(relationship?.requested) && !isFollowing;
  const followsMe = Boolean(relationship?.followsMe);
  const isBlocked = Boolean(relationship?.isBlocked);

  const canMessage = Boolean(
    !isOwnProfile && isFollowing && followsMe && !isBlocked
  );

  const followButtonLabel = isFollowing
    ? 'Following'
    : isRequested
    ? 'Requested'
    : followsMe
    ? 'Follow back'
    : 'Follow';

  const isOutlineFollowState = isFollowing || isRequested;
  const trimmedBio = (bio || '').slice(0, 150);

  const handlePrimaryFollowClick = () => {
    if (followBusy) return;
    if (isFollowing) {
      setFollowingMenuOpen((prev) => !prev);
      return;
    }
    if (isRequested) {
      if (onCancelRequest) {
        onCancelRequest();
      } else {
        onToggleFollow?.();
      }
      return;
    }
    if (onFollow) {
      onFollow();
    } else {
      onToggleFollow?.();
    }
  };

  return (
    <div className="p-4 sm:p-space-md rounded-3xl bg-surface-container-high border border-outline-variant/20 shadow-sm flex flex-col gap-3.5">
      {/* Top Row: Large Round Photo (left) + Username & 3 Tappable Numbers (right) */}
      <div className="flex items-center gap-4 sm:gap-6">
        <div className="relative shrink-0">
          <Avatar
            src={avatarUrl}
            name={displayName || username}
            alt={username || displayName}
            size="2xl"
            ring
            className="shadow-md"
          />
          {isOwnProfile && onCreatePost && (
            <button
              type="button"
              onClick={onCreatePost}
              aria-label="New post"
              title="New post"
              className="absolute bottom-0 right-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shadow-md ring-2 ring-surface hover:scale-105 active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px] font-bold" aria-hidden="true">
                add
              </span>
            </button>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {isOwnProfile && !isPublic && (
              <span
                className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0"
                title="Private account"
                aria-label="Private account"
              >
                lock
              </span>
            )}
            <h1 className="font-headline-sm text-base sm:text-headline-sm text-on-surface font-bold truncate">
              {username}
            </h1>
            {!isOwnProfile && followsMe && !isBlocked && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-label-sm text-[10px] font-semibold shrink-0">
                Follows you
              </span>
            )}
          </div>

          {/* Three Tappable Numbers: Posts | Followers | Following */}
          <div className="grid grid-cols-3 gap-1 sm:gap-3 text-center sm:text-left">
            <button
              type="button"
              onClick={onPostsTap}
              className="py-1 px-1 rounded-xl hover:bg-surface-container transition-colors text-center sm:text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="block font-headline-sm text-base sm:text-lg font-bold text-on-surface tabular-nums leading-tight">
                {postsCount}
              </span>
              <span className="block font-label-sm text-[11px] sm:text-xs text-on-surface-variant">
                Posts
              </span>
            </button>

            <button
              type="button"
              onClick={onFollowersTap}
              className="py-1 px-1 rounded-xl hover:bg-surface-container transition-colors text-center sm:text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="block font-headline-sm text-base sm:text-lg font-bold text-on-surface tabular-nums leading-tight">
                {followersCount}
              </span>
              <span className="block font-label-sm text-[11px] sm:text-xs text-on-surface-variant">
                Followers
              </span>
            </button>

            <button
              type="button"
              onClick={onFollowingTap}
              className="py-1 px-1 rounded-xl hover:bg-surface-container transition-colors text-center sm:text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="block font-headline-sm text-base sm:text-lg font-bold text-on-surface tabular-nums leading-tight">
                {followingCount}
              </span>
              <span className="block font-label-sm text-[11px] sm:text-xs text-on-surface-variant">
                Following
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Bold Display Name & Plain-Text Bio (links not clickable) */}
      {(displayName || trimmedBio) && (
        <div className="space-y-0.5">
          {displayName && (
            <p className="font-label-lg text-sm sm:text-base font-bold text-on-surface break-words">
              {displayName}
            </p>
          )}
          {trimmedBio && (
            <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant whitespace-pre-line break-words leading-relaxed">
              {trimmedBio}
            </p>
          )}
        </div>
      )}

      {/* Joined Interest Groups Chips (when allowed) */}
      {showGroups && joinedGroups.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {joinedGroups.map((g) => (
            <Link
              key={g.id}
              to={`/groups/${encodeURIComponent(g.slug)}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary-container/55 hover:bg-secondary-container text-on-secondary-container font-label-sm text-xs font-semibold transition-colors"
            >
              <GroupIcon icon={g.icon} className="w-3.5 h-3.5 shrink-0" />
              <span>{g.name}</span>
            </Link>
          ))}
        </div>
      )}

      {/* Error messages for follow/relationship */}
      {(followError || relationshipError) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-body-sm text-xs text-error">
            {followError || relationshipError}
          </p>
          {relationshipError && onRetryRelationship && (
            <button
              type="button"
              onClick={onRetryRelationship}
              className="text-xs font-semibold text-primary underline"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Action Buttons Under Bio */}
      {isOwnProfile ? (
        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={onEditProfile}
            className="flex-1 min-h-[40px] px-4 py-2 rounded-full bg-surface-container-lowest hover:bg-surface-container text-on-surface font-label-md text-xs sm:text-sm font-bold border border-outline-variant/30 transition-colors"
          >
            Edit profile
          </button>
          <button
            type="button"
            onClick={onShareProfile}
            className="flex-1 min-h-[40px] px-4 py-2 rounded-full bg-secondary-container hover:opacity-95 text-on-secondary-container font-label-md text-xs sm:text-sm font-bold transition-opacity"
          >
            Share profile
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 pt-0.5">
          {!isBlocked ? (
            <div className="relative flex-1 min-w-0">
              <button
                type="button"
                disabled={followBusy}
                aria-expanded={isFollowing ? followingMenuOpen : undefined}
                onClick={handlePrimaryFollowClick}
                className={`w-full min-h-[40px] px-3 sm:px-4 py-2 rounded-full font-label-md text-xs sm:text-sm font-bold transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-1 ${
                  isOutlineFollowState
                    ? 'bg-transparent text-on-surface border border-outline-variant/60 hover:bg-surface-container'
                    : 'bg-primary text-on-primary hover:opacity-95'
                }`}
              >
                <span className="truncate">
                  {followBusy ? '...' : followButtonLabel}
                </span>
                {isFollowing && !followBusy && (
                  <span className="material-symbols-outlined text-[16px] shrink-0">
                    expand_more
                  </span>
                )}
              </button>

              {isFollowing && followingMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setFollowingMenuOpen(false)}
                  />
                  <div className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xl py-1.5 z-30 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setFollowingMenuOpen(false);
                        if (onUnfollow) {
                          onUnfollow();
                        } else {
                          onToggleFollow?.();
                        }
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-sm font-semibold text-error hover:bg-error-container/20 flex items-center justify-between gap-2"
                    >
                      <span>Unfollow</span>
                      <span className="material-symbols-outlined text-[18px]">
                        person_remove
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <span className="flex-1 min-w-0 min-h-[40px] px-4 py-2 rounded-full bg-surface-container text-on-surface-variant font-label-md text-xs font-semibold flex items-center justify-center">
              Blocked
            </span>
          )}

          {canMessage && (
            <button
              type="button"
              disabled={messageBusy}
              onClick={onStartMessage}
              className="flex-1 min-w-0 min-h-[40px] px-3 sm:px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs sm:text-sm font-bold hover:opacity-95 transition-opacity disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px] shrink-0">mail</span>
              <span className="truncate">{messageBusy ? 'Opening...' : 'Message'}</span>
            </button>
          )}

          {/* ⋯ Menu with Block & Report */}
          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="More profile actions"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              className="w-10 h-10 rounded-full bg-surface-container-lowest border border-outline-variant/25 flex items-center justify-center text-on-surface hover:bg-surface-container transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">more_horiz</span>
            </button>

            {moreMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setMoreMenuOpen(false)}
                />
                <div className="absolute right-0 mt-1.5 w-44 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xl py-1.5 z-30 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenBlockConfirm?.();
                    }}
                    disabled={isBlocked}
                    className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-on-surface hover:bg-surface-container flex items-center gap-2.5 disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px] text-error">
                      block
                    </span>
                    <span>{isBlocked ? 'Blocked' : 'Block'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onOpenReportModal?.();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-error hover:bg-error-container/20 flex items-center gap-2.5"
                  >
                    <span className="material-symbols-outlined text-[18px]">flag</span>
                    <span>Report</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Instagram-style Highlights Row (own profile only, hidden when 0 albums) */}
      {isOwnProfile && highlights.length > 0 && (
        <div className="pt-2 border-t border-outline-variant/25">
          <div
            className="flex items-start gap-3.5 overflow-x-auto pb-1 no-scrollbar"
            aria-label="Highlights"
          >
            {highlights.map((alb) => (
              <Link
                key={alb.id}
                to={`/collection?album=${encodeURIComponent(alb.id)}`}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group"
              >
                <div className="w-16 h-16 rounded-full p-[2px] ring-1 ring-outline-variant/50 bg-surface-container-lowest group-hover:ring-primary transition-all">
                  <div className="w-full h-full rounded-full overflow-hidden bg-surface-container flex items-center justify-center">
                    {alb.coverPhotoUrl ? (
                      <img
                        src={alb.coverPhotoUrl}
                        alt={alb.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="material-symbols-outlined text-[24px] text-primary">
                        photo_library
                      </span>
                    )}
                  </div>
                </div>
                <span className="font-label-sm text-[11px] font-medium text-on-surface truncate w-full text-center">
                  {alb.name}
                </span>
              </Link>
            ))}

            {onNewHighlight && (
              <button
                type="button"
                onClick={onNewHighlight}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group"
              >
                <div className="w-16 h-16 rounded-full border-2 border-dashed border-outline-variant/60 bg-surface-container-low group-hover:border-primary group-hover:bg-surface-container flex items-center justify-center text-on-surface-variant group-hover:text-primary transition-colors">
                  <span className="material-symbols-outlined text-[24px]">add</span>
                </div>
                <span className="font-label-sm text-[11px] font-medium text-on-surface-variant group-hover:text-on-surface truncate w-full text-center">
                  New
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
