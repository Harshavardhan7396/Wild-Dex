import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ImagePlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { GroupIcon } from '../components/groups/GroupIcon';
import { GroupLeaveModal } from '../components/groups/GroupLeaveModal';
import { GroupPostCard } from '../components/groups/GroupPostCard';
import { GroupReportModal, GroupReportTarget } from '../components/groups/GroupReportModal';
import {
  GroupPost,
  InterestGroupItem,
  createGroupPost,
  deleteGroupPost,
  fetchGroupBySlug,
  joinGroup,
  leaveGroup,
  listGroupPosts,
} from '../services/groupsService';

function getGroupSlugNotice(slug: string): string | null {
  const clean = slug.trim().toLowerCase();
  if (clean === 'mushrooms') {
    return 'Never eat a wild mushroom because of an online answer. Ask a local expert.';
  }
  if (clean === 'reptiles') {
    return 'Never handle a wild snake. Keep your distance.';
  }
  if (clean === 'dog-cat-owners' || clean === 'aquarium') {
    return 'Posts here are not vet advice. See a vet for a sick animal.';
  }
  return null;
}

const HOUSE_RULES = [
  'No harassment',
  'No spam',
  'No selling animals',
  'No exact locations of endangered species',
];

interface GroupDetailLocationState {
  prefillPost?: {
    title?: string;
    body?: string;
    photoSourceUrl?: string;
  };
}

export const GroupDetailPage: React.FC = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, userProfile } = useAuth();

  const [group, setGroup] = useState<InterestGroupItem | null>(null);
  const [groupLoading, setGroupLoading] = useState(true);
  const [groupError, setGroupError] = useState<string | null>(null);

  const [membershipBusy, setMembershipBusy] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [membershipError, setMembershipError] = useState<{
    message: string;
    action: 'join' | 'leave';
  } | null>(null);

  const [rulesOpen, setRulesOpen] = useState(false);

  // Posts feed state
  const [posts, setPosts] = useState<GroupPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  // "Share something" composer state
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [prefillPhotoUrl, setPrefillPhotoUrl] = useState<string | null>(null);
  const [creatingPost, setCreatingPost] = useState(false);
  const [createPostError, setCreatePostError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLElement | null>(null);

  // Post delete confirmation & report state
  const [postToDelete, setPostToDelete] = useState<GroupPost | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<GroupReportTarget | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  useEffect(() => {
    const state = location.state as GroupDetailLocationState | null;
    const prefill = state?.prefillPost;
    if (!prefill) return;

    if (typeof prefill.title === 'string') {
      setPostTitle(prefill.title.slice(0, 120));
    }
    if (typeof prefill.body === 'string') {
      setPostBody(prefill.body.slice(0, 2000));
    }
    if (typeof prefill.photoSourceUrl === 'string' && prefill.photoSourceUrl.trim()) {
      setPhotoFile(null);
      setPhotoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPrefillPhotoUrl(prefill.photoSourceUrl.trim());
    }
    setCreatePostError(null);
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    if (!postToDelete) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingPost) {
        setPostToDelete(null);
        setDeletePostError(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [postToDelete, deletingPost]);

  const loadPosts = useCallback(async (groupId: string) => {
    setPostsLoading(true);
    setPostsError(null);
    setLoadMoreError(null);
    try {
      const res = await listGroupPosts({ groupId, offset: 0 });
      setPosts(res.posts);
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setPostsError(
        err instanceof Error ? err.message : 'Could not load posts right now.'
      );
    } finally {
      setPostsLoading(false);
    }
  }, []);

  const loadGroupAndPosts = useCallback(async () => {
    if (!currentUser) {
      setGroup(null);
      setPosts([]);
      setGroupLoading(false);
      setPostsLoading(false);
      setGroupError(null);
      return;
    }

    setGroupLoading(true);
    setGroupError(null);
    setMembershipError(null);

    try {
      const loaded = await fetchGroupBySlug(slug);
      setGroup(loaded);
      await loadPosts(loaded.id);
    } catch (err: unknown) {
      setGroup(null);
      setPosts([]);
      setPostsLoading(false);
      setGroupError(
        err instanceof Error ? err.message : 'Could not load this interest group.'
      );
    } finally {
      setGroupLoading(false);
    }
  }, [currentUser?.id, slug, loadPosts]);

  useEffect(() => {
    loadGroupAndPosts();
  }, [loadGroupAndPosts]);

  const handleLoadMore = async () => {
    if (!group || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await listGroupPosts({
        groupId: group.id,
        offset: posts.length,
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const next = res.posts.filter((p) => !seen.has(p.id));
        return [...prev, ...next];
      });
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setLoadMoreError(
        err instanceof Error ? err.message : 'Could not load more posts.'
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleJoin = async () => {
    if (!group || membershipBusy) return;

    setMembershipError(null);
    const prevIsMember = group.isMember;
    const prevMemberCount = group.memberCount;

    setMembershipBusy(true);
    setGroup((prev) =>
      prev
        ? {
            ...prev,
            isMember: true,
            memberCount: prev.isMember ? prev.memberCount : prev.memberCount + 1,
          }
        : prev
    );

    try {
      await joinGroup(group.id);
      setToast(`Joined ${group.name}`);
    } catch (err: unknown) {
      setGroup((prev) =>
        prev
          ? {
              ...prev,
              isMember: prevIsMember,
              memberCount: prevMemberCount,
            }
          : prev
      );
      setMembershipError({
        message:
          err instanceof Error ? err.message : `Could not join ${group.name}.`,
        action: 'join',
      });
    } finally {
      setMembershipBusy(false);
    }
  };

  const handleConfirmLeave = async () => {
    if (!group || membershipBusy) return;

    setLeaveOpen(false);
    setMembershipError(null);
    const prevIsMember = group.isMember;
    const prevMemberCount = group.memberCount;

    setMembershipBusy(true);
    setGroup((prev) =>
      prev
        ? {
            ...prev,
            isMember: false,
            memberCount: Math.max(0, prev.memberCount - 1),
          }
        : prev
    );

    try {
      await leaveGroup(group.id);
      setToast(`Left ${group.name}`);
    } catch (err: unknown) {
      setGroup((prev) =>
        prev
          ? {
              ...prev,
              isMember: prevIsMember,
              memberCount: prevMemberCount,
            }
          : prev
      );
      setMembershipError({
        message:
          err instanceof Error ? err.message : `Could not leave ${group.name}.`,
        action: 'leave',
      });
    } finally {
      setMembershipBusy(false);
    }
  };

  const handleSelectPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPrefillPhotoUrl(null);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setCreatePostError(null);
  };

  const handleClearPhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPrefillPhotoUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!group || !group.isMember || creatingPost) return;

    if (!postBody.trim()) {
      setCreatePostError('Please write something to share.');
      return;
    }

    setCreatingPost(true);
    setCreatePostError(null);
    try {
      const created = await createGroupPost({
        groupId: group.id,
        title: postTitle,
        body: postBody,
        photoSource: photoFile || prefillPhotoUrl,
        fallbackAuthor: {
          id: currentUser?.id,
          displayName:
            userProfile?.displayName || currentUser?.displayName || 'Explorer',
          avatarUrl: userProfile?.photoURL || currentUser?.photoURL || '',
        },
      });
      setPosts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setPostTitle('');
      setPostBody('');
      handleClearPhoto();
      setToast('Post shared.');
    } catch (err: unknown) {
      setCreatePostError(
        err instanceof Error ? err.message : 'Could not publish your post.'
      );
    } finally {
      setCreatingPost(false);
    }
  };

  const handlePostUpdated = (
    postId: string,
    updated: { title: string; body: string }
  ) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, title: updated.title, body: updated.body } : p
      )
    );
    setToast('Post updated.');
  };

  const handleCommentCountDelta = (postId: string, delta: number) => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, commentCount: Math.max(0, p.commentCount + delta) }
          : p
      )
    );
  };

  const handleConfirmDeletePost = async () => {
    if (!postToDelete || deletingPost) return;
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      await deleteGroupPost({
        postId: postToDelete.id,
        photoPath: postToDelete.photoPath,
      });
      const removedId = postToDelete.id;
      setPosts((prev) => prev.filter((p) => p.id !== removedId));
      setPostToDelete(null);
      setToast('Post deleted.');
    } catch (err: unknown) {
      setDeletePostError(
        err instanceof Error ? err.message : 'Could not delete this post.'
      );
    } finally {
      setDeletingPost(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="flex flex-col w-full px-3 sm:px-margin pb-12 pt-4">
        <AuthPromptCard
          title="Sign in to view this group"
          description="Join rooms for your favorite nature hobbies, share photos, and join the conversation."
          icon="groups"
        />
      </div>
    );
  }

  const noticeText = getGroupSlugNotice(group?.slug || slug);
  const currentUserAuthor = {
    id: currentUser.id,
    displayName:
      userProfile?.displayName || currentUser.displayName || 'Explorer',
    avatarUrl: userProfile?.photoURL || currentUser.photoURL || '',
  };

  return (
    <div className="flex flex-col w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      <div>
        <Link
          to="/groups"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -ml-2 rounded-full text-sm font-semibold text-on-surface-variant hover:text-primary hover:bg-surface-container transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Back to Groups</span>
        </Link>
      </div>

      {/* Slug-specific Safety / Advice Notice */}
      {noticeText && (
        <div
          role="note"
          className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5"
        >
          <AlertTriangle
            className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="font-body-sm text-xs sm:text-sm font-semibold leading-relaxed">
            {noticeText}
          </p>
        </div>
      )}

      {/* Group Header Loading Skeleton */}
      {groupLoading && (
        <div className="space-y-4 animate-pulse" aria-label="Loading interest group">
          <div className="p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/20 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-surface-container-high shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-5 w-1/2 rounded bg-surface-container-high" />
                <div className="h-4 w-full rounded bg-surface-container-high" />
                <div className="h-4 w-3/4 rounded bg-surface-container-high" />
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-outline-variant/15">
              <div className="h-3.5 w-28 rounded bg-surface-container-high" />
              <div className="h-11 w-24 rounded-full bg-surface-container-high" />
            </div>
          </div>
        </div>
      )}

      {/* Group Load Error with Retry */}
      {!groupLoading && groupError && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-body-md text-on-surface font-medium max-w-md">
            {groupError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={loadGroupAndPosts}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
            >
              Retry
            </button>
            <Link
              to="/groups"
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-on-surface font-label-md font-semibold inline-flex items-center"
            >
              All groups
            </Link>
          </div>
        </div>
      )}

      {/* Membership Action Error Banner */}
      {membershipError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-error-container/35 border border-error/35 flex flex-wrap items-center justify-between gap-2.5 text-sm text-on-surface"
        >
          <span className="font-medium min-w-0 break-words flex-1">
            {membershipError.message}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const action = membershipError.action;
                setMembershipError(null);
                if (action === 'join') handleJoin();
                else setLeaveOpen(true);
              }}
              className="px-4 py-1.5 min-h-[40px] rounded-full bg-error text-on-error font-label-md text-xs font-semibold shadow-sm"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setMembershipError(null)}
              aria-label="Dismiss error"
              className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {!groupLoading && !groupError && group && (
        <>
          {/* Group Header Card */}
          <section className="p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-4 min-w-0">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center shrink-0">
                <GroupIcon icon={group.icon} className="w-6 h-6" />
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <h1 className="font-headline-sm sm:font-headline-md text-on-surface font-bold leading-snug break-words">
                  {group.name}
                </h1>
                {group.description && (
                  <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed break-words">
                    {group.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant/20 min-w-0">
              <span className="text-xs sm:text-sm text-on-surface-variant font-medium tabular-nums">
                {group.memberCount === 1
                  ? '1 member'
                  : `${group.memberCount} members`}
              </span>

              <button
                type="button"
                disabled={membershipBusy}
                onClick={() => (group.isMember ? setLeaveOpen(true) : handleJoin())}
                aria-pressed={group.isMember}
                className={`px-5 py-2.5 min-h-[44px] rounded-full font-label-md text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-60 ${
                  group.isMember
                    ? 'bg-secondary-container text-on-secondary-container border border-secondary/30 hover:bg-secondary-container/80'
                    : 'bg-primary text-on-primary shadow-sm hover:opacity-95'
                }`}
              >
                {group.isMember && (
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{group.isMember ? 'Leave' : 'Join'}</span>
              </button>
            </div>
          </section>

          {/* Collapsed "Be kind" House Rules Box */}
          <section className="rounded-2xl bg-surface-container-low border border-outline-variant/25 overflow-hidden">
            <button
              type="button"
              aria-expanded={rulesOpen}
              onClick={() => setRulesOpen((prev) => !prev)}
              className="w-full px-4 py-3 min-h-[44px] flex items-center justify-between gap-2 text-left hover:bg-surface-container/60 transition-colors"
            >
              <span className="font-label-md text-sm font-semibold text-on-surface">
                Be kind
              </span>
              <ChevronDown
                className={`w-4 h-4 text-on-surface-variant shrink-0 transition-transform ${
                  rulesOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {rulesOpen && (
              <div className="px-4 pb-3.5 pt-1 border-t border-outline-variant/20">
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-on-surface-variant">
                  {HOUSE_RULES.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Share Something Composer (Members) or Join Prompt (Non-members) */}
          {group.isMember ? (
            <section
              ref={composerRef}
              className="p-4 sm:p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 min-w-0"
            >
              <h2 className="font-headline-sm text-base text-on-surface font-bold">
                Share something
              </h2>

              <form onSubmit={handleCreatePost} className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-on-surface-variant">
                    <label htmlFor="group-post-title" className="font-medium">
                      Title (optional)
                    </label>
                    <span className="tabular-nums">{postTitle.length}/120</span>
                  </div>
                  <input
                    id="group-post-title"
                    type="text"
                    maxLength={120}
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="Add a short title..."
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-on-surface-variant">
                    <label htmlFor="group-post-body" className="font-medium">
                      Your message
                    </label>
                    <span className="tabular-nums">{postBody.length}/2000</span>
                  </div>
                  <textarea
                    id="group-post-body"
                    rows={3}
                    maxLength={2000}
                    required
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder={`Share a sighting, question, or tip with ${group.name}...`}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary resize-y"
                  />
                </div>

                {(photoPreviewUrl || prefillPhotoUrl) && (
                  <div className="relative rounded-2xl overflow-hidden bg-surface-container border border-outline-variant/25 max-h-64">
                    <img
                      src={photoPreviewUrl || prefillPhotoUrl || ''}
                      alt="Selected upload preview"
                      className="w-full max-h-64 object-cover"
                    />
                    <button
                      type="button"
                      onClick={handleClearPhoto}
                      aria-label="Remove photo"
                      className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black/85"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {createPostError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-error-container/30 border border-error/30 text-xs text-on-error-container font-medium"
                  >
                    {createPostError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="min-w-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleSelectPhoto}
                      className="sr-only"
                      id="group-post-photo-input"
                    />
                    <label
                      htmlFor="group-post-photo-input"
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface text-xs sm:text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ImagePlus className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                      <span>{photoFile || prefillPhotoUrl ? 'Change photo' : 'Add photo'}</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={creatingPost || !postBody.trim()}
                    className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-50 shrink-0"
                  >
                    {creatingPost ? 'Posting...' : 'Post'}
                  </button>
                </div>
              </form>
            </section>
          ) : (
            <section className="p-4 sm:p-5 rounded-3xl bg-surface-container-low border border-outline-variant/25 flex flex-wrap items-center justify-between gap-3">
              <p className="font-body-sm text-sm text-on-surface font-medium">
                Join this group to post.
              </p>
              <button
                type="button"
                disabled={membershipBusy}
                onClick={handleJoin}
                className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary text-sm font-semibold shadow-sm hover:opacity-95 disabled:opacity-60"
              >
                Join
              </button>
            </section>
          )}

          {/* Posts Feed Loading Skeleton */}
          {postsLoading && (
            <div className="space-y-3 animate-pulse" aria-label="Loading posts">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="p-5 rounded-3xl bg-surface-container-lowest border border-outline-variant/20 space-y-3"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-surface-container-high shrink-0" />
                    <div className="h-3.5 w-32 rounded bg-surface-container-high" />
                  </div>
                  <div className="h-4 w-2/3 rounded bg-surface-container-high" />
                  <div className="h-3.5 w-full rounded bg-surface-container-high" />
                  <div className="h-3.5 w-4/5 rounded bg-surface-container-high" />
                </div>
              ))}
            </div>
          )}

          {/* Posts Load Error with Retry */}
          {!postsLoading && postsError && (
            <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
              <span className="material-symbols-outlined text-[30px] text-error" aria-hidden="true">
                error_outline
              </span>
              <p className="font-body-md text-body-md text-on-surface font-medium max-w-md">
                {postsError}
              </p>
              <button
                type="button"
                onClick={() => loadPosts(group.id)}
                className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
              >
                Retry
              </button>
            </div>
          )}

          {/* Empty Posts State */}
          {!postsLoading && !postsError && posts.length === 0 && (
            <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center space-y-2">
              <p className="font-body-md text-sm sm:text-base text-on-surface font-medium">
                No posts yet. Start the conversation!
              </p>
            </div>
          )}

          {/* Posts List */}
          {!postsLoading && !postsError && posts.length > 0 && (
            <div className="space-y-3">
              {posts.map((post) => (
                <GroupPostCard
                  key={post.id}
                  post={post}
                  currentUserId={currentUser.id}
                  currentUserAuthor={currentUserAuthor}
                  isMember={group.isMember}
                  onPostUpdated={handlePostUpdated}
                  onRequestDeletePost={(target) => {
                    setDeletePostError(null);
                    setPostToDelete(target);
                  }}
                  onCommentCountDelta={handleCommentCountDelta}
                  onReport={setReportTarget}
                />
              ))}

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
        </>
      )}

      {/* Leave Group Confirmation Modal */}
      <GroupLeaveModal
        group={leaveOpen ? group : null}
        busy={membershipBusy}
        onCancel={() => setLeaveOpen(false)}
        onConfirm={handleConfirmLeave}
      />

      {/* Delete Post Confirmation Modal */}
      {postToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-group-post-title"
          onClick={() => {
            if (!deletingPost) {
              setPostToDelete(null);
              setDeletePostError(null);
            }
          }}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-surface p-6 shadow-2xl border border-outline-variant/30 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="delete-group-post-title"
                className="font-headline-sm text-lg text-on-surface font-bold"
              >
                Delete this post?
              </h2>
              <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
                This post and its comments will be permanently removed.
              </p>
            </div>

            {deletePostError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-error-container/30 border border-error/30 text-xs text-on-error-container font-medium"
              >
                {deletePostError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingPost}
                onClick={() => {
                  setPostToDelete(null);
                  setDeletePostError(null);
                }}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPost}
                onClick={handleConfirmDeletePost}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-error text-on-error font-label-md text-sm font-semibold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {deletingPost ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      <GroupReportModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(msg) => setToast(msg)}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};
