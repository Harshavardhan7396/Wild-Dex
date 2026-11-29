import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Flag, MessageSquare, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import {
  GroupAuthor,
  GroupComment,
  GroupPost,
  createGroupComment,
  deleteGroupComment,
  formatRelativeTime,
  listGroupComments,
  updateGroupPost,
} from '../../services/groupsService';
import { GroupReportTarget } from './GroupReportModal';

interface GroupPostCardProps {
  post: GroupPost;
  currentUserId: string;
  currentUserAuthor: Partial<GroupAuthor>;
  isMember: boolean;
  onPostUpdated: (postId: string, updated: { title: string; body: string }) => void;
  onRequestDeletePost: (post: GroupPost) => void;
  onCommentCountDelta: (postId: string, delta: number) => void;
  onReport: (target: GroupReportTarget) => void;
}

const AuthorBadge: React.FC<{ author: GroupAuthor; size?: 'md' | 'sm' }> = ({
  author,
  size = 'md',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const label = author.displayName || author.username || 'Explorer';
  const initial = (label.trim().charAt(0) || 'E').toUpperCase();
  const hasProfile = Boolean(author.username && author.username.trim());
  const avatarClass = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-xs';

  const inner = (
    <>
      {author.avatarUrl && !imgFailed ? (
        <img
          src={author.avatarUrl}
          alt={label}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${avatarClass} rounded-full object-cover shrink-0 bg-surface-container`}
        />
      ) : (
        <span
          aria-hidden="true"
          className={`${avatarClass} rounded-full bg-primary-container text-on-primary-container font-bold flex items-center justify-center shrink-0 select-none`}
        >
          {initial}
        </span>
      )}
      <span className="font-label-md text-xs sm:text-sm text-on-surface font-semibold truncate">
        {label}
      </span>
    </>
  );

  if (!hasProfile) {
    return <span className="inline-flex items-center gap-2 min-w-0">{inner}</span>;
  }

  return (
    <Link
      to={`/u/${encodeURIComponent(author.username)}`}
      className="inline-flex items-center gap-2 min-w-0 rounded-full hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors"
    >
      {inner}
    </Link>
  );
};

export const GroupPostCard: React.FC<GroupPostCardProps> = ({
  post,
  currentUserId,
  currentUserAuthor,
  isMember,
  onPostUpdated,
  onRequestDeletePost,
  onCommentCountDelta,
  onReport,
}) => {
  const isAuthor = post.authorId === currentUserId;

  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);

  // Edit post state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(post.title);
  const [editBody, setEditBody] = useState(post.body);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Comments state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [comments, setComments] = useState<GroupComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);

  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentSubmitError, setCommentSubmitError] = useState<string | null>(null);

  const [openCommentMenuId, setOpenCommentMenuId] = useState<string | null>(null);
  const [deletingCommentIds, setDeletingCommentIds] = useState<Record<string, boolean>>({});
  const [commentActionError, setCommentActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!postMenuOpen && !openCommentMenuId) return;
    const handleOutside = () => {
      setPostMenuOpen(false);
      setOpenCommentMenuId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPostMenuOpen(false);
        setOpenCommentMenuId(null);
      }
    };
    document.addEventListener('click', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('click', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [postMenuOpen, openCommentMenuId]);

  const fetchComments = async () => {
    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const list = await listGroupComments(post.id);
      setComments(list);
      setCommentsLoaded(true);
    } catch (err: unknown) {
      setCommentsError(
        err instanceof Error ? err.message : 'Could not load comments.'
      );
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleToggleComments = () => {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && !commentsLoaded && !commentsLoading) {
      fetchComments();
    }
  };

  const handleStartEdit = () => {
    setPostMenuOpen(false);
    setEditTitle(post.title);
    setEditBody(post.body);
    setEditError(null);
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEdit) return;
    if (!editBody.trim()) {
      setEditError('Please write some text for your post.');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await updateGroupPost({
        postId: post.id,
        title: editTitle,
        body: editBody,
      });
      onPostUpdated(post.id, updated);
      setEditing(false);
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : 'Could not save your changes.'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingComment || !isMember) return;
    if (!commentText.trim()) {
      setCommentSubmitError('Please write a comment.');
      return;
    }

    setSubmittingComment(true);
    setCommentSubmitError(null);
    try {
      const created = await createGroupComment({
        postId: post.id,
        body: commentText,
        fallbackAuthor: currentUserAuthor,
      });
      setComments((prev) => [...prev, created]);
      setCommentText('');
      setCommentsLoaded(true);
      onCommentCountDelta(post.id, 1);
    } catch (err: unknown) {
      setCommentSubmitError(
        err instanceof Error ? err.message : 'Could not post comment.'
      );
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (comment: GroupComment) => {
    if (deletingCommentIds[comment.id]) return;
    setOpenCommentMenuId(null);
    setCommentActionError(null);
    setDeletingCommentIds((prev) => ({ ...prev, [comment.id]: true }));
    try {
      await deleteGroupComment(comment.id);
      setComments((prev) => prev.filter((c) => c.id !== comment.id));
      onCommentCountDelta(post.id, -1);
    } catch (err: unknown) {
      setCommentActionError(
        err instanceof Error ? err.message : 'Could not delete this comment.'
      );
    } finally {
      setDeletingCommentIds((prev) => {
        const next = { ...prev };
        delete next[comment.id];
        return next;
      });
    }
  };

  const displayCommentCount = commentsLoaded
    ? Math.max(post.commentCount, comments.length)
    : post.commentCount;

  const commentCountText =
    displayCommentCount === 1
      ? '1 comment'
      : `${displayCommentCount} comments`;

  return (
    <article className="p-4 sm:p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 min-w-0">
      {/* Author + Time + ⋯ Menu */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <AuthorBadge author={post.author} />
          <span aria-hidden="true" className="text-xs text-on-surface-variant">
            ·
          </span>
          <span className="text-xs text-on-surface-variant whitespace-nowrap">
            {formatRelativeTime(post.createdAt)}
          </span>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="Post options"
            aria-expanded={postMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenCommentMenuId(null);
              setPostMenuOpen((prev) => !prev);
            }}
            className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors"
          >
            <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
          </button>

          {postMenuOpen && (
            <div
              role="menu"
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-11 z-30 w-44 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xl py-1.5"
            >
              {isAuthor && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleStartEdit}
                    className="w-full px-3.5 py-2.5 min-h-[44px] flex items-center gap-2.5 text-sm font-medium text-on-surface hover:bg-surface-container-low text-left"
                  >
                    <Pencil className="w-4 h-4 text-secondary shrink-0" aria-hidden="true" />
                    <span>Edit post</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPostMenuOpen(false);
                      onRequestDeletePost(post);
                    }}
                    className="w-full px-3.5 py-2.5 min-h-[44px] flex items-center gap-2.5 text-sm font-medium text-error hover:bg-error-container/20 text-left"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Delete post</span>
                  </button>
                </>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPostMenuOpen(false);
                  onReport({
                    type: 'group_post',
                    id: post.id,
                    label: post.title || post.body.slice(0, 60),
                  });
                }}
                className="w-full px-3.5 py-2.5 min-h-[44px] flex items-center gap-2.5 text-sm font-medium text-on-surface hover:bg-surface-container-low text-left"
              >
                <Flag className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                <span>Report</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Content or Edit Form */}
      {editing ? (
        <form onSubmit={handleSaveEdit} className="space-y-3 pt-1">
          <div className="space-y-1">
            <label
              htmlFor={`edit-title-${post.id}`}
              className="block text-xs font-semibold text-on-surface-variant"
            >
              Title (optional)
            </label>
            <input
              id={`edit-title-${post.id}`}
              type="text"
              maxLength={120}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Add a title..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm text-on-surface focus:outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <label htmlFor={`edit-body-${post.id}`} className="font-semibold">
                Post text
              </label>
              <span className="tabular-nums">{editBody.length}/2000</span>
            </div>
            <textarea
              id={`edit-body-${post.id}`}
              rows={4}
              maxLength={2000}
              required
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm text-on-surface focus:outline-none focus:border-primary resize-y"
            />
          </div>

          {editError && (
            <p role="alert" className="text-xs text-error font-medium">
              {editError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditing(false)}
              className="px-4 py-2 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface text-xs sm:text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-5 py-2 min-h-[44px] rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-60"
            >
              {savingEdit ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-2.5 min-w-0">
          {post.title && (
            <h3 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold leading-snug break-words">
              {post.title}
            </h3>
          )}

          <p className="font-body-sm text-sm text-on-surface leading-relaxed whitespace-pre-wrap break-words">
            {post.body}
          </p>

          {post.photoUrl && !photoBroken && (
            <div className="rounded-2xl overflow-hidden bg-surface-container border border-outline-variant/20 max-h-[420px]">
              <img
                src={post.photoUrl}
                alt={post.title || 'Group post photo'}
                referrerPolicy="no-referrer"
                onError={() => setPhotoBroken(true)}
                className="w-full max-h-[420px] object-cover"
              />
            </div>
          )}
        </div>
      )}

      {/* Footer: Comment Count Toggle */}
      <div className="pt-2 border-t border-outline-variant/20 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggleComments}
          aria-expanded={commentsOpen}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 -ml-2 min-h-[44px] rounded-full text-xs sm:text-sm font-semibold text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors tabular-nums"
        >
          <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{commentCountText}</span>
        </button>
      </div>

      {/* Expandable Comments Section */}
      {commentsOpen && (
        <div className="pt-3 border-t border-outline-variant/20 space-y-3 min-w-0">
          {commentsLoading && (
            <div className="space-y-2.5 animate-pulse" aria-label="Loading comments">
              {[0, 1].map((idx) => (
                <div key={idx} className="space-y-1.5 py-1">
                  <div className="h-3.5 w-28 rounded bg-surface-container-high" />
                  <div className="h-3.5 w-3/4 rounded bg-surface-container-high" />
                </div>
              ))}
            </div>
          )}

          {!commentsLoading && commentsError && (
            <div className="p-3 rounded-xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2 text-xs">
              <span className="text-on-surface font-medium">{commentsError}</span>
              <button
                type="button"
                onClick={fetchComments}
                className="px-3 py-1.5 min-h-[36px] rounded-full bg-primary text-on-primary font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {commentActionError && (
            <p role="alert" className="text-xs text-error font-medium">
              {commentActionError}
            </p>
          )}

          {!commentsLoading && !commentsError && comments.length === 0 && (
            <p className="text-xs text-on-surface-variant">
              No comments yet.
            </p>
          )}

          {!commentsLoading && !commentsError && comments.length > 0 && (
            <ul className="divide-y divide-outline-variant/20">
              {comments.map((comment) => {
                const isCommentAuthor = comment.authorId === currentUserId;
                const menuOpen = openCommentMenuId === comment.id;
                const isDeleting = Boolean(deletingCommentIds[comment.id]);
                return (
                  <li key={comment.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <AuthorBadge author={comment.author} size="sm" />
                        <span aria-hidden="true" className="text-xs text-on-surface-variant">
                          ·
                        </span>
                        <span className="text-[11px] text-on-surface-variant whitespace-nowrap">
                          {formatRelativeTime(comment.createdAt)}
                        </span>
                      </div>

                      <div className="relative shrink-0">
                        <button
                          type="button"
                          disabled={isDeleting}
                          aria-label="Comment options"
                          aria-expanded={menuOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPostMenuOpen(false);
                            setOpenCommentMenuId((prev) =>
                              prev === comment.id ? null : comment.id
                            );
                          }}
                          className="w-9 h-9 min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-colors"
                        >
                          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                        </button>

                        {menuOpen && (
                          <div
                            role="menu"
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-9 z-30 w-40 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 shadow-xl py-1"
                          >
                            {isCommentAuthor && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => handleDeleteComment(comment)}
                                className="w-full px-3.5 py-2 min-h-[44px] flex items-center gap-2 text-xs sm:text-sm font-medium text-error hover:bg-error-container/20 text-left"
                              >
                                <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Delete</span>
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenCommentMenuId(null);
                                onReport({
                                  type: 'group_comment',
                                  id: comment.id,
                                  label: comment.body.slice(0, 60),
                                });
                              }}
                              className="w-full px-3.5 py-2 min-h-[44px] flex items-center gap-2 text-xs sm:text-sm font-medium text-on-surface hover:bg-surface-container-low text-left"
                            >
                              <Flag className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
                              <span>Report</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-on-surface leading-relaxed whitespace-pre-wrap break-words pl-9">
                      {comment.body}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Member Comment Box */}
          {isMember ? (
            <form onSubmit={handleSubmitComment} className="space-y-2 pt-1">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment..."
                  aria-label="Write a comment"
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={submittingComment || !commentText.trim()}
                  className="px-4 py-2 min-h-[44px] rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {submittingComment ? 'Posting...' : 'Comment'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant">
                <span>{commentSubmitError ? <span className="text-error font-medium">{commentSubmitError}</span> : null}</span>
                <span className="tabular-nums">{commentText.length}/500</span>
              </div>
            </form>
          ) : (
            <p className="text-xs text-on-surface-variant pt-1">
              Join this group to comment.
            </p>
          )}
        </div>
      )}
    </article>
  );
};
