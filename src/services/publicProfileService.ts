import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  FollowUserResult,
  fetchFollowingIds,
  followUser,
  toggleFollowUser,
  unfollowUser,
} from './communityService';
import { getSignedPhotoUrl } from './supabaseCollectionService';
import { CURATED_SPECIES } from './speciesService';

export const PUBLIC_SITE_URL = 'https://wild-dex-pearl.vercel.app';

export type FollowListKind = 'followers' | 'following';
export type { FollowUserResult };

export interface FollowListUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  iFollow: boolean;
  followsMe: boolean;
  requested: boolean;
}

export interface UserRelationship {
  iFollow: boolean;
  followsMe: boolean;
  requested?: boolean;
  isBlocked: boolean;
  iBlocked?: boolean;
  blockedMe?: boolean;
}

export interface PublicProfileData {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  isPublic: boolean;
  isMe: boolean;
  canView: boolean;
  iFollow: boolean;
  followsMe: boolean;
  requested: boolean;
  iBlocked: boolean;
  postsCount: number;
  speciesFound: number;
  scansCount: number;
  followersCount: number;
  followingCount: number;
}

export interface ProfileHighlightAlbum {
  id: string;
  name: string;
  coverPhotoUrl: string;
  itemCount: number;
  createdAt: string;
}

export interface PersonSearchResult {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isPublic: boolean;
  iFollow: boolean;
  followsMe: boolean;
  requested: boolean;
}

export interface PublicUserPost {
  id: string;
  userId: string;
  speciesName: string;
  scientificName: string;
  caption: string;
  photoUrl: string;
  visibility?: 'public' | 'followers';
  createdAt: string;
}

export interface PublicCollectionItem {
  id: string;
  speciesName: string;
  scientificName: string;
  category: string;
  photoUrl: string;
  createdAt: string;
}

function normalizeCount(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function resolvePostPhotoUrl(photoPath: string): string {
  const clean = (photoPath || '').trim();
  if (!clean) return '';
  if (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('data:')
  ) {
    return clean;
  }
  try {
    const { data } = supabase.storage.from('posts').getPublicUrl(clean);
    if (data?.publicUrl) return data.publicUrl;
  } catch {}
  return '';
}

function findSpeciesFallbackPhoto(speciesName: string, scientificName: string): string {
  const matched = CURATED_SPECIES.find(
    (c) =>
      (scientificName && c.scientificName.toLowerCase() === scientificName.toLowerCase()) ||
      (speciesName && c.commonName.toLowerCase() === speciesName.toLowerCase())
  );
  return matched?.photoUrl || '';
}

async function fetchFollowCountsFallback(
  targetUserId: string
): Promise<{ followers: number; following: number }> {
  try {
    const [followersRes, followingRes] = await Promise.all([
      supabase
        .from('user_follows')
        .select('*', { count: 'exact', head: true })
        .eq('following_id', targetUserId),
      supabase
        .from('user_follows')
        .select('*', { count: 'exact', head: true })
        .eq('follower_id', targetUserId),
    ]);

    return {
      followers: typeof followersRes.count === 'number' ? followersRes.count : 0,
      following: typeof followingRes.count === 'number' ? followingRes.count : 0,
    };
  } catch {
    return { followers: 0, following: 0 };
  }
}

/**
 * Fetch exact followers & following counts from user_follows for a userId.
 */
export async function fetchUserFollowCounts(
  targetUserId: string
): Promise<{ followersCount: number; followingCount: number }> {
  if (!isSupabaseConfigured || !targetUserId) {
    return { followersCount: 0, followingCount: 0 };
  }
  try {
    const counts = await fetchFollowCountsFallback(targetUserId);
    return {
      followersCount: counts.followers,
      followingCount: counts.following,
    };
  } catch (err) {
    console.error('Error fetching user follow counts:', err);
    return { followersCount: 0, followingCount: 0 };
  }
}

const POST_AUTHOR_COLUMNS = ['author_id', 'user_id', 'owner_id', 'creator_id'] as const;

function isMissingSchemaColumnError(error: any, colName?: string): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  const isColErr =
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the');
  if (!isColErr) return false;
  if (!colName) return true;
  return msg.includes(colName.toLowerCase());
}

async function queryCommunityPostsRows(params: {
  targetUserId: string;
  publicOnly: boolean;
  limit: number;
}): Promise<any[]> {
  const { targetUserId, publicOnly, limit } = params;
  let lastError: any = null;

  for (const authorCol of POST_AUTHOR_COLUMNS) {
    let skipVisibility = !publicOnly;

    for (let pass = 0; pass < 2; pass++) {
      let query = supabase
        .from('community_posts')
        .select('*')
        .eq(authorCol, targetUserId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (!skipVisibility) {
        query = query.eq('visibility', 'public');
      }

      const { data, error } = await query;
      if (!error) {
        return data || [];
      }

      lastError = error;
      if (!skipVisibility && isMissingSchemaColumnError(error, 'visibility')) {
        skipVisibility = true;
        continue;
      }
      if (isMissingSchemaColumnError(error, authorCol)) {
        break; // try next author column
      }
      throw error;
    }
  }

  if (lastError) {
    throw lastError;
  }
  return [];
}

async function hydrateUserPostRows(
  rows: any[],
  fallbackUserId: string
): Promise<PublicUserPost[]> {
  return Promise.all(
    (rows || []).map(async (row: any) => {
      const rawPath = String(
        row.photo_path || row.photo_url || row.image_url || ''
      );
      let photoUrl = resolvePostPhotoUrl(rawPath);
      if (!photoUrl && rawPath) {
        try {
          photoUrl = await getSignedPhotoUrl(rawPath);
        } catch {}
      }
      return {
        id: String(row.id),
        userId: String(
          row.user_id ||
            row.author_id ||
            row.owner_id ||
            row.creator_id ||
            fallbackUserId
        ),
        speciesName: String(row.species_name || row.species || 'Wild Discovery'),
        scientificName: String(row.scientific_name || ''),
        caption: String(row.caption || ''),
        photoUrl,
        visibility: row.visibility === 'followers' ? 'followers' : 'public',
        createdAt: String(row.created_at || ''),
      };
    })
  );
}

/**
 * Count community_posts authored by a user (public posts for visitors, all posts for owner).
 */
export async function fetchUserPostsCount(
  targetUserId: string,
  includePrivateForSelf = false
): Promise<number> {
  if (!isSupabaseConfigured || !targetUserId) return 0;

  try {
    for (const authorCol of POST_AUTHOR_COLUMNS) {
      let skipVisibility = includePrivateForSelf;

      for (let pass = 0; pass < 2; pass++) {
        let query = supabase
          .from('community_posts')
          .select('*', { count: 'exact', head: true })
          .eq(authorCol, targetUserId);
        if (!skipVisibility) {
          query = query.eq('visibility', 'public');
        }

        const res = await query;
        if (!res.error) {
          return typeof res.count === 'number' ? res.count : 0;
        }
        if (!skipVisibility && isMissingSchemaColumnError(res.error, 'visibility')) {
          skipVisibility = true;
          continue;
        }
        if (isMissingSchemaColumnError(res.error, authorCol)) {
          break;
        }
        return 0;
      }
    }
    return 0;
  } catch {
    return 0;
  }
}

/**
 * Fetch a user's profile via supabase.rpc('get_profile', { p_username }).
 * Returns null if username does not exist.
 */
export async function getProfileByUsername(
  username: string
): Promise<PublicProfileData | null> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const cleanUsername = decodeURIComponent(username || '').trim();
  if (!cleanUsername) return null;

  try {
    const { data, error } = await supabase.rpc('get_profile', {
      p_username: cleanUsername,
    });

    if (error) {
      throw new Error(error.message || 'Could not load profile.');
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || (!row.id && !row.user_id && !row.username)) {
      return null;
    }

    const userId = String(row.id || row.user_id || '');
    const resolvedUsername = String(
      row.username || row.display_name || cleanUsername
    );
    const resolvedDisplayName = String(
      row.display_name || row.username || resolvedUsername
    );
    const isPublic = row.is_public !== false;
    const isMe = Boolean(row.is_me);
    const iFollow = Boolean(row.i_follow ?? row.is_following);
    const followsMe = Boolean(row.follows_me ?? row.is_follower);
    const requested = Boolean(row.requested ?? row.is_requested);
    const iBlocked = Boolean(row.i_blocked ?? row.is_blocked);
    const canView =
      row.can_view !== undefined
        ? Boolean(row.can_view)
        : isMe || isPublic || iFollow;

    const rawSpecies =
      normalizeCount(row.species_count) ??
      normalizeCount(row.species_found) ??
      0;
    const rawScans =
      normalizeCount(row.scan_count) ??
      normalizeCount(row.scans_count) ??
      normalizeCount(row.scans) ??
      0;

    let followersCount =
      normalizeCount(row.followers) ?? normalizeCount(row.followers_count);
    let followingCount =
      normalizeCount(row.following) ?? normalizeCount(row.following_count);
    let postsCount =
      normalizeCount(row.post_count) ??
      normalizeCount(row.posts_count) ??
      normalizeCount(row.posts);

    const needsFollowCounts =
      Boolean(userId) && (followersCount === null || followingCount === null);
    const needsPostsCount =
      Boolean(userId) && postsCount === null && (canView || isMe);

    if (needsFollowCounts || needsPostsCount) {
      const [counts, resolvedPostsCount] = await Promise.all([
        needsFollowCounts
          ? fetchFollowCountsFallback(userId)
          : Promise.resolve(null),
        needsPostsCount
          ? fetchUserPostsCount(userId, isMe)
          : Promise.resolve(postsCount ?? 0),
      ]);

      if (counts) {
        if (followersCount === null) followersCount = counts.followers;
        if (followingCount === null) followingCount = counts.following;
      }
      if (needsPostsCount) {
        postsCount = resolvedPostsCount;
      }
    }

    return {
      id: userId,
      username: resolvedUsername,
      displayName: resolvedDisplayName,
      avatarUrl: String(row.avatar_url || ''),
      bio: String(row.bio || ''),
      isPublic,
      isMe,
      canView,
      iFollow,
      followsMe,
      requested,
      iBlocked,
      postsCount: postsCount ?? 0,
      speciesFound: rawSpecies,
      scansCount: rawScans,
      followersCount: followersCount ?? 0,
      followingCount: followingCount ?? 0,
    };
  } catch (err: any) {
    console.error('Error calling get_profile:', err);
    throw err instanceof Error ? err : new Error('Could not load profile.');
  }
}

/**
 * Search people via supabase.rpc('search_people', { p_q }).
 * Requires at least 2 characters, returns up to 20 results, supports AbortSignal cancellation.
 */
export async function searchPeople(
  query: string,
  signal?: AbortSignal
): Promise<PersonSearchResult[]> {
  if (!isSupabaseConfigured) return [];
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  try {
    let rpcCall = supabase.rpc('search_people', {
      p_q: trimmed,
    });

    if (signal && typeof (rpcCall as any).abortSignal === 'function') {
      rpcCall = (rpcCall as any).abortSignal(signal);
    }

    const { data, error } = await rpcCall;

    if (signal?.aborted) {
      const abortErr = new Error('Search canceled');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    if (error) {
      const errMsg = String(error.message || '');
      if (
        errMsg.toLowerCase().includes('abort') ||
        String((error as any)?.name || '').toLowerCase() === 'aborterror'
      ) {
        const abortErr = new Error('Search canceled');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      throw new Error(error.message || 'Could not search people.');
    }

    if (!Array.isArray(data)) return [];

    return data
      .filter((row: any) => Boolean(row && (row.username || row.display_name)))
      .slice(0, 20)
      .map((row: any) => {
        const iFollow = Boolean(row.i_follow ?? row.is_following);
        const followsMe = Boolean(row.follows_me ?? row.is_follower);
        const requested =
          Boolean(row.requested ?? row.is_requested) && !iFollow;

        return {
          id: String(row.id || row.user_id || ''),
          username: String(row.username || row.display_name || 'Explorer'),
          displayName: String(row.display_name || ''),
          avatarUrl: String(row.avatar_url || ''),
          isPublic: row.is_public !== false,
          iFollow,
          followsMe,
          requested,
        };
      });
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    console.error('Error calling search_people:', err);
    throw err instanceof Error ? err : new Error('Could not search people.');
  }
}

/**
 * Fetch followers or following list via supabase.rpc('follow_list', { p_user, p_kind }).
 */
export async function fetchFollowList(params: {
  targetUserId: string;
  kind: FollowListKind;
  currentUserId?: string;
}): Promise<FollowListUser[]> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const { targetUserId, kind, currentUserId } = params;
  if (!targetUserId) return [];

  try {
    const { data, error } = await supabase.rpc('follow_list', {
      p_user: targetUserId,
      p_kind: kind,
    });

    if (error) {
      throw new Error(error.message || 'Could not load list.');
    }

    const rows = Array.isArray(data) ? data : [];
    const needsViewerRelationshipHydration =
      Boolean(currentUserId) &&
      rows.some(
        (r: any) =>
          (r?.i_follow === undefined && r?.is_following === undefined) ||
          (r?.follows_me === undefined && r?.is_follower === undefined)
      );

    let viewerFollowingSet = new Set<string>();
    let viewerFollowersSet = new Set<string>();

    if (needsViewerRelationshipHydration && currentUserId) {
      try {
        const [myFollowingIds, myFollowersRes] = await Promise.all([
          fetchFollowingIds(currentUserId),
          supabase
            .from('user_follows')
            .select('follower_id')
            .eq('following_id', currentUserId),
        ]);
        viewerFollowingSet = new Set(myFollowingIds);
        viewerFollowersSet = new Set(
          (myFollowersRes.data || [])
            .map((r: any) => String(r?.follower_id || ''))
            .filter(Boolean)
        );
      } catch (hydrateErr) {
        console.warn('Could not hydrate viewer follow flags:', hydrateErr);
      }
    }

    return rows
      .filter((row: any) => Boolean(row && (row.id || row.user_id || row.username)))
      .map((row: any) => {
        const id = String(row.id || row.user_id || '');
        const resolvedUsername = String(
          row.username || row.display_name || 'Explorer'
        );
        const resolvedDisplayName = String(
          row.display_name || row.username || resolvedUsername
        );

        const rawIFollow = row.i_follow ?? row.is_following ?? row.following;
        const rawFollowsMe = row.follows_me ?? row.is_follower;
        const rawRequested = row.requested ?? row.is_requested;

        const iFollow =
          typeof rawIFollow === 'boolean'
            ? rawIFollow
            : viewerFollowingSet.has(id);

        const followsMe =
          typeof rawFollowsMe === 'boolean'
            ? rawFollowsMe
            : (kind === 'followers' && Boolean(currentUserId) && targetUserId === currentUserId) ||
              viewerFollowersSet.has(id);

        const requested = Boolean(rawRequested) && !iFollow;

        return {
          id,
          username: resolvedUsername,
          displayName: resolvedDisplayName,
          avatarUrl: String(row.avatar_url || ''),
          iFollow,
          followsMe,
          requested,
        };
      });
  } catch (err: any) {
    console.error('Error calling follow_list:', err);
    throw err instanceof Error ? err : new Error('Could not load list.');
  }
}

/**
 * Remove a follower from the current user's followers via supabase.rpc('remove_follower', { p_user }).
 */
export async function removeFollower(followerUserId: string): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }
  if (!followerUserId) {
    throw new Error('Invalid user.');
  }

  try {
    const { error } = await supabase.rpc('remove_follower', {
      p_user: followerUserId,
    });

    if (error) {
      throw new Error(error.message || 'Could not remove follower.');
    }
  } catch (err: any) {
    console.error('Error calling remove_follower:', err);
    throw err instanceof Error ? err : new Error('Could not remove follower.');
  }
}

/**
 * Fetch mutual relationship between current user and target user via supabase.rpc('relationship', { p_user }).
 */
export async function fetchRelationship(
  targetUserId: string
): Promise<UserRelationship> {
  if (!isSupabaseConfigured || !targetUserId) {
    return { iFollow: false, followsMe: false, isBlocked: false };
  }

  try {
    const { data, error } = await supabase.rpc('relationship', {
      p_user: targetUserId,
    });

    if (error) {
      throw new Error(error.message || 'Could not load relationship.');
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== 'object') {
      return { iFollow: false, followsMe: false, isBlocked: false };
    }

    const iBlocked = Boolean(
      row.i_blocked ?? row.is_blocked ?? row.blocked_by_me ?? row.blocked
    );
    const blockedMe = Boolean(row.blocked_me);

    return {
      iFollow: Boolean(row.i_follow ?? row.is_following),
      followsMe: Boolean(row.follows_me ?? row.is_follower),
      iBlocked,
      blockedMe,
      isBlocked: iBlocked || blockedMe,
    };
  } catch (err: any) {
    console.error('Error calling relationship:', err);
    throw err instanceof Error ? err : new Error('Could not load relationship.');
  }
}

/**
 * Block a user via supabase.rpc('block_user', { p_user }).
 */
export async function blockUser(targetUserId: string): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }
  if (!targetUserId) {
    throw new Error('Invalid user.');
  }

  try {
    const { error } = await supabase.rpc('block_user', {
      p_user: targetUserId,
    });

    if (error) {
      throw new Error(error.message || 'Could not block user.');
    }
  } catch (err: any) {
    console.error('Error calling block_user:', err);
    throw err instanceof Error ? err : new Error('Could not block user.');
  }
}

/**
 * Report a user by inserting into reports with reported_user.
 */
export async function reportUser(params: {
  reportedUserId: string;
  reporterId: string;
  reason: string;
}): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }
  const { reportedUserId, reporterId, reason } = params;
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Please choose a reason for reporting.');
  }

  try {
    const { error } = await supabase.from('reports').insert([
      {
        reported_user: reportedUserId,
        reporter_id: reporterId,
        reason: cleanReason,
      },
    ]);

    if (error) {
      throw new Error(error.message || 'Could not submit report.');
    }
  } catch (err: any) {
    console.error('Error reporting user:', err);
    throw err instanceof Error ? err : new Error('Could not submit report.');
  }
}

/**
 * Fetch a user's public community_posts (newest first).
 * Never exposes location data.
 */
export async function fetchPublicUserPosts(
  targetUserId: string
): Promise<PublicUserPost[]> {
  if (!isSupabaseConfigured || !targetUserId) return [];

  try {
    const rows = await queryCommunityPostsRows({
      targetUserId,
      publicOnly: true,
      limit: 50,
    });
    return await hydrateUserPostRows(rows, targetUserId);
  } catch (err: any) {
    console.error('Error fetching public user posts:', err);
    throw new Error(err?.message || 'Could not load posts.');
  }
}

/**
 * Fetch a public user's collection_items (photo + species name only, NEVER locations).
 */
export async function fetchPublicUserCollection(
  targetUserId: string
): Promise<PublicCollectionItem[]> {
  if (!isSupabaseConfigured || !targetUserId) return [];

  try {
    const { data, error } = await supabase
      .from('collection_items')
      .select('id, species_name, scientific_name, category, photo_path, created_at')
      .eq('owner_id', targetUserId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      throw new Error(error.message || 'Could not load collection.');
    }

    if (!data || data.length === 0) return [];

    const items = await Promise.all(
      data.map(async (row: any) => {
        let photoUrl = '';
        if (row.photo_path) {
          try {
            photoUrl = await getSignedPhotoUrl(String(row.photo_path));
          } catch {}
        }
        if (!photoUrl) {
          photoUrl = findSpeciesFallbackPhoto(
            String(row.species_name || ''),
            String(row.scientific_name || '')
          );
        }

        return {
          id: String(row.id),
          speciesName: String(row.species_name || 'Unknown Species'),
          scientificName: String(row.scientific_name || ''),
          category: String(row.category || ''),
          photoUrl,
          createdAt: String(row.created_at || ''),
        };
      })
    );

    return items;
  } catch (err: any) {
    console.error('Error fetching public user collection:', err);
    throw err instanceof Error ? err : new Error('Could not load collection.');
  }
}

/**
 * Fetch the signed-in user's own community_posts (all visibilities, newest first).
 */
export async function fetchMyCommunityPosts(
  myUserId: string
): Promise<PublicUserPost[]> {
  if (!isSupabaseConfigured || !myUserId) return [];

  try {
    const rows = await queryCommunityPostsRows({
      targetUserId: myUserId,
      publicOnly: false,
      limit: 100,
    });
    return await hydrateUserPostRows(rows, myUserId);
  } catch (err: any) {
    console.error('Error fetching own posts:', err);
    throw new Error(err?.message || 'Could not load posts.');
  }
}

/**
 * Fetch the signed-in user's albums with cover thumbnails for Profile Highlights.
 */
export async function fetchProfileHighlightAlbums(
  userId: string
): Promise<ProfileHighlightAlbum[]> {
  if (!isSupabaseConfigured || !userId) return [];

  try {
    const [albumsRes, itemsRes] = await Promise.all([
      supabase
        .from('albums')
        .select('id, name, created_at')
        .eq('owner_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('collection_items')
        .select('album_id, photo_path, species_name, scientific_name, created_at')
        .eq('owner_id', userId)
        .not('album_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(200),
    ]);

    if (albumsRes.error) {
      throw new Error(albumsRes.error.message || 'Could not load albums.');
    }

    const albums = albumsRes.data || [];
    if (albums.length === 0) return [];

    const countByAlbum = new Map<string, number>();
    const firstItemByAlbum = new Map<string, any>();

    for (const item of itemsRes.data || []) {
      const albId = String(item.album_id || '');
      if (!albId) continue;
      countByAlbum.set(albId, (countByAlbum.get(albId) || 0) + 1);
      if (!firstItemByAlbum.has(albId)) {
        firstItemByAlbum.set(albId, item);
      }
    }

    const resolved = await Promise.all(
      albums.map(async (alb: any) => {
        const albId = String(alb.id);
        const firstItem = firstItemByAlbum.get(albId);
        let coverPhotoUrl = '';

        if (firstItem?.photo_path) {
          try {
            coverPhotoUrl = await getSignedPhotoUrl(String(firstItem.photo_path));
          } catch {}
        }
        if (!coverPhotoUrl && firstItem) {
          coverPhotoUrl = findSpeciesFallbackPhoto(
            String(firstItem.species_name || ''),
            String(firstItem.scientific_name || '')
          );
        }

        return {
          id: albId,
          name: String(alb.name || 'Album'),
          coverPhotoUrl,
          itemCount: countByAlbum.get(albId) || 0,
          createdAt: String(alb.created_at || ''),
        };
      })
    );

    return resolved;
  } catch (err: any) {
    console.error('Error fetching highlight albums:', err);
    return [];
  }
}

/**
 * Extract storage object path within the public 'avatars' bucket from a URL.
 */
export function extractAvatarStoragePath(avatarUrl?: string | null): string | null {
  const raw = (avatarUrl || '').trim();
  if (!raw) return null;

  const marker = '/storage/v1/object/public/avatars/';
  const idx = raw.indexOf(marker);
  if (idx === -1) return null;

  let rest = raw.slice(idx + marker.length);
  const queryIdx = rest.indexOf('?');
  if (queryIdx !== -1) {
    rest = rest.slice(0, queryIdx);
  }
  try {
    rest = decodeURIComponent(rest);
  } catch {}
  return rest.trim() || null;
}

async function deleteAvatarObject(storagePath: string): Promise<void> {
  if (!storagePath) return;
  try {
    await supabase.storage.from('avatars').remove([storagePath]);
  } catch (err) {
    console.warn('Non-fatal: could not remove old avatar file:', err);
  }
}

/**
 * Upload a cropped 512px JPEG avatar blob to public 'avatars' bucket at {userId}/{timestamp}.jpg.
 */
export async function uploadAvatarBlob(
  userId: string,
  jpegBlob: Blob
): Promise<{ publicUrl: string; storagePath: string }> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }
  if (!userId) {
    throw new Error('You must be signed in to upload a profile photo.');
  }

  const storagePath = `${userId}/${Date.now()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(storagePath, jpegBlob, {
      contentType: 'image/jpeg',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Could not upload profile photo.');
  }

  const { data } = supabase.storage.from('avatars').getPublicUrl(storagePath);
  const publicUrl = data?.publicUrl || '';
  if (!publicUrl) {
    throw new Error('Could not resolve uploaded profile photo URL.');
  }

  return { publicUrl, storagePath };
}

export interface UpdateMyProfileParams {
  userId: string;
  username: string;
  displayName: string;
  bio: string;
  newAvatarBlob?: Blob | null;
  removePhoto?: boolean;
  previousAvatarUrl?: string | null;
}

export interface UpdateMyProfileResult {
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
}

/**
 * Validate and save own profile via supabase.rpc('update_my_profile', { p_username, p_display_name, p_bio, p_avatar_url }).
 * Uploads new cropped photo (if any) before RPC, rolls back orphan upload on RPC error,
 * and deletes previous 'avatars' file only after RPC succeeds.
 */
export async function updateMyProfile(
  params: UpdateMyProfileParams
): Promise<UpdateMyProfileResult> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const {
    userId,
    username,
    displayName,
    bio,
    newAvatarBlob,
    removePhoto,
    previousAvatarUrl,
  } = params;

  const cleanUsername = username.trim();
  const cleanDisplayName = displayName.trim();
  const cleanBio = bio.trim();

  if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
    throw new Error(
      'Username must be 3 to 20 characters using only letters, numbers, and underscores.'
    );
  }
  if (!cleanDisplayName) {
    throw new Error('Please enter a name.');
  }
  if (cleanDisplayName.length > 50) {
    throw new Error('Name must be 50 characters or fewer.');
  }
  if (cleanBio.length > 150) {
    throw new Error('Bio must be 150 characters or fewer.');
  }

  let nextAvatarUrl = (previousAvatarUrl || '').trim();
  let newlyUploadedPath: string | null = null;

  if (removePhoto) {
    nextAvatarUrl = '';
  }

  if (newAvatarBlob) {
    const uploaded = await uploadAvatarBlob(userId, newAvatarBlob);
    nextAvatarUrl = uploaded.publicUrl;
    newlyUploadedPath = uploaded.storagePath;
  }

  const { error } = await supabase.rpc('update_my_profile', {
    p_username: cleanUsername,
    p_display_name: cleanDisplayName,
    p_bio: cleanBio,
    p_avatar_url: nextAvatarUrl || null,
  });

  if (error) {
    if (newlyUploadedPath) {
      await deleteAvatarObject(newlyUploadedPath);
    }
    throw new Error(error.message || 'Could not save profile changes.');
  }

  // Delete previous photo from 'avatars' only after RPC succeeds and URL changed
  const prevUrlTrimmed = (previousAvatarUrl || '').trim();
  if (prevUrlTrimmed && prevUrlTrimmed !== nextAvatarUrl) {
    const oldPath = extractAvatarStoragePath(prevUrlTrimmed);
    if (oldPath && oldPath.startsWith(`${userId}/`)) {
      await deleteAvatarObject(oldPath);
    }
  }

  return {
    username: cleanUsername,
    displayName: cleanDisplayName,
    bio: cleanBio,
    avatarUrl: nextAvatarUrl,
  };
}

/**
 * Check whether currentUserId is following targetUserId using user_follows.
 */
export async function fetchIsFollowingUser(
  currentUserId: string,
  targetUserId: string
): Promise<boolean> {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) {
    return false;
  }
  try {
    const followingIds = await fetchFollowingIds(currentUserId);
    return followingIds.includes(targetUserId);
  } catch (err) {
    console.error('Error checking follow status:', err);
    return false;
  }
}

export const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

/**
 * Live check whether a username is free using get_profile RPC (and profiles table fallback).
 */
export async function checkUsernameAvailable(
  username: string,
  currentUserId?: string
): Promise<'available' | 'taken'> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const clean = username.trim();
  if (!USERNAME_REGEX.test(clean)) {
    throw new Error('Invalid username format.');
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc('get_profile', {
    p_username: clean,
  });

  if (rpcError) {
    throw new Error(rpcError.message || 'Could not check username availability.');
  }

  const rpcRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
  if (rpcRow?.id && rpcRow.id !== currentUserId) {
    return 'taken';
  }

  // Case-insensitive safety check against profiles table when readable
  const { data: tableRows, error: tableError } = await supabase
    .from('profiles')
    .select('id')
    .ilike('username', clean)
    .limit(1);

  if (!tableError && Array.isArray(tableRows) && tableRows.length > 0) {
    const ownerId = tableRows[0]?.id;
    if (ownerId && ownerId !== currentUserId) {
      return 'taken';
    }
  }

  return 'available';
}

/**
 * Save a required initial username via update_my_profile RPC while keeping existing display_name, bio, and avatar_url values.
 */
export async function saveRequiredUsername(params: {
  userId: string;
  username: string;
  fallbackDisplayName?: string;
  fallbackBio?: string;
  fallbackAvatarUrl?: string;
}): Promise<string> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  const cleanUsername = params.username.trim();
  if (!USERNAME_REGEX.test(cleanUsername)) {
    throw new Error(
      'Username must be 3 to 20 characters using only letters, numbers, and underscores.'
    );
  }

  const { data: existingRow } = await supabase
    .from('profiles')
    .select('display_name, bio, avatar_url')
    .eq('id', params.userId)
    .maybeSingle();

  const preservedDisplayName = existingRow
    ? existingRow.display_name ?? null
    : params.fallbackDisplayName ?? null;
  const preservedBio = existingRow
    ? existingRow.bio ?? null
    : params.fallbackBio ?? null;
  const preservedAvatarUrl = existingRow
    ? existingRow.avatar_url ?? null
    : params.fallbackAvatarUrl ?? null;

  const { error } = await supabase.rpc('update_my_profile', {
    p_username: cleanUsername,
    p_display_name: preservedDisplayName,
    p_bio: preservedBio,
    p_avatar_url: preservedAvatarUrl,
  });

  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (error.code === '23505' || msg.includes('duplicate') || msg.includes('already') || msg.includes('taken')) {
      throw new Error('That username is already taken. Please choose another one.');
    }
    throw new Error(error.message || 'Could not save username.');
  }

  return cleanUsername;
}

export { followUser, unfollowUser, toggleFollowUser };
