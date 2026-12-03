import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  FOLLOWERS_REFRESH_EVENT,
  FollowListKind,
  PUBLIC_SITE_URL,
  ProfileHighlightAlbum,
  PublicProfileData,
  PublicUserPost,
  PublicCollectionItem,
  UserRelationship,
  emitFollowersRefresh,
  getProfileByUsername,
  fetchMyCommunityPosts,
  fetchProfileHighlightAlbums,
  fetchPublicUserPosts,
  fetchPublicUserCollection,
  fetchRelationship,
  fetchUserFollowCounts,
  followUser,
  unfollowUser,
  blockUser,
  reportUser,
} from '../services/publicProfileService';
import { NOTIFICATIONS_REFRESH_EVENT } from '../services/notificationsService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  FollowListSheet,
  FollowCountsDelta,
} from '../components/profile/FollowListSheet';
import { ProfileHeaderCard } from '../components/profile/ProfileHeaderCard';
import { PostsPhotoGrid } from '../components/profile/PostsPhotoGrid';
import { EditProfileModal } from '../components/profile/EditProfileModal';
import { CreateAlbumModal } from '../components/collection/CreateAlbumModal';
import { CommunityPostComposerModal } from '../components/community/CommunityPostComposerModal';
import {
  COMMUNITY_POST_CREATED_EVENT,
  CommunityPost,
} from '../services/communityService';
import { startConversation } from '../services/chatService';
import {
  AskQuestion,
  ProfileAskAnswer,
  fetchHelperCount,
  listAnswersByAuthor,
  listQuestionsByAuthor,
} from '../services/askService';
import {
  ProfileAnswersTab,
  ProfileQuestionsTab,
} from '../components/ask/ProfileAskTabs';
import {
  JoinedGroupSummary,
  fetchUserJoinedGroups,
} from '../services/groupsService';
import {
  fetchFeaturedDatesForPosts,
  fetchMyNominatedPostIds,
} from '../services/photoOfTheDayService';

const REPORT_REASONS = [
  'Spam or misleading sightings',
  'Harassment or inappropriate behavior',
  'Impersonation',
  'Inappropriate content or photos',
];

type PublicProfileTab = 'posts' | 'collection' | 'questions' | 'answers';

export const PublicProfilePage: React.FC = () => {
  const { username = '' } = useParams<{ username: string }>();
  const navigate = useNavigate();
  const { currentUser, setAuthModalOpen, applyLocalProfileUpdate } = useAuth();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [relationship, setRelationship] = useState<UserRelationship>({
    iFollow: false,
    followsMe: false,
    isBlocked: false,
  });
  const [relationshipError, setRelationshipError] = useState<string | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<PublicProfileTab>('posts');

  const [posts, setPosts] = useState<PublicUserPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [featuredByPostId, setFeaturedByPostId] = useState<Record<string, string>>({});
  const [nominatedPostIds, setNominatedPostIds] = useState<Set<string>>(() => new Set());

  const [collectionItems, setCollectionItems] = useState<PublicCollectionItem[]>([]);
  const [collectionLoading, setCollectionLoading] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);

  const [helperCount, setHelperCount] = useState<number>(0);
  const [userQuestions, setUserQuestions] = useState<AskQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);

  const [userAnswers, setUserAnswers] = useState<ProfileAskAnswer[]>([]);
  const [answersLoading, setAnswersLoading] = useState(false);
  const [answersError, setAnswersError] = useState<string | null>(null);

  const [joinedGroups, setJoinedGroups] = useState<JoinedGroupSummary[]>([]);
  const [highlights, setHighlights] = useState<ProfileHighlightAlbum[]>([]);

  // Sheets & Modals
  const [followSheetOpen, setFollowSheetOpen] = useState(false);
  const [followSheetTab, setFollowSheetTab] = useState<FollowListKind>('followers');
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [newPostOpen, setNewPostOpen] = useState(false);

  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [confirmCancelRequestOpen, setConfirmCancelRequestOpen] = useState(false);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportNotes, setReportNotes] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportModalError, setReportModalError] = useState<string | null>(null);

  const [messageBusy, setMessageBusy] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);

  const tabsRef = useRef<HTMLDivElement | null>(null);

  const isOwnProfile = Boolean(
    profile && (profile.isMe || (currentUser && currentUser.id === profile.id))
  );

  const prependCreatedPost = useCallback((created: CommunityPost) => {
    const mapped: PublicUserPost = {
      id: created.id,
      userId: created.userId,
      speciesName: created.speciesName,
      scientificName: created.scientificName,
      caption: created.caption,
      photoUrl: created.photoUrl,
      visibility: created.visibility,
      createdAt: created.createdAt,
    };
    let added = false;
    setPosts((prev) => {
      if (prev.some((p) => p.id === mapped.id)) return prev;
      added = true;
      return [mapped, ...prev];
    });
    if (added) {
      setProfile((prev) =>
        prev ? { ...prev, postsCount: prev.postsCount + 1 } : prev
      );
    }
  }, []);

  const handleNominationChange = useCallback((postId: string, nominated: boolean) => {
    setNominatedPostIds((prev) => {
      const next = new Set(prev);
      if (nominated) next.add(postId);
      else next.delete(postId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!isOwnProfile || !currentUser) return;
    const handleExternalPost = (evt: Event) => {
      const created = (evt as CustomEvent<CommunityPost | undefined>).detail;
      if (!created?.id || created.userId !== currentUser.id) return;
      prependCreatedPost(created);
    };
    window.addEventListener(COMMUNITY_POST_CREATED_EVENT, handleExternalPost);
    return () => {
      window.removeEventListener(COMMUNITY_POST_CREATED_EVENT, handleExternalPost);
    };
  }, [isOwnProfile, currentUser?.id, prependCreatedPost]);
  const canViewProfile = Boolean(profile && (profile.canView || isOwnProfile));

  const showToast = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(null), 3000);
  };

  const loadPosts = useCallback(async (targetUserId: string, asSelf: boolean) => {
    setPostsLoading(true);
    setPostsError(null);
    try {
      const [data, nominated] = await Promise.all([
        asSelf
          ? fetchMyCommunityPosts(targetUserId)
          : fetchPublicUserPosts(targetUserId),
        asSelf ? fetchMyNominatedPostIds() : Promise.resolve(new Set<string>()),
      ]);
      setPosts(data);
      setNominatedPostIds(nominated);
      const featured = await fetchFeaturedDatesForPosts(data.map((p) => p.id));
      setFeaturedByPostId(featured);
    } catch (err: any) {
      setPostsError(err?.message || 'Could not load posts.');
    } finally {
      setPostsLoading(false);
    }
  }, []);

  const loadCollection = useCallback(async (targetUserId: string) => {
    setCollectionLoading(true);
    setCollectionError(null);
    try {
      const data = await fetchPublicUserCollection(targetUserId);
      setCollectionItems(data);
    } catch (err: any) {
      setCollectionError(err?.message || 'Could not load collection.');
    } finally {
      setCollectionLoading(false);
    }
  }, []);

  const loadUserQuestions = useCallback(async (targetUserId: string) => {
    setQuestionsLoading(true);
    setQuestionsError(null);
    try {
      const data = await listQuestionsByAuthor(targetUserId);
      setUserQuestions(data);
    } catch (err: any) {
      setQuestionsError(err?.message || 'Could not load questions.');
    } finally {
      setQuestionsLoading(false);
    }
  }, []);

  const loadUserAnswers = useCallback(async (targetUserId: string) => {
    setAnswersLoading(true);
    setAnswersError(null);
    try {
      const data = await listAnswersByAuthor(targetUserId);
      setUserAnswers(data);
    } catch (err: any) {
      setAnswersError(err?.message || 'Could not load answers.');
    } finally {
      setAnswersLoading(false);
    }
  }, []);

  const loadHighlights = useCallback(async (userId: string) => {
    try {
      const list = await fetchProfileHighlightAlbums(userId);
      setHighlights(list);
    } catch {
      setHighlights([]);
    }
  }, []);

  const loadRelationshipState = useCallback(
    async (
      targetUserId: string,
      seed?: {
        iFollow: boolean;
        followsMe: boolean;
        requested: boolean;
        iBlocked: boolean;
      }
    ) => {
      if (!currentUser || !targetUserId || currentUser.id === targetUserId) {
        setRelationship({
          iFollow: false,
          followsMe: false,
          requested: false,
          isBlocked: false,
        });
        setRelationshipError(null);
        return;
      }

      setRelationshipError(null);
      try {
        const rel = await fetchRelationship(targetUserId);
        const iFollow = rel.iFollow ?? seed?.iFollow ?? false;
        setRelationship({
          iFollow,
          followsMe: rel.followsMe ?? seed?.followsMe ?? false,
          requested: iFollow ? false : Boolean(rel.requested ?? seed?.requested),
          iBlocked: rel.iBlocked ?? seed?.iBlocked ?? false,
          blockedMe: rel.blockedMe,
          isBlocked: Boolean(rel.isBlocked || seed?.iBlocked),
        });
      } catch (err: any) {
        console.warn('relationship RPC failed, keeping get_profile relationship fields:', err);
        if (seed) {
          setRelationship({
            iFollow: seed.iFollow,
            followsMe: seed.followsMe,
            requested: seed.requested && !seed.iFollow,
            iBlocked: seed.iBlocked,
            isBlocked: seed.iBlocked,
          });
        } else {
          setRelationshipError(err?.message || 'Could not load relationship status.');
        }
      }
    },
    [currentUser?.id]
  );

  const loadVisibleProfileContent = useCallback(
    async (targetUserId: string, asSelf: boolean) => {
      fetchHelperCount(targetUserId)
        .then((count) => setHelperCount(count))
        .catch(() => setHelperCount(0));

      fetchUserJoinedGroups(targetUserId)
        .then((groups) => setJoinedGroups(groups))
        .catch(() => setJoinedGroups([]));

      if (asSelf) {
        loadHighlights(targetUserId);
      }

      setActiveTab('posts');
      const tasks: Promise<void>[] = [
        loadPosts(targetUserId, asSelf),
        loadUserQuestions(targetUserId),
        loadUserAnswers(targetUserId),
      ];
      if (asSelf) {
        tasks.push(loadCollection(targetUserId));
      }
      await Promise.all(tasks);
    },
    [loadPosts, loadUserQuestions, loadUserAnswers, loadHighlights, loadCollection]
  );

  const loadProfile = useCallback(async () => {
    const clean = decodeURIComponent(username || '').trim();
    if (!clean) {
      setProfile(null);
      setNotFound(true);
      setLoadingProfile(false);
      return;
    }

    setLoadingProfile(true);
    setProfileError(null);
    setNotFound(false);
    setFollowError(null);
    setRelationshipError(null);
    setConfirmCancelRequestOpen(false);
    setPosts([]);
    setFeaturedByPostId({});
    setNominatedPostIds(new Set());
    setCollectionItems([]);
    setUserQuestions([]);
    setUserAnswers([]);
    setJoinedGroups([]);
    setHighlights([]);
    setHelperCount(0);
    setPostsError(null);
    setCollectionError(null);
    setQuestionsError(null);
    setAnswersError(null);

    try {
      const loaded = await getProfileByUsername(clean);
      if (!loaded) {
        setProfile(null);
        setNotFound(true);
        return;
      }

      setProfile(loaded);

      const isSelf = Boolean(
        loaded.isMe || (currentUser && currentUser.id === loaded.id)
      );
      const canSeeContent = Boolean(loaded.canView || isSelf);

      if (currentUser && !isSelf && loaded.id) {
        setRelationship({
          iFollow: loaded.iFollow,
          followsMe: loaded.followsMe,
          requested: loaded.requested && !loaded.iFollow,
          iBlocked: loaded.iBlocked,
          isBlocked: loaded.iBlocked,
        });
        await loadRelationshipState(loaded.id, {
          iFollow: loaded.iFollow,
          followsMe: loaded.followsMe,
          requested: loaded.requested,
          iBlocked: loaded.iBlocked,
        });
      } else {
        setRelationship({
          iFollow: false,
          followsMe: false,
          requested: false,
          isBlocked: false,
        });
      }

      if (canSeeContent) {
        await loadVisibleProfileContent(loaded.id, isSelf);
      }
    } catch (err: any) {
      setProfileError(err?.message || 'Could not load profile.');
      setProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, [
    username,
    currentUser?.id,
    loadRelationshipState,
    loadVisibleProfileContent,
  ]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleFollow = async () => {
    if (!profile || isOwnProfile || followBusy) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }

    const prevRel = relationship;
    const prevProfile = profile;

    setFollowBusy(true);
    setFollowError(null);

    try {
      const status = await followUser(profile.id);
      if (status === 'following') {
        setRelationship((prev) => ({
          ...prev,
          iFollow: true,
          requested: false,
        }));
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                iFollow: true,
                requested: false,
                canView: true,
                followersCount: prev.followersCount + (prevRel.iFollow ? 0 : 1),
              }
            : prev
        );
        if (!prevProfile.canView) {
          loadVisibleProfileContent(profile.id, false);
        }
        emitFollowersRefresh(profile.id);
      } else {
        setRelationship((prev) => ({
          ...prev,
          iFollow: false,
          requested: true,
        }));
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                iFollow: false,
                requested: true,
              }
            : prev
        );
      }
    } catch (err: any) {
      setRelationship(prevRel);
      setProfile(prevProfile);
      setFollowError(err?.message || 'Could not follow user.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleUnfollow = async () => {
    if (!profile || isOwnProfile || followBusy) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }

    const prevRel = relationship;
    const prevProfile = profile;

    setFollowBusy(true);
    setFollowError(null);

    const nextCanView = profile.isPublic;
    setRelationship((prev) => ({ ...prev, iFollow: false, requested: false }));
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            iFollow: false,
            requested: false,
            canView: nextCanView,
            followersCount: prevRel.iFollow
              ? Math.max(0, prev.followersCount - 1)
              : prev.followersCount,
          }
        : prev
    );

    try {
      await unfollowUser(profile.id);
      emitFollowersRefresh(profile.id);
      if (!nextCanView) {
        setPosts([]);
        setUserQuestions([]);
        setUserAnswers([]);
        setJoinedGroups([]);
        setHelperCount(0);
      }
    } catch (err: any) {
      setRelationship(prevRel);
      setProfile(prevProfile);
      setFollowError(err?.message || 'Could not unfollow user.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleConfirmCancelRequest = async () => {
    if (!profile || isOwnProfile || followBusy) return;
    if (!currentUser) {
      setConfirmCancelRequestOpen(false);
      setAuthModalOpen(true);
      return;
    }

    const prevRel = relationship;
    const prevProfile = profile;

    setConfirmCancelRequestOpen(false);
    setFollowBusy(true);
    setFollowError(null);

    setRelationship((prev) => ({ ...prev, requested: false }));
    setProfile((prev) => (prev ? { ...prev, requested: false } : prev));

    try {
      await unfollowUser(profile.id);
    } catch (err: any) {
      setRelationship(prevRel);
      setProfile(prevProfile);
      setFollowError(err?.message || 'Could not cancel follow request.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleShareProfile = async () => {
    if (!profile) return;
    const shareUrl = `${PUBLIC_SITE_URL}/#/u/${encodeURIComponent(profile.username)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${profile.displayName || profile.username} on WildDex`,
          text: `Check out ${profile.username}'s nature finds on WildDex`,
          url: shareUrl,
        });
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Profile link copied.');
    } catch {
      showToast(shareUrl);
    }
  };

  const handleConfirmBlock = async () => {
    if (!profile || isOwnProfile || blockBusy) return;
    if (!currentUser) {
      setConfirmBlockOpen(false);
      setAuthModalOpen(true);
      return;
    }

    setBlockBusy(true);
    setFollowError(null);
    const prevRel = relationship;

    try {
      await blockUser(profile.id);
      setRelationship({ iFollow: false, followsMe: false, isBlocked: true });
      if (prevRel.iFollow) {
        setProfile((prev) =>
          prev
            ? { ...prev, followersCount: Math.max(0, prev.followersCount - 1) }
            : prev
        );
      }
      setConfirmBlockOpen(false);
      showToast(`Blocked ${profile.username}.`);
    } catch (err: any) {
      setFollowError(err?.message || 'Could not block user.');
      setConfirmBlockOpen(false);
    } finally {
      setBlockBusy(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || reportBusy) return;
    if (!currentUser) {
      setReportModalOpen(false);
      setAuthModalOpen(true);
      return;
    }

    const fullReason = reportNotes.trim()
      ? `${reportReason}: ${reportNotes.trim()}`
      : reportReason;

    setReportBusy(true);
    setReportModalError(null);
    try {
      await reportUser({
        reportedUserId: profile.id,
        reporterId: currentUser.id,
        reason: fullReason,
      });
      setReportModalOpen(false);
      setReportNotes('');
      showToast('Report submitted. Thank you for keeping WildDex safe.');
    } catch (err: any) {
      setReportModalError(err?.message || 'Could not submit report.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleStartMessage = async () => {
    if (!profile || isOwnProfile || messageBusy) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }

    setMessageBusy(true);
    setFollowError(null);
    try {
      const conversationId = await startConversation(profile.id);
      navigate(`/messages/${encodeURIComponent(conversationId)}`);
    } catch (err: any) {
      setFollowError(err?.message || 'Could not start conversation.');
    } finally {
      setMessageBusy(false);
    }
  };

  const openFollowSheet = (kind: FollowListKind) => {
    setFollowSheetTab(kind);
    setFollowSheetOpen(true);
  };

  const handlePostsTap = () => {
    if (!profile) return;
    if (!canViewProfile) return;
    setActiveTab('posts');
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCountsDelta = (delta: FollowCountsDelta) => {
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            followersCount: Math.max(
              0,
              prev.followersCount + (delta.followersDelta || 0)
            ),
            followingCount: Math.max(
              0,
              prev.followingCount + (delta.followingDelta || 0)
            ),
          }
        : prev
    );
  };

  const handleListCountSynced = useCallback((kind: FollowListKind, count: number) => {
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            followersCount: kind === 'followers' ? count : prev.followersCount,
            followingCount: kind === 'following' ? count : prev.followingCount,
          }
        : prev
    );
  }, []);

  useEffect(() => {
    if (!profile?.id || (!canViewProfile && !isOwnProfile)) return;
    const targetId = profile.id;

    const refreshCounts = () => {
      fetchUserFollowCounts(targetId)
        .then((counts) => {
          setProfile((prev) =>
            prev && prev.id === targetId
              ? {
                  ...prev,
                  followersCount: counts.followersCount,
                  followingCount: counts.followingCount,
                }
              : prev
          );
        })
        .catch(() => {});
    };

    const handleFollowersEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ userId?: string } | undefined>;
      if (!customEvt?.detail?.userId || customEvt.detail.userId === targetId) {
        refreshCounts();
      }
    };

    const handleNotifEvent = () => {
      if (isOwnProfile) refreshCounts();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshCounts();
      }
    };

    window.addEventListener(FOLLOWERS_REFRESH_EVENT, handleFollowersEvent);
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, handleNotifEvent);
    window.addEventListener('focus', refreshCounts);
    document.addEventListener('visibilitychange', handleVisibility);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isSupabaseConfigured && isOwnProfile) {
      channel = supabase
        .channel(`public-profile-follow-counts-${targetId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${targetId}`,
          },
          refreshCounts
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'user_follows',
          },
          refreshCounts
        )
        .subscribe();
    }

    return () => {
      window.removeEventListener(FOLLOWERS_REFRESH_EVENT, handleFollowersEvent);
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, handleNotifEvent);
      window.removeEventListener('focus', refreshCounts);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [profile?.id, canViewProfile, isOwnProfile]);

  const handleViewerFollowTargetChange = (
    targetId: string,
    state: { iFollow: boolean; requested: boolean }
  ) => {
    if (!profile || targetId !== profile.id) return;
    setRelationship((prev) => {
      if (prev.iFollow !== state.iFollow) {
        setProfile((p) =>
          p
            ? {
                ...p,
                followersCount: Math.max(0, p.followersCount + (state.iFollow ? 1 : -1)),
                canView: state.iFollow ? true : p.isPublic,
              }
            : p
        );
      }
      return {
        ...prev,
        iFollow: state.iFollow,
        requested: state.requested,
      };
    });
  };

  const visibleTabs: { id: PublicProfileTab; icon: string; label: string }[] = [
    { id: 'posts', icon: 'grid_on', label: 'Posts' },
    ...(isOwnProfile
      ? [{ id: 'collection' as const, icon: 'collections_bookmark', label: 'Collection' }]
      : []),
    { id: 'questions', icon: 'live_help', label: 'Questions' },
    { id: 'answers', icon: 'question_answer', label: 'Answers' },
  ];

  return (
    <div className="flex flex-col w-full px-3 sm:px-margin pb-12 pt-2 space-y-space-md">
      {/* Toast Notification */}
      {actionToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-inverse-surface text-inverse-on-surface font-label-md text-label-md shadow-xl flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-primary-fixed">
            check_circle
          </span>
          <span>{actionToast}</span>
        </div>
      )}

      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back</span>
        </button>
        <span className="font-headline-sm text-headline-sm text-primary font-bold truncate">
          {profile?.username || 'Explorer Profile'}
        </span>
        {isOwnProfile ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNewPostOpen(true)}
              aria-label="New post"
              title="New post"
              className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-[22px]">add</span>
            </button>
            <Link
              to="/settings"
              aria-label="Settings"
              className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">settings</span>
            </Link>
          </div>
        ) : (
          <div className="w-10" />
        )}
      </div>

      {/* Loading Skeleton */}
      {loadingProfile && (
        <div className="space-y-4 animate-pulse" aria-label="Loading profile">
          <div className="p-4 sm:p-space-md rounded-3xl bg-surface-container-low border border-outline-variant/20 space-y-4">
            <div className="flex items-center gap-4 sm:gap-6">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-surface-container-high shrink-0" />
              <div className="flex-1 space-y-3">
                <div className="h-4 w-32 rounded bg-surface-container-high" />
                <div className="grid grid-cols-3 gap-2">
                  <div className="h-10 rounded-xl bg-surface-container-high" />
                  <div className="h-10 rounded-xl bg-surface-container-high" />
                  <div className="h-10 rounded-xl bg-surface-container-high" />
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <div className="h-4 w-28 rounded bg-surface-container-high" />
              <div className="h-3.5 w-3/4 rounded bg-surface-container-high" />
            </div>
            <div className="flex gap-2">
              <div className="h-10 flex-1 rounded-full bg-surface-container-high" />
              <div className="h-10 flex-1 rounded-full bg-surface-container-high" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="aspect-square rounded-lg bg-surface-container-high" />
            ))}
          </div>
        </div>
      )}

      {/* Error State with Retry */}
      {!loadingProfile && profileError && (
        <div className="p-6 rounded-2xl bg-error-container/30 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error">
            error_outline
          </span>
          <p className="font-body-md text-body-md text-on-surface font-medium">
            {profileError}
          </p>
          <button
            type="button"
            onClick={loadProfile}
            className="px-5 py-2 rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Not Found State */}
      {!loadingProfile && !profileError && notFound && (
        <div className="p-8 rounded-3xl bg-surface-container-low border border-outline-variant/20 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[40px] text-on-surface-variant">
            person_off
          </span>
          <h1 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Person not found
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant max-w-sm">
            We couldn&apos;t find a naturalist with that username.
          </p>
          <Link
            to="/feed"
            className="mt-1 px-5 py-2 rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
          >
            Back to Community
          </Link>
        </div>
      )}

      {/* Profile Content */}
      {!loadingProfile && !profileError && !notFound && profile && (
        <div className="space-y-4">
          {/* Instagram-style Header (with numbers ALWAYS visible even on private profiles) */}
          <ProfileHeaderCard
            username={profile.username}
            displayName={profile.displayName}
            bio={profile.bio}
            avatarUrl={profile.avatarUrl}
            isPublic={profile.isPublic}
            isOwnProfile={isOwnProfile}
            postsCount={canViewProfile ? Math.max(profile.postsCount, posts.length) : profile.postsCount}
            followersCount={profile.followersCount}
            followingCount={profile.followingCount}
            onPostsTap={handlePostsTap}
            onFollowersTap={() => openFollowSheet('followers')}
            onFollowingTap={() => openFollowSheet('following')}
            onEditProfile={() => setEditProfileOpen(true)}
            onShareProfile={handleShareProfile}
            onCreatePost={isOwnProfile ? () => setNewPostOpen(true) : undefined}
            relationship={relationship}
            followBusy={followBusy}
            messageBusy={messageBusy}
            followError={followError}
            relationshipError={relationshipError}
            onRetryRelationship={() =>
              loadRelationshipState(profile.id, {
                iFollow: profile.iFollow,
                followsMe: profile.followsMe,
                requested: profile.requested,
                iBlocked: profile.iBlocked,
              })
            }
            onFollow={handleFollow}
            onUnfollow={handleUnfollow}
            onCancelRequest={() => setConfirmCancelRequestOpen(true)}
            onStartMessage={handleStartMessage}
            onOpenBlockConfirm={() => {
              if (!currentUser) {
                setAuthModalOpen(true);
                return;
              }
              setConfirmBlockOpen(true);
            }}
            onOpenReportModal={() => {
              if (!currentUser) {
                setAuthModalOpen(true);
                return;
              }
              setReportModalError(null);
              setReportModalOpen(true);
            }}
            joinedGroups={joinedGroups}
            showGroups={canViewProfile}
            highlights={isOwnProfile ? highlights : []}
            onNewHighlight={isOwnProfile ? () => setCreateAlbumOpen(true) : undefined}
          />

          {/* Private Account Gate (when can_view is false and not me) */}
          {!canViewProfile ? (
            <div className="p-8 rounded-3xl bg-surface-container-low border border-outline-variant/20 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant mb-1">
                <span className="material-symbols-outlined text-[26px]">lock</span>
              </div>
              <p className="font-headline-sm text-headline-sm text-on-surface font-bold">
                This account is private
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-xs">
                Follow to see their posts and collection
              </p>
            </div>
          ) : (
            <>
              {/* Icon Tabs */}
              <div
                ref={tabsRef}
                className="grid border-b border-outline-variant/25 bg-surface-container-low/60 rounded-t-2xl"
                style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}
                role="tablist"
                aria-label="Profile sections"
              >
                {visibleTabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 border-b-2 transition-colors ${
                        isActive
                          ? 'border-primary text-primary font-bold'
                          : 'border-transparent text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                      <span className="text-[11px] leading-tight truncate max-w-full">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Posts Tab (3-column square grid) */}
              {activeTab === 'posts' && (
                <PostsPhotoGrid
                  posts={posts}
                  loading={postsLoading}
                  error={postsError}
                  onRetry={() => loadPosts(profile.id, isOwnProfile)}
                  emptyText="No public posts yet."
                  isOwnProfile={isOwnProfile}
                  isAccountPublic={profile.isPublic}
                  featuredByPostId={featuredByPostId}
                  nominatedPostIds={nominatedPostIds}
                  onNominationChange={handleNominationChange}
                  onCreatePost={isOwnProfile ? () => setNewPostOpen(true) : undefined}
                />
              )}

              {/* Collection Tab (own profile only) */}
              {activeTab === 'collection' && isOwnProfile && (
                <div className="space-y-3">
                  {collectionLoading ? (
                    <div
                      className="grid grid-cols-2 sm:grid-cols-3 gap-3 animate-pulse"
                      aria-label="Loading collection"
                    >
                      {[0, 1, 2, 3].map((idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl bg-surface-container-low border border-outline-variant/15 overflow-hidden"
                        >
                          <div className="w-full aspect-square bg-surface-container-high" />
                          <div className="p-2.5">
                            <div className="h-3.5 w-24 rounded bg-surface-container-high" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : collectionError ? (
                    <div className="p-5 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-2.5">
                      <p className="font-body-sm text-body-sm text-error font-medium">
                        {collectionError}
                      </p>
                      <button
                        type="button"
                        onClick={() => loadCollection(profile.id)}
                        className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label-sm font-semibold"
                      >
                        Retry
                      </button>
                    </div>
                  ) : collectionItems.length === 0 ? (
                    <div className="p-8 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-center">
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        No collection sightings yet.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {collectionItems.map((item) => (
                        <Link
                          key={item.id}
                          to={`/collection?item=${encodeURIComponent(item.id)}`}
                          className="rounded-2xl bg-surface-container-low overflow-hidden border border-outline-variant/20 shadow-sm flex flex-col hover:opacity-95 transition-opacity"
                        >
                          <div className="relative w-full aspect-square bg-surface-container flex items-center justify-center overflow-hidden">
                            {item.photoUrl ? (
                              <img
                                src={item.photoUrl}
                                alt={item.speciesName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="material-symbols-outlined text-[32px] text-on-surface-variant">
                                eco
                              </span>
                            )}
                            {item.idStatus === 'unsure' && (
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold shadow-sm">
                                Unconfirmed
                              </span>
                            )}
                          </div>
                          <div className="p-2.5">
                            <p className="font-label-md text-label-md font-bold text-on-surface truncate">
                              {item.speciesName}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Questions Tab */}
              {activeTab === 'questions' && (
                <ProfileQuestionsTab
                  questions={userQuestions}
                  loading={questionsLoading}
                  error={questionsError}
                  onRetry={() => loadUserQuestions(profile.id)}
                  isOwnProfile={isOwnProfile}
                />
              )}

              {/* Answers Tab */}
              {activeTab === 'answers' && (
                <ProfileAnswersTab
                  answers={userAnswers}
                  loading={answersLoading}
                  error={answersError}
                  onRetry={() => loadUserAnswers(profile.id)}
                />
              )}

              {/* Helped identify summary */}
              {(isOwnProfile || helperCount > 0) && (
                <div className="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-secondary-container/60 text-on-secondary-container flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        verified
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-label-md text-xs text-on-surface font-bold">
                        Helped identify
                      </p>
                      <p className="font-body-sm text-[11px] text-on-surface-variant">
                        times a best answer
                      </p>
                    </div>
                  </div>
                  <span className="font-headline-sm text-xl text-primary font-bold tabular-nums shrink-0">
                    {helperCount}
                  </span>
                </div>
              )}
            </>
          )}

          {/* Followers / Following Sheet */}
          <FollowListSheet
            open={followSheetOpen}
            initialTab={followSheetTab}
            targetUserId={profile.id}
            targetUsername={profile.username}
            currentUserId={currentUser?.id}
            isOwner={isOwnProfile}
            isPublic={profile.isPublic}
            canView={canViewProfile}
            followersCount={profile.followersCount}
            followingCount={profile.followingCount}
            onClose={() => setFollowSheetOpen(false)}
            onRequireAuth={() => {
              setFollowSheetOpen(false);
              setAuthModalOpen(true);
            }}
            onCountsDelta={handleCountsDelta}
            onListCountSynced={handleListCountSynced}
            onViewerFollowTargetChange={handleViewerFollowTargetChange}
          />

          {/* Own Profile Edit Modal */}
          {isOwnProfile && currentUser && (
            <>
              <EditProfileModal
                open={editProfileOpen}
                userId={currentUser.id}
                initialUsername={profile.username}
                initialDisplayName={profile.displayName}
                initialBio={profile.bio}
                initialAvatarUrl={profile.avatarUrl}
                onClose={() => setEditProfileOpen(false)}
                onSaved={(result) => {
                  const prevUsername = profile.username;
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          username: result.username,
                          displayName: result.displayName,
                          bio: result.bio,
                          avatarUrl: result.avatarUrl,
                        }
                      : prev
                  );
                  applyLocalProfileUpdate({
                    username: result.username,
                    displayName: result.displayName,
                    bio: result.bio,
                    photoURL: result.avatarUrl,
                  });
                  setEditProfileOpen(false);
                  showToast('Profile updated.');
                  if (result.username !== prevUsername) {
                    navigate(`/u/${encodeURIComponent(result.username)}`, {
                      replace: true,
                    });
                  }
                }}
              />

              <CreateAlbumModal
                open={createAlbumOpen}
                userId={currentUser.id}
                onClose={() => setCreateAlbumOpen(false)}
                onCreated={(album) => {
                  setCreateAlbumOpen(false);
                  loadHighlights(currentUser.id);
                  showToast(`Created album "${album.name}"`);
                }}
                onError={(msg) => showToast(msg)}
              />

              <CommunityPostComposerModal
                open={newPostOpen}
                onClose={() => setNewPostOpen(false)}
                onPosted={(createdPost) => {
                  setNewPostOpen(false);
                  prependCreatedPost(createdPost);
                  showToast('Posted');
                }}
              />
            </>
          )}

          {/* Confirm Cancel Follow Request Dialog */}
          {confirmCancelRequestOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
              role="alertdialog"
              aria-modal="true"
              aria-label={`Cancel follow request to ${profile.username}`}
              onClick={() => {
                if (!followBusy) setConfirmCancelRequestOpen(false);
              }}
            >
              <div
                className="w-full max-w-xs rounded-3xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-2xl space-y-3 text-center"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="w-11 h-11 rounded-full bg-surface-container text-on-surface flex items-center justify-center mx-auto">
                  <span className="material-symbols-outlined text-[22px]">schedule</span>
                </div>
                <h3 className="font-headline-sm text-base font-bold text-on-surface">
                  Cancel follow request?
                </h3>
                <p className="font-body-sm text-xs text-on-surface-variant">
                  Your request to follow {profile.username} will be canceled.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={() => setConfirmCancelRequestOpen(false)}
                    className="flex-1 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={handleConfirmCancelRequest}
                    className="flex-1 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold disabled:opacity-60"
                  >
                    Cancel request
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Confirm Block Dialog */}
          {confirmBlockOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
              role="alertdialog"
              aria-modal="true"
              aria-label={`Block ${profile.username}`}
              onClick={() => {
                if (!blockBusy) setConfirmBlockOpen(false);
              }}
            >
              <div
                className="w-full max-w-xs rounded-3xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-2xl space-y-3 text-center"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="w-11 h-11 rounded-full bg-error-container/40 text-error flex items-center justify-center mx-auto">
                  <span className="material-symbols-outlined text-[22px]">block</span>
                </div>
                <h3 className="font-headline-sm text-base font-bold text-on-surface">
                  Block {profile.username}?
                </h3>
                <p className="font-body-sm text-xs text-on-surface-variant">
                  They won&apos;t be able to follow or interact with your profile anymore.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={blockBusy}
                    onClick={() => setConfirmBlockOpen(false)}
                    className="flex-1 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={blockBusy}
                    onClick={handleConfirmBlock}
                    className="flex-1 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold disabled:opacity-60"
                  >
                    {blockBusy ? 'Blocking...' : 'Block'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Report User Dialog */}
          {reportModalOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label={`Report ${profile.username}`}
              onClick={() => {
                if (!reportBusy) setReportModalOpen(false);
              }}
            >
              <form
                onSubmit={handleSubmitReport}
                className="w-full max-w-sm rounded-3xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-2xl space-y-3.5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-headline-sm text-base font-bold text-on-surface">
                    Report {profile.username}
                  </h3>
                  <button
                    type="button"
                    disabled={reportBusy}
                    onClick={() => setReportModalOpen(false)}
                    aria-label="Close report dialog"
                    className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                </div>

                <div className="space-y-1.5">
                  {REPORT_REASONS.map((reason) => (
                    <label
                      key={reason}
                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-surface-container-low cursor-pointer hover:bg-surface-container transition-colors"
                    >
                      <input
                        type="radio"
                        name="report-reason"
                        value={reason}
                        checked={reportReason === reason}
                        onChange={() => setReportReason(reason)}
                        className="accent-primary"
                      />
                      <span className="font-body-sm text-xs text-on-surface">{reason}</span>
                    </label>
                  ))}
                </div>

                <textarea
                  value={reportNotes}
                  onChange={(e) => setReportNotes(e.target.value)}
                  placeholder="Optional details..."
                  rows={2}
                  maxLength={300}
                  className="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/30 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />

                {reportModalError && (
                  <p className="font-body-sm text-xs text-error">{reportModalError}</p>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={reportBusy}
                    onClick={() => setReportModalOpen(false)}
                    className="px-4 py-2 rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={reportBusy}
                    className="px-4 py-2 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold disabled:opacity-60"
                  >
                    {reportBusy ? 'Submitting...' : 'Submit Report'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
