import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import {
  FirebaseCollectionItem,
  getFirebaseUserCollection,
} from '../services/supabaseCollectionService';
import {
  FOLLOWERS_REFRESH_EVENT,
  FollowListKind,
  PUBLIC_SITE_URL,
  ProfileHighlightAlbum,
  PublicUserPost,
  fetchMyCommunityPosts,
  fetchProfileHighlightAlbums,
  fetchUserFollowCounts,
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

type ProfileTab = 'posts' | 'collection' | 'questions' | 'answers' | 'badges' | 'taxonomy';

export const ProfilePage: React.FC = () => {
  const { currentUser, userProfile, logout, applyLocalProfileUpdate, setAuthModalOpen } = useAuth();
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [userSpecimens, setUserSpecimens] = useState<FirebaseCollectionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [myPosts, setMyPosts] = useState<PublicUserPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [featuredByPostId, setFeaturedByPostId] = useState<Record<string, string>>({});
  const [nominatedPostIds, setNominatedPostIds] = useState<Set<string>>(() => new Set());

  const [highlights, setHighlights] = useState<ProfileHighlightAlbum[]>([]);
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [newPostOpen, setNewPostOpen] = useState(false);

  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [helperCount, setHelperCount] = useState(0);

  const [myQuestions, setMyQuestions] = useState<AskQuestion[]>([]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);

  const [myAnswers, setMyAnswers] = useState<ProfileAskAnswer[]>([]);
  const [answersLoading, setAnswersLoading] = useState(false);
  const [answersError, setAnswersError] = useState<string | null>(null);

  const [followSheetOpen, setFollowSheetOpen] = useState(false);
  const [followSheetTab, setFollowSheetTab] = useState<FollowListKind>('followers');
  const [joinedGroups, setJoinedGroups] = useState<JoinedGroupSummary[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const tabsRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const loadMyPosts = useCallback(async (userId: string) => {
    setPostsLoading(true);
    setPostsError(null);
    try {
      const [data, nominated] = await Promise.all([
        fetchMyCommunityPosts(userId),
        fetchMyNominatedPostIds(),
      ]);
      setMyPosts(data);
      setNominatedPostIds(nominated);
      const featured = await fetchFeaturedDatesForPosts(data.map((p) => p.id));
      setFeaturedByPostId(featured);
    } catch (err: any) {
      setPostsError(err?.message || 'Could not load posts.');
    } finally {
      setPostsLoading(false);
    }
  }, []);

  const loadMyQuestions = useCallback(async (userId: string) => {
    setQuestionsLoading(true);
    setQuestionsError(null);
    try {
      const data = await listQuestionsByAuthor(userId);
      setMyQuestions(data);
    } catch (err: any) {
      setQuestionsError(err?.message || 'Could not load questions.');
    } finally {
      setQuestionsLoading(false);
    }
  }, []);

  const loadMyAnswers = useCallback(async (userId: string) => {
    setAnswersLoading(true);
    setAnswersError(null);
    try {
      const data = await listAnswersByAuthor(userId);
      setMyAnswers(data);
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

  useEffect(() => {
    if (!currentUser) {
      setFollowersCount(0);
      setFollowingCount(0);
      setHelperCount(0);
      setJoinedGroups([]);
      setMyPosts([]);
      setFeaturedByPostId({});
      setNominatedPostIds(new Set());
      setHighlights([]);
      setMyQuestions([]);
      setMyAnswers([]);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.all([
      getFirebaseUserCollection(currentUser.uid).catch(() => [] as FirebaseCollectionItem[]),
      fetchUserFollowCounts(currentUser.id).catch(() => ({ followersCount: 0, followingCount: 0 })),
      fetchHelperCount(currentUser.id).catch(() => 0),
      fetchUserJoinedGroups(currentUser.id).catch(() => [] as JoinedGroupSummary[]),
    ])
      .then(([items, counts, helpers, groups]) => {
        if (cancelled) return;
        setUserSpecimens(items);
        setFollowersCount(counts.followersCount);
        setFollowingCount(counts.followingCount);
        setHelperCount(helpers);
        setJoinedGroups(groups);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    loadMyPosts(currentUser.id);
    loadHighlights(currentUser.id);
    loadMyQuestions(currentUser.id);
    loadMyAnswers(currentUser.id);

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, loadMyPosts, loadHighlights, loadMyQuestions, loadMyAnswers]);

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
    setMyPosts((prev) => (prev.some((p) => p.id === mapped.id) ? prev : [mapped, ...prev]));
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
    if (!currentUser) return;
    const handleExternalPost = (evt: Event) => {
      const created = (evt as CustomEvent<CommunityPost | undefined>).detail;
      if (!created?.id || created.userId !== currentUser.id) return;
      prependCreatedPost(created);
    };
    window.addEventListener(COMMUNITY_POST_CREATED_EVENT, handleExternalPost);
    return () => {
      window.removeEventListener(COMMUNITY_POST_CREATED_EVENT, handleExternalPost);
    };
  }, [currentUser?.id, prependCreatedPost]);

  const handleOpenNewPost = () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setNewPostOpen(true);
  };

  const handleOpenFollowSheet = (kind: FollowListKind) => {
    setFollowSheetTab(kind);
    setFollowSheetOpen(true);
  };

  const handlePostsTap = () => {
    setActiveTab('posts');
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCountsDelta = (delta: FollowCountsDelta) => {
    if (delta.followersDelta) {
      setFollowersCount((c) => Math.max(0, c + delta.followersDelta!));
    }
    if (delta.followingDelta) {
      setFollowingCount((c) => Math.max(0, c + delta.followingDelta!));
    }
  };

  const handleListCountSynced = useCallback((kind: FollowListKind, count: number) => {
    if (kind === 'followers') {
      setFollowersCount(count);
    } else {
      setFollowingCount(count);
    }
  }, []);

  useEffect(() => {
    if (!currentUser?.id) return;
    const uid = currentUser.id;

    const refreshCounts = () => {
      fetchUserFollowCounts(uid)
        .then((counts) => {
          setFollowersCount(counts.followersCount);
          setFollowingCount(counts.followingCount);
        })
        .catch(() => {});
    };

    const handleFollowersEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ userId?: string } | undefined>;
      if (!customEvt?.detail?.userId || customEvt.detail.userId === uid) {
        refreshCounts();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshCounts();
      }
    };

    window.addEventListener(FOLLOWERS_REFRESH_EVENT, handleFollowersEvent);
    window.addEventListener(NOTIFICATIONS_REFRESH_EVENT, refreshCounts);
    window.addEventListener('focus', refreshCounts);
    document.addEventListener('visibilitychange', handleVisibility);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    if (isSupabaseConfigured) {
      channel = supabase
        .channel(`profile-follow-counts-${uid}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${uid}`,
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
      window.removeEventListener(NOTIFICATIONS_REFRESH_EVENT, refreshCounts);
      window.removeEventListener('focus', refreshCounts);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [currentUser?.id]);

  const effectiveUsername =
    userProfile?.username ||
    userProfile?.displayName ||
    currentUser?.displayName ||
    'Explorer';
  const effectiveDisplayName =
    userProfile?.displayName || currentUser?.displayName || effectiveUsername;
  const effectiveBio = userProfile?.bio ?? '';
  const effectiveAvatarUrl = userProfile?.photoURL || currentUser?.photoURL || '';

  const handleShareProfile = async () => {
    const shareUrl = `${PUBLIC_SITE_URL}/#/u/${encodeURIComponent(effectiveUsername)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${effectiveDisplayName} on WildDex`,
          text: `Check out ${effectiveUsername}'s nature finds on WildDex`,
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

  const totalLogged = userSpecimens.length;
  const rareLogged = userSpecimens.filter((s) => s.rarity !== 'Common').length;

  const badges = [
    {
      name: 'First Specimen',
      desc: 'Identified first wild organism',
      icon: 'camera_alt',
      unlocked: totalLogged >= 1,
    },
    {
      name: 'Endangered Sighting',
      desc: 'Verified IUCN Red List record',
      icon: 'emergency',
      unlocked: rareLogged >= 1,
    },
    {
      name: 'Arthropod Scout',
      desc: 'Documented 5+ insect taxa',
      icon: 'bug_report',
      unlocked: userSpecimens.filter((s) => s.category === 'insects').length >= 5,
    },
    {
      name: 'Avian Watcher',
      desc: 'Cataloged 3+ bird species',
      icon: 'flutter',
      unlocked: userSpecimens.filter((s) => s.category === 'birds').length >= 3,
    },
    {
      name: 'Cloud Dex Master',
      desc: 'Logged 10+ cloud observations',
      icon: 'cloud_done',
      unlocked: totalLogged >= 10,
    },
    {
      name: 'Weekly Challenge Champion',
      desc: 'Cataloged a Legendary tier species',
      icon: 'emoji_events',
      unlocked: userSpecimens.some((s) => s.rarity === 'Legendary'),
    },
  ];

  const taxonomyCoverage = [
    {
      label: 'Insects',
      count: userSpecimens.filter((s) => s.category === 'insects').length,
      total: 20,
      color: 'bg-secondary',
    },
    {
      label: 'Birds',
      count: userSpecimens.filter((s) => s.category === 'birds').length,
      total: 20,
      color: 'bg-primary',
    },
    {
      label: 'Plants & Flora',
      count: userSpecimens.filter((s) => s.category === 'plants').length,
      total: 20,
      color: 'bg-secondary-container',
    },
    {
      label: 'Fungi & Mycota',
      count: userSpecimens.filter((s) => s.category === 'fungi').length,
      total: 10,
      color: 'bg-tertiary',
    },
    {
      label: 'Mammals',
      count: userSpecimens.filter((s) => s.category === 'mammals').length,
      total: 15,
      color: 'bg-primary',
    },
    {
      label: 'Marine & Aquatic',
      count: userSpecimens.filter((s) => s.category === 'marine' || s.category === 'amphibians').length,
      total: 15,
      color: 'bg-secondary',
    },
  ];

  const tabItems: { id: ProfileTab; icon: string; label: string }[] = [
    { id: 'posts', icon: 'grid_on', label: 'Posts' },
    { id: 'collection', icon: 'collections_bookmark', label: 'Collection' },
    { id: 'questions', icon: 'live_help', label: 'Questions' },
    { id: 'answers', icon: 'question_answer', label: 'Answers' },
    { id: 'badges', icon: 'workspace_premium', label: 'Badges' },
    { id: 'taxonomy', icon: 'account_tree', label: 'Family Tree' },
  ];

  return (
    <div className="flex flex-col w-full px-3 sm:px-margin pb-12 pt-2 space-y-space-md">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-inverse-surface text-inverse-on-surface font-label-md text-label-md shadow-xl flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-primary-fixed">verified</span>
          <span>{toast}</span>
        </div>
      )}

      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-headline-sm text-headline-sm text-primary font-bold">
          Naturalist Profile
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {currentUser && (
            <button
              type="button"
              onClick={() => {
                logout();
                showToast('Signed out successfully.');
              }}
              title="Sign Out"
              className="px-3 py-1.5 rounded-full bg-surface-container hover:bg-surface-container-high text-xs font-semibold text-on-surface flex items-center gap-1 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">logout</span>
              <span>Sign Out</span>
            </button>
          )}
          <Link
            to="/invite"
            aria-label="Invite friends"
            className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">person_add</span>
          </Link>
          {currentUser && (
            <button
              type="button"
              onClick={handleOpenNewPost}
              aria-label="New post"
              title="New post"
              className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
            >
              <span className="material-symbols-outlined text-[22px]">add</span>
            </button>
          )}
          <Link
            to="/settings"
            aria-label="Settings"
            className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">settings</span>
          </Link>
        </div>
      </div>

      {/* Auth Protection Prompt if not signed in */}
      {!currentUser ? (
        <AuthPromptCard
          title="Sign in with Google to View Your Naturalist Profile"
          description="Access your field credentials, expedition rankings, level badges, and personal observation records across all your devices."
          icon="account_circle"
        />
      ) : (
        <>
          {/* Instagram-style Profile Header + Highlights */}
          <ProfileHeaderCard
            username={effectiveUsername}
            displayName={effectiveDisplayName}
            bio={effectiveBio}
            avatarUrl={effectiveAvatarUrl}
            isPublic={userProfile?.isPublic !== false}
            isOwnProfile={true}
            postsCount={myPosts.length}
            followersCount={followersCount}
            followingCount={followingCount}
            onPostsTap={handlePostsTap}
            onFollowersTap={() => handleOpenFollowSheet('followers')}
            onFollowingTap={() => handleOpenFollowSheet('following')}
            onEditProfile={() => setEditProfileOpen(true)}
            onShareProfile={handleShareProfile}
            onCreatePost={handleOpenNewPost}
            joinedGroups={joinedGroups}
            showGroups={true}
            highlights={highlights}
            onNewHighlight={() => setCreateAlbumOpen(true)}
          />

          {/* Icon Tabs */}
          <div
            ref={tabsRef}
            className="grid grid-cols-6 border-b border-outline-variant/25 bg-surface-container-low/60 rounded-t-2xl"
            role="tablist"
            aria-label="Profile sections"
          >
            {tabItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={tab.label}
                  title={tab.label}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 border-b-2 transition-colors ${
                    isActive
                      ? 'border-primary text-primary font-bold'
                      : 'border-transparent text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                  <span className="text-[10px] leading-tight truncate max-w-full">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Posts (3-column square grid) */}
          {activeTab === 'posts' && (
            <PostsPhotoGrid
              posts={myPosts}
              loading={postsLoading}
              error={postsError}
              onRetry={() => loadMyPosts(currentUser.id)}
              isOwnProfile={true}
              isAccountPublic={userProfile?.isPublic !== false}
              featuredByPostId={featuredByPostId}
              nominatedPostIds={nominatedPostIds}
              onNominationChange={handleNominationChange}
              onCreatePost={handleOpenNewPost}
            />
          )}

          {/* Tab 2: Collection */}
          {activeTab === 'collection' && (
            <div className="flex flex-col gap-3">
              {loading ? (
                <div className="grid grid-cols-3 gap-1.5 animate-pulse">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="aspect-square rounded-lg bg-surface-container-high" />
                  ))}
                </div>
              ) : userSpecimens.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {userSpecimens.slice(0, 12).map((item) => (
                    <Link
                      key={item.id}
                      to={`/collection?item=${encodeURIComponent(item.id)}`}
                      className="rounded-2xl bg-surface-container-low overflow-hidden border border-outline-variant/25 shadow-sm hover:opacity-95 transition-opacity"
                    >
                      <div className="relative w-full aspect-square bg-surface-container">
                        <img
                          src={item.photoUrl}
                          alt={item.commonName}
                          className="w-full h-full object-cover"
                        />
                        {item.idStatus === 'unsure' && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold shadow-sm">
                            Unconfirmed
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <p className="font-label-md font-bold text-xs truncate text-on-surface">
                          {item.commonName}
                        </p>
                        <p className="text-[10px] text-on-surface-variant italic truncate">
                          {item.scientificName}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-center py-6 text-xs text-on-surface-variant">
                  No saved collection finds yet.
                </p>
              )}
            </div>
          )}

          {/* Tab 3: Questions */}
          {activeTab === 'questions' && (
            <ProfileQuestionsTab
              questions={myQuestions}
              loading={questionsLoading}
              error={questionsError}
              onRetry={() => loadMyQuestions(currentUser.id)}
              isOwnProfile={true}
            />
          )}

          {/* Tab 4: Answers */}
          {activeTab === 'answers' && (
            <ProfileAnswersTab
              answers={myAnswers}
              loading={answersLoading}
              error={answersError}
              onRetry={() => loadMyAnswers(currentUser.id)}
            />
          )}

          {/* Tab 5: Badges */}
          {activeTab === 'badges' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {badges.map((b, i) => (
                <div
                  key={i}
                  className={`p-3.5 rounded-2xl flex flex-col gap-2 ${
                    b.unlocked
                      ? 'bg-surface-container-low shadow-sm border border-primary/20'
                      : 'bg-surface-container opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center ${
                        b.unlocked
                          ? 'bg-secondary-container text-on-secondary-container'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[20px]">{b.icon}</span>
                    </div>
                    {b.unlocked && (
                      <span className="material-symbols-outlined text-[18px] text-secondary">
                        verified
                      </span>
                    )}
                  </div>
                  <div>
                    <h4 className="font-label-md text-label-md font-bold text-on-surface">
                      {b.name}
                    </h4>
                    <p className="font-body-sm text-[11px] text-on-surface-variant mt-0.5">
                      {b.desc}
                    </p>
                    <span className="inline-block mt-1 font-label-sm text-[10px] text-outline font-medium">
                      {b.unlocked ? 'Unlocked' : 'Locked'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 6: Family Tree Coverage */}
          {activeTab === 'taxonomy' && (
            <div className="p-3 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  Family Tree Distribution
                </h3>
                <span className="font-label-sm text-label-sm text-secondary font-semibold">
                  {totalLogged} Recorded Specimen(s)
                </span>
              </div>

              <div className="space-y-2.5">
                {taxonomyCoverage.map((item, idx) => {
                  const pct = Math.min(100, Math.round((item.count / item.total) * 100));
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex justify-between font-label-sm text-label-sm text-on-surface">
                        <span className="font-semibold">{item.label}</span>
                        <span className="text-on-surface-variant">
                          {item.count} / {item.total} logged ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-surface-container rounded-full overflow-hidden flex">
                        <div
                          className={`h-full ${item.color} rounded-full`}
                          style={{ width: `${Math.max(item.count > 0 ? 5 : 0, pct)}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Helped Identify Summary */}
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

          {/* Quick Navigation Hub */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <Link
              to="/leaderboard"
              className="p-3 min-h-[48px] rounded-2xl bg-surface-container flex items-center justify-between hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-secondary text-[22px] shrink-0">
                  trophy
                </span>
                <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                  Weekly Challenge
                </span>
              </div>
              <span className="material-symbols-outlined text-outline text-[18px] shrink-0">
                chevron_right
              </span>
            </Link>
            <Link
              to="/collection"
              className="p-3 min-h-[48px] rounded-2xl bg-surface-container flex items-center justify-between hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-primary text-[22px] shrink-0">
                  collections_bookmark
                </span>
                <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                  My Collection
                </span>
              </div>
              <span className="material-symbols-outlined text-outline text-[18px] shrink-0">
                chevron_right
              </span>
            </Link>
            <Link
              to="/my-trips"
              className="p-3 min-h-[48px] rounded-2xl bg-surface-container flex items-center justify-between hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-secondary text-[22px] shrink-0">
                  luggage
                </span>
                <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                  My trips
                </span>
              </div>
              <span className="material-symbols-outlined text-outline text-[18px] shrink-0">
                chevron_right
              </span>
            </Link>
            <Link
              to="/year-review"
              className="p-3 min-h-[48px] rounded-2xl bg-surface-container flex items-center justify-between hover:bg-surface-container-high transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-primary text-[22px] shrink-0">
                  calendar_month
                </span>
                <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                  Year in Review
                </span>
              </div>
              <span className="material-symbols-outlined text-outline text-[18px] shrink-0">
                chevron_right
              </span>
            </Link>
          </div>

          {/* Interests & Favorites Summary + Edit CTA */}
          <div className="p-3.5 sm:p-space-md rounded-2xl bg-surface-container-low shadow-sm space-y-3 border border-outline-variant/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-primary text-[20px]">tune</span>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">
                  My Interests &amp; Favorites
                </h2>
              </div>
              <Link
                to="/onboarding?edit=1"
                className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-bold hover:opacity-95 transition-opacity shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]">edit</span>
                <span>Edit my interests &amp; favorites</span>
              </Link>
            </div>

            {userProfile?.interests && userProfile.interests.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {userProfile.interests.map((interest) => (
                  <span
                    key={interest}
                    className="px-2.5 py-1 rounded-full bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold"
                  >
                    {interest}
                  </span>
                ))}
              </div>
            )}

            {userProfile?.favoriteSpecies && userProfile.favoriteSpecies.length > 0 && (
              <div className="space-y-1">
                <p className="font-label-sm text-[11px] text-on-surface-variant font-semibold">
                  Favorite species
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {userProfile.favoriteSpecies.map((fav) => (
                    <span
                      key={`${fav.id}-${fav.scientificName}`}
                      className="px-2.5 py-1 rounded-full bg-primary/10 text-primary font-label-sm text-label-sm font-medium"
                    >
                      {fav.commonName}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Followers / Following Sheet */}
          <FollowListSheet
            open={followSheetOpen}
            initialTab={followSheetTab}
            targetUserId={currentUser.id}
            targetUsername={effectiveUsername}
            currentUserId={currentUser.id}
            isOwner={true}
            isPublic={userProfile?.isPublic !== false}
            followersCount={followersCount}
            followingCount={followingCount}
            onClose={() => setFollowSheetOpen(false)}
            onCountsDelta={handleCountsDelta}
            onListCountSynced={handleListCountSynced}
          />

          {/* Edit Profile Modal */}
          <EditProfileModal
            open={editProfileOpen}
            userId={currentUser.id}
            initialUsername={effectiveUsername}
            initialDisplayName={effectiveDisplayName}
            initialBio={effectiveBio}
            initialAvatarUrl={effectiveAvatarUrl}
            onClose={() => setEditProfileOpen(false)}
            onSaved={(result) => {
              applyLocalProfileUpdate({
                username: result.username,
                displayName: result.displayName,
                bio: result.bio,
                photoURL: result.avatarUrl,
              });
              setEditProfileOpen(false);
              showToast('Profile updated.');
            }}
          />

          {/* Create Album Modal (Highlights "New") */}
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

          {/* Shared New Post Composer Sheet */}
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
    </div>
  );
};
