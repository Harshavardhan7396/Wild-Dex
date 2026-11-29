import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  compressPostImageTo1280Jpeg,
  formatRelativeTime,
  resolvePostPhotoUrl,
} from './communityService';

export { formatRelativeTime };

export const GROUP_POSTS_PAGE_SIZE = 10;

export const GROUP_REPORT_REASONS = [
  'Spam or misleading',
  'Harassment or unkind',
  'Selling animals',
  'Exact location of endangered species',
  'Off-topic or inappropriate',
] as const;

export interface GroupAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

export interface InterestGroupItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  memberCount: number;
  postCount: number;
  isMember: boolean;
}

export interface GroupPost {
  id: string;
  groupId: string;
  authorId: string;
  title: string;
  body: string;
  photoPath: string;
  photoUrl: string;
  commentCount: number;
  createdAt: string;
  author: GroupAuthor;
}

export interface GroupComment {
  id: string;
  postId: string;
  authorId: string;
  body: string;
  createdAt: string;
  author: GroupAuthor;
}

export interface JoinedGroupSummary {
  id: string;
  slug: string;
  name: string;
  icon: string;
}

export interface HomeGroupPreview extends JoinedGroupSummary {
  latestPostId: string | null;
  latestPostTitle: string;
}

function ensureConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error('Interest groups database is not configured yet.');
  }
}

async function getSignedInUserId(): Promise<string> {
  ensureConfigured();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user?.id) {
    throw new Error('Please sign in to access interest groups.');
  }
  return user.id;
}

function toNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function normalizeGroupRow(row: Record<string, unknown>): {
  item: InterestGroupItem;
  hasMembershipFlag: boolean;
} {
  const hasMembershipFlag =
    typeof row.is_member === 'boolean' ||
    typeof row.joined === 'boolean' ||
    typeof row.is_joined === 'boolean' ||
    typeof row.member === 'boolean';

  const isMember = Boolean(
    row.is_member ?? row.joined ?? row.is_joined ?? row.member ?? false
  );

  const sortNum = Number(row.sort_order);

  return {
    hasMembershipFlag,
    item: {
      id: String(row.id ?? ''),
      slug: String(row.slug ?? '').trim(),
      name: String(row.name ?? '').trim(),
      description: String(row.description ?? '').trim(),
      icon: String(row.icon ?? '').trim().toLowerCase(),
      sortOrder: Number.isFinite(sortNum) ? sortNum : 999,
      memberCount: toNonNegativeInt(row.member_count ?? row.members_count),
      postCount: toNonNegativeInt(row.post_count ?? row.posts_count),
      isMember,
    },
  };
}

export async function listGroups(): Promise<InterestGroupItem[]> {
  const userId = await getSignedInUserId();

  try {
    const { data, error } = await supabase.rpc('list_groups');
    if (error) {
      throw new Error(error.message || 'Could not load interest groups.');
    }

    const rawRows: Record<string, unknown>[] = Array.isArray(data)
      ? data
      : Array.isArray((data as { groups?: unknown[] } | null)?.groups)
      ? ((data as { groups: Record<string, unknown>[] }).groups)
      : [];

    let anyHasMembershipFlag = false;
    let groups = rawRows
      .map((row) => {
        const { item, hasMembershipFlag } = normalizeGroupRow(row);
        if (hasMembershipFlag) anyHasMembershipFlag = true;
        return item;
      })
      .filter((g) => Boolean(g.id || g.slug));

    // Fallback membership lookup if RPC rows omitted an explicit membership flag
    if (!anyHasMembershipFlag && groups.length > 0) {
      try {
        const { data: memberRows, error: memberErr } = await supabase
          .from('group_members')
          .select('group_id')
          .eq('user_id', userId);

        if (!memberErr && Array.isArray(memberRows)) {
          const joinedIds = new Set(
            memberRows.map((m: Record<string, unknown>) => String(m.group_id ?? ''))
          );
          groups = groups.map((g) => ({
            ...g,
            isMember: joinedIds.has(g.id),
          }));
        }
      } catch {
        // Keep default false if fallback check fails
      }
    }

    groups.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.name.localeCompare(b.name);
    });

    return groups;
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load interest groups right now.';
    throw new Error(message);
  }
}

export async function fetchGroupBySlug(slug: string): Promise<InterestGroupItem> {
  const cleanSlug = decodeURIComponent(slug || '').trim().toLowerCase();
  if (!cleanSlug) {
    throw new Error('Interest group not found.');
  }

  const userId = await getSignedInUserId();

  try {
    const { data: row, error } = await supabase
      .from('interest_groups')
      .select('id, slug, name, description, icon, sort_order')
      .eq('slug', cleanSlug)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || 'Could not load this interest group.');
    }
    if (!row) {
      throw new Error('This interest group could not be found.');
    }

    let memberCount = 0;
    let postCount = 0;
    let isMember = false;

    try {
      const [{ count }, { data: myMembership }, rpcGroups] = await Promise.all([
        supabase
          .from('group_members')
          .select('group_id', { count: 'exact', head: true })
          .eq('group_id', row.id),
        supabase
          .from('group_members')
          .select('group_id')
          .eq('group_id', row.id)
          .eq('user_id', userId)
          .maybeSingle(),
        listGroups().catch(() => [] as InterestGroupItem[]),
      ]);

      const rpcMatch = rpcGroups.find(
        (g) => g.id === String(row.id) || g.slug.toLowerCase() === cleanSlug
      );
      const directCount = typeof count === 'number' ? count : 0;
      memberCount = rpcMatch
        ? Math.max(directCount, rpcMatch.memberCount)
        : directCount;
      postCount = rpcMatch ? rpcMatch.postCount : 0;
      isMember = Boolean(myMembership || rpcMatch?.isMember);
    } catch {
      // Keep defaults if count check fails
    }

    return {
      id: String(row.id ?? ''),
      slug: String(row.slug ?? '').trim(),
      name: String(row.name ?? '').trim(),
      description: String(row.description ?? '').trim(),
      icon: String(row.icon ?? '').trim().toLowerCase(),
      sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 999,
      memberCount,
      postCount,
      isMember,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load this interest group right now.';
    throw new Error(message);
  }
}

export async function joinGroup(groupId: string): Promise<void> {
  const userId = await getSignedInUserId();

  try {
    const { error } = await supabase.from('group_members').insert({
      group_id: groupId,
      user_id: userId,
    });

    if (error) {
      throw new Error(error.message || 'Could not join this group.');
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not join this group right now.';
    throw new Error(message);
  }
}

export async function leaveGroup(groupId: string): Promise<void> {
  const userId = await getSignedInUserId();

  try {
    const { error } = await supabase
      .from('group_members')
      .delete()
      .eq('group_id', groupId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(error.message || 'Could not leave this group.');
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not leave this group right now.';
    throw new Error(message);
  }
}

const INTEREST_KEYWORDS: Record<string, string[]> = {
  birds: ['bird', 'birds', 'birding', 'birdwatch', 'avian', 'feather', 'owl', 'eagle'],
  mammals: ['mammal', 'mammals', 'wildlife', 'paw', 'animal', 'animals', 'fox', 'bear', 'deer'],
  reptiles: ['reptile', 'reptiles', 'turtle', 'snake', 'lizard', 'amphibian', 'frog', 'herp'],
  insects: ['insect', 'insects', 'bug', 'bugs', 'butterfly', 'bee', 'pollinator', 'beetle'],
  'marine life': ['marine', 'fish', 'sea', 'ocean', 'coast', 'coral', 'tidepool', 'water'],
  plants: ['plant', 'plants', 'sprout', 'flower', 'wildflower', 'botany', 'flora', 'garden'],
  trees: ['tree', 'trees', 'forest', 'woodland', 'oak', 'pine'],
  fungi: ['fungi', 'fungus', 'mushroom', 'mushrooms', 'mycology'],
  pets: ['pet', 'pets', 'dog', 'cat', 'paw', 'companion'],
  'farm animals': ['farm', 'livestock', 'cattle', 'chicken', 'goat', 'sheep'],
  crops: ['crop', 'crops', 'wheat', 'grain', 'harvest', 'vegetable', 'garden'],
};

function expandInterestTokens(interests: string[]): string[] {
  const tokens = new Set<string>();
  for (const raw of interests) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) continue;
    tokens.add(normalized);

    const mapped = INTEREST_KEYWORDS[normalized];
    if (mapped) {
      for (const kw of mapped) tokens.add(kw);
    }

    for (const part of normalized.split(/[\s,/_-]+/)) {
      if (part.length >= 3) {
        tokens.add(part);
        if (part.endsWith('s') && part.length > 4) {
          tokens.add(part.slice(0, -1));
        }
      }
    }
  }
  return Array.from(tokens);
}

export function matchGroupsToInterests(
  groups: InterestGroupItem[],
  interests: string[],
  limit = 3
): InterestGroupItem[] {
  if (!Array.isArray(interests) || interests.length === 0 || groups.length === 0) {
    return [];
  }

  const tokens = expandInterestTokens(interests);
  if (tokens.length === 0) return [];

  const scored: { group: InterestGroupItem; score: number }[] = [];

  for (const group of groups) {
    const nameText = group.name.toLowerCase();
    const slugText = group.slug.toLowerCase();
    const iconText = group.icon.toLowerCase();
    const descText = group.description.toLowerCase();

    let score = 0;
    for (const token of tokens) {
      if (nameText.includes(token)) score += 3;
      if (slugText.includes(token)) score += 3;
      if (iconText && iconText === token) score += 2;
      if (descText.includes(token)) score += 1;
    }

    if (score > 0) {
      scored.push({ group, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.group.sortOrder !== b.group.sortOrder) {
      return a.group.sortOrder - b.group.sortOrder;
    }
    return a.group.name.localeCompare(b.group.name);
  });

  return scored.slice(0, limit).map((entry) => entry.group);
}

// ==============================================================================
// GROUP POSTS, COMMENTS & REPORTS
// ==============================================================================

function normalizeGroupAuthor(row: any, fallback?: Partial<GroupAuthor>): GroupAuthor {
  const rawNested = Array.isArray(row?.author) ? row.author[0] : row?.author;
  const authorId = String(row?.author_id ?? fallback?.id ?? rawNested?.id ?? '');

  const username =
    (typeof row?.author_username === 'string' && row.author_username.trim()) ||
    (typeof row?.username === 'string' && row.username.trim()) ||
    (typeof rawNested?.username === 'string' && rawNested.username.trim()) ||
    fallback?.username ||
    '';

  const displayName =
    (typeof row?.author_display_name === 'string' && row.author_display_name.trim()) ||
    (typeof row?.display_name === 'string' && row.display_name.trim()) ||
    (typeof rawNested?.display_name === 'string' && rawNested.display_name.trim()) ||
    fallback?.displayName ||
    username ||
    'Explorer';

  const avatarUrl =
    (typeof row?.author_avatar_url === 'string' && row.author_avatar_url.trim()) ||
    (typeof row?.avatar_url === 'string' && row.avatar_url.trim()) ||
    (typeof rawNested?.avatar_url === 'string' && rawNested.avatar_url.trim()) ||
    fallback?.avatarUrl ||
    '';

  return {
    id: authorId,
    username,
    displayName,
    avatarUrl,
  };
}

async function fetchAuthorsById(userIds: string[]): Promise<Map<string, GroupAuthor>> {
  const map = new Map<string, GroupAuthor>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return map;

  try {
    const { data, error } = await supabase
      .from('public_profiles')
      .select('id, username, display_name, avatar_url')
      .in('id', unique);

    if (error || !Array.isArray(data)) return map;

    for (const row of data) {
      const id = String(row.id ?? '');
      if (!id) continue;
      const username = typeof row.username === 'string' ? row.username.trim() : '';
      const displayName =
        (typeof row.display_name === 'string' && row.display_name.trim()) ||
        username ||
        'Explorer';
      const avatarUrl = typeof row.avatar_url === 'string' ? row.avatar_url.trim() : '';
      map.set(id, { id, username, displayName, avatarUrl });
    }
  } catch {
    // Non-fatal profile enrichment fallback
  }

  return map;
}

function normalizeGroupPostRow(
  row: Record<string, unknown>,
  fallbackGroupId: string,
  profileMap?: Map<string, GroupAuthor>
): GroupPost {
  const authorId = String(row.author_id ?? '');
  const fallbackAuthor = profileMap?.get(authorId);
  const photoPath = typeof row.photo_path === 'string' ? row.photo_path.trim() : '';

  return {
    id: String(row.id ?? ''),
    groupId: String(row.group_id ?? fallbackGroupId),
    authorId,
    title: typeof row.title === 'string' ? row.title.trim() : '',
    body: typeof row.body === 'string' ? row.body : '',
    photoPath,
    photoUrl: photoPath ? resolvePostPhotoUrl(photoPath) : '',
    commentCount: toNonNegativeInt(row.comment_count ?? row.comments_count ?? 0),
    createdAt: String(row.created_at ?? ''),
    author: normalizeGroupAuthor(row, fallbackAuthor),
  };
}

function normalizeGroupCommentRow(
  row: Record<string, unknown>,
  fallbackPostId: string,
  profileMap?: Map<string, GroupAuthor>
): GroupComment {
  const authorId = String(row.author_id ?? '');
  const fallbackAuthor = profileMap?.get(authorId);

  return {
    id: String(row.id ?? ''),
    postId: String(row.post_id ?? fallbackPostId),
    authorId,
    body: typeof row.body === 'string' ? row.body : '',
    createdAt: String(row.created_at ?? ''),
    author: normalizeGroupAuthor(row, fallbackAuthor),
  };
}

export async function listGroupPosts(params: {
  groupId: string;
  offset?: number;
  limit?: number;
}): Promise<{ posts: GroupPost[]; hasMore: boolean }> {
  await getSignedInUserId();
  const limit = params.limit ?? GROUP_POSTS_PAGE_SIZE;
  const offset = params.offset ?? 0;

  try {
    const { data, error } = await supabase.rpc('list_group_posts', {
      p_group: params.groupId,
      p_limit: limit,
      p_offset: offset,
    });

    if (error) {
      throw new Error(error.message || 'Could not load group posts.');
    }

    const rawRows: Record<string, unknown>[] = Array.isArray(data)
      ? data
      : Array.isArray((data as { posts?: unknown[] } | null)?.posts)
      ? ((data as { posts: Record<string, unknown>[] }).posts)
      : [];

    const missingAuthorIds = rawRows
      .filter(
        (r) =>
          !r.author_username &&
          !r.username &&
          !(r.author as Record<string, unknown> | undefined)?.username
      )
      .map((r) => String(r.author_id ?? ''))
      .filter(Boolean);

    const profileMap =
      missingAuthorIds.length > 0 ? await fetchAuthorsById(missingAuthorIds) : undefined;

    const posts = rawRows
      .map((row) => normalizeGroupPostRow(row, params.groupId, profileMap))
      .filter((p) => Boolean(p.id));

    return {
      posts,
      hasMore: rawRows.length >= limit,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load group posts right now.';
    throw new Error(message);
  }
}

export async function createGroupPost(params: {
  groupId: string;
  title?: string;
  body: string;
  photoFile?: File | null;
  photoSource?: File | string | null;
  fallbackAuthor?: Partial<GroupAuthor>;
}): Promise<GroupPost> {
  const userId = await getSignedInUserId();
  const cleanTitle = (params.title || '').trim().slice(0, 120);
  const cleanBody = params.body.trim().slice(0, 2000);

  if (!cleanBody) {
    throw new Error('Please write something to share.');
  }

  const photoInput = params.photoSource ?? params.photoFile ?? null;
  let uploadedPhotoPath = '';

  try {
    if (photoInput) {
      const jpegBlob = await compressPostImageTo1280Jpeg(photoInput);
      const storagePath = `${userId}/${Date.now()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('posts')
        .upload(storagePath, jpegBlob, {
          contentType: 'image/jpeg',
          upsert: false,
        });

      if (uploadError) {
        throw new Error(uploadError.message || 'Could not upload your photo.');
      }
      uploadedPhotoPath = storagePath;
    }

    const { data, error } = await supabase
      .from('group_posts')
      .insert({
        group_id: params.groupId,
        author_id: userId,
        title: cleanTitle || null,
        body: cleanBody,
        photo_path: uploadedPhotoPath || null,
      })
      .select('id, group_id, author_id, title, body, photo_path, created_at')
      .single();

    if (error || !data) {
      if (uploadedPhotoPath) {
        try {
          await supabase.storage.from('posts').remove([uploadedPhotoPath]);
        } catch {
          // Ignore cleanup error
        }
      }
      throw new Error(error?.message || 'Could not create your post.');
    }

    const profileMap = await fetchAuthorsById([userId]);
    const authorFromProfile = profileMap.get(userId);
    const mergedAuthor: GroupAuthor = {
      id: userId,
      username: authorFromProfile?.username || params.fallbackAuthor?.username || '',
      displayName:
        authorFromProfile?.displayName ||
        params.fallbackAuthor?.displayName ||
        'Explorer',
      avatarUrl: authorFromProfile?.avatarUrl || params.fallbackAuthor?.avatarUrl || '',
    };

    const rowObj = data as Record<string, unknown>;
    return {
      id: String(rowObj.id ?? ''),
      groupId: String(rowObj.group_id ?? params.groupId),
      authorId: String(rowObj.author_id ?? userId),
      title: typeof rowObj.title === 'string' ? rowObj.title.trim() : '',
      body: typeof rowObj.body === 'string' ? rowObj.body : cleanBody,
      photoPath: typeof rowObj.photo_path === 'string' ? rowObj.photo_path.trim() : '',
      photoUrl:
        typeof rowObj.photo_path === 'string' && rowObj.photo_path.trim()
          ? resolvePostPhotoUrl(rowObj.photo_path.trim())
          : '',
      commentCount: 0,
      createdAt: String(rowObj.created_at ?? new Date().toISOString()),
      author: mergedAuthor,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not publish your post right now.';
    throw new Error(message);
  }
}

export async function updateGroupPost(params: {
  postId: string;
  title?: string;
  body: string;
}): Promise<{ title: string; body: string }> {
  const userId = await getSignedInUserId();
  const cleanTitle = (params.title || '').trim().slice(0, 120);
  const cleanBody = params.body.trim().slice(0, 2000);

  if (!cleanBody) {
    throw new Error('Post text cannot be empty.');
  }

  try {
    const { data, error } = await supabase
      .from('group_posts')
      .update({
        title: cleanTitle || null,
        body: cleanBody,
      })
      .eq('id', params.postId)
      .eq('author_id', userId)
      .select('id, title, body')
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Could not update this post.');
    }

    return {
      title: typeof data.title === 'string' ? data.title.trim() : '',
      body: typeof data.body === 'string' ? data.body : cleanBody,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not update this post right now.';
    throw new Error(message);
  }
}

export async function deleteGroupPost(params: {
  postId: string;
  photoPath?: string;
}): Promise<void> {
  const userId = await getSignedInUserId();

  try {
    const { error } = await supabase
      .from('group_posts')
      .delete()
      .eq('id', params.postId)
      .eq('author_id', userId);

    if (error) {
      throw new Error(error.message || 'Could not delete this post.');
    }

    if (params.photoPath) {
      try {
        await supabase.storage.from('posts').remove([params.photoPath]);
      } catch {
        // Non-fatal storage cleanup
      }
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not delete this post right now.';
    throw new Error(message);
  }
}

export async function listGroupComments(postId: string): Promise<GroupComment[]> {
  await getSignedInUserId();

  try {
    const { data, error } = await supabase.rpc('list_group_comments', {
      p_post: postId,
    });

    if (error) {
      throw new Error(error.message || 'Could not load comments.');
    }

    const rawRows: Record<string, unknown>[] = Array.isArray(data)
      ? data
      : Array.isArray((data as { comments?: unknown[] } | null)?.comments)
      ? ((data as { comments: Record<string, unknown>[] }).comments)
      : [];

    const missingAuthorIds = rawRows
      .filter(
        (r) =>
          !r.author_username &&
          !r.username &&
          !(r.author as Record<string, unknown> | undefined)?.username
      )
      .map((r) => String(r.author_id ?? ''))
      .filter(Boolean);

    const profileMap =
      missingAuthorIds.length > 0 ? await fetchAuthorsById(missingAuthorIds) : undefined;

    return rawRows
      .map((row) => normalizeGroupCommentRow(row, postId, profileMap))
      .filter((c) => Boolean(c.id));
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load comments right now.';
    throw new Error(message);
  }
}

export async function createGroupComment(params: {
  postId: string;
  body: string;
  fallbackAuthor?: Partial<GroupAuthor>;
}): Promise<GroupComment> {
  const userId = await getSignedInUserId();
  const cleanBody = params.body.trim().slice(0, 500);

  if (!cleanBody) {
    throw new Error('Please write a comment before sending.');
  }

  try {
    const { data, error } = await supabase
      .from('group_comments')
      .insert({
        post_id: params.postId,
        author_id: userId,
        body: cleanBody,
      })
      .select('id, post_id, author_id, body, created_at')
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Could not post your comment.');
    }

    const profileMap = await fetchAuthorsById([userId]);
    const authorFromProfile = profileMap.get(userId);
    const mergedAuthor: GroupAuthor = {
      id: userId,
      username: authorFromProfile?.username || params.fallbackAuthor?.username || '',
      displayName:
        authorFromProfile?.displayName ||
        params.fallbackAuthor?.displayName ||
        'Explorer',
      avatarUrl: authorFromProfile?.avatarUrl || params.fallbackAuthor?.avatarUrl || '',
    };

    const rowObj = data as Record<string, unknown>;
    return {
      id: String(rowObj.id ?? ''),
      postId: String(rowObj.post_id ?? params.postId),
      authorId: String(rowObj.author_id ?? userId),
      body: typeof rowObj.body === 'string' ? rowObj.body : cleanBody,
      createdAt: String(rowObj.created_at ?? new Date().toISOString()),
      author: mergedAuthor,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not post your comment right now.';
    throw new Error(message);
  }
}

export async function deleteGroupComment(commentId: string): Promise<void> {
  const userId = await getSignedInUserId();

  try {
    const { error } = await supabase
      .from('group_comments')
      .delete()
      .eq('id', commentId)
      .eq('author_id', userId);

    if (error) {
      throw new Error(error.message || 'Could not delete this comment.');
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not delete this comment right now.';
    throw new Error(message);
  }
}

export async function submitGroupReport(params: {
  targetType: 'group_post' | 'group_comment';
  targetId: string;
  reason: string;
}): Promise<void> {
  const userId = await getSignedInUserId();
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new Error('Please choose a reason.');
  }

  try {
    const payload: Record<string, string> = {
      reporter_id: userId,
      reason: cleanReason,
    };
    if (params.targetType === 'group_post') {
      payload.group_post_id = params.targetId;
    } else {
      payload.group_comment_id = params.targetId;
    }

    const { error } = await supabase.from('reports').insert([payload]);
    if (error) {
      throw new Error(error.message || 'Could not submit report.');
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not submit report right now.';
    throw new Error(message);
  }
}

function deriveLatestPostLabel(titleRaw: unknown, bodyRaw: unknown): string {
  const cleanTitle = typeof titleRaw === 'string' ? titleRaw.trim() : '';
  if (cleanTitle) return cleanTitle;
  const cleanBody = typeof bodyRaw === 'string' ? bodyRaw.trim().replace(/\s+/g, ' ') : '';
  if (!cleanBody) return '';
  return cleanBody.length > 72 ? `${cleanBody.slice(0, 69)}...` : cleanBody;
}

export async function fetchMyGroupsWithLatestPost(
  limit = 3
): Promise<HomeGroupPreview[]> {
  const allGroups = await listGroups();
  const joined = allGroups.filter((g) => g.isMember).slice(0, Math.max(1, limit));
  if (joined.length === 0) return [];

  const previews = await Promise.all(
    joined.map(async (group): Promise<HomeGroupPreview> => {
      try {
        const { data, error } = await supabase
          .from('group_posts')
          .select('id, title, body, created_at')
          .eq('group_id', group.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && data) {
          return {
            id: group.id,
            slug: group.slug,
            name: group.name,
            icon: group.icon,
            latestPostId: String(data.id ?? '') || null,
            latestPostTitle: deriveLatestPostLabel(data.title, data.body),
          };
        }

        if (error) {
          const fallback = await listGroupPosts({
            groupId: group.id,
            limit: 1,
            offset: 0,
          });
          const first = fallback.posts[0];
          if (first) {
            return {
              id: group.id,
              slug: group.slug,
              name: group.name,
              icon: group.icon,
              latestPostId: first.id,
              latestPostTitle: deriveLatestPostLabel(first.title, first.body),
            };
          }
        }
      } catch {
        // Non-fatal: still render the joined group card cleanly
      }

      return {
        id: group.id,
        slug: group.slug,
        name: group.name,
        icon: group.icon,
        latestPostId: null,
        latestPostTitle: '',
      };
    })
  );

  return previews;
}

export async function fetchUserJoinedGroups(
  targetUserId: string
): Promise<JoinedGroupSummary[]> {
  if (!isSupabaseConfigured || !targetUserId) return [];

  try {
    const { data, error } = await supabase
      .from('group_members')
      .select('group_id, interest_groups(id, slug, name, icon, sort_order)')
      .eq('user_id', targetUserId);

    const parsed: Array<JoinedGroupSummary & { sortOrder: number }> = [];
    const seenIds = new Set<string>();

    if (!error && Array.isArray(data)) {
      for (const row of data as Array<Record<string, unknown>>) {
        const rawRel = row.interest_groups;
        const groupObj = (Array.isArray(rawRel) ? rawRel[0] : rawRel) as
          | Record<string, unknown>
          | undefined
          | null;
        if (!groupObj) continue;
        const id = String(groupObj.id ?? row.group_id ?? '').trim();
        const slug = String(groupObj.slug ?? '').trim();
        const name = String(groupObj.name ?? '').trim();
        if (!id || !slug || !name || seenIds.has(id)) continue;
        seenIds.add(id);
        const sortNum = Number(groupObj.sort_order);
        parsed.push({
          id,
          slug,
          name,
          icon: String(groupObj.icon ?? '').trim().toLowerCase(),
          sortOrder: Number.isFinite(sortNum) ? sortNum : 999,
        });
      }
      if (parsed.length > 0 || data.length === 0) {
        parsed.sort((a, b) =>
          a.sortOrder !== b.sortOrder
            ? a.sortOrder - b.sortOrder
            : a.name.localeCompare(b.name)
        );
        return parsed.map(({ sortOrder: _sortOrder, ...rest }) => rest);
      }
    }

    // Two-step fallback if foreign-key relationship join isn't in schema cache
    const { data: memberRows, error: memberError } = await supabase
      .from('group_members')
      .select('group_id')
      .eq('user_id', targetUserId);

    if (memberError || !Array.isArray(memberRows) || memberRows.length === 0) {
      return [];
    }

    const groupIds = Array.from(
      new Set(
        memberRows
          .map((r: Record<string, unknown>) => String(r.group_id ?? '').trim())
          .filter(Boolean)
      )
    );
    if (groupIds.length === 0) return [];

    const { data: groupRows, error: groupError } = await supabase
      .from('interest_groups')
      .select('id, slug, name, icon, sort_order')
      .in('id', groupIds);

    if (groupError || !Array.isArray(groupRows)) {
      return [];
    }

    const fallbackList = groupRows
      .map((row: Record<string, unknown>) => ({
        id: String(row.id ?? '').trim(),
        slug: String(row.slug ?? '').trim(),
        name: String(row.name ?? '').trim(),
        icon: String(row.icon ?? '').trim().toLowerCase(),
        sortOrder: Number.isFinite(Number(row.sort_order))
          ? Number(row.sort_order)
          : 999,
      }))
      .filter((g) => Boolean(g.id && g.slug && g.name));

    fallbackList.sort((a, b) =>
      a.sortOrder !== b.sortOrder
        ? a.sortOrder - b.sortOrder
        : a.name.localeCompare(b.name)
    );

    return fallbackList.map(({ sortOrder: _sortOrder, ...rest }) => rest);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load joined groups.';
    throw new Error(message);
  }
}

export async function deleteAllMyGroupData(): Promise<void> {
  const userId = await getSignedInUserId();

  try {
    // 1. Collect photo paths used by this user's group posts before deleting rows
    const { data: postRows, error: fetchError } = await supabase
      .from('group_posts')
      .select('id, photo_path')
      .eq('author_id', userId);

    if (fetchError) {
      throw new Error(fetchError.message || 'Could not find your group posts.');
    }

    const userFolderPrefix = `${userId}/`;
    const photoPathsToDelete = Array.from(
      new Set(
        (postRows || [])
          .map((row: Record<string, unknown>) =>
            typeof row.photo_path === 'string'
              ? row.photo_path.trim().replace(/^\/+/, '')
              : ''
          )
          .filter((p) => p.length > 0 && p.startsWith(userFolderPrefix))
      )
    );

    // 2. Delete all of the user's group comments
    const { error: commentsError } = await supabase
      .from('group_comments')
      .delete()
      .eq('author_id', userId);

    if (commentsError) {
      throw new Error(commentsError.message || 'Could not delete your group comments.');
    }

    // 3. Delete all of the user's group posts
    const { error: postsError } = await supabase
      .from('group_posts')
      .delete()
      .eq('author_id', userId);

    if (postsError) {
      throw new Error(postsError.message || 'Could not delete your group posts.');
    }

    // 4. Delete files in 'posts' under user's folder that were used by group posts
    if (photoPathsToDelete.length > 0) {
      for (let i = 0; i < photoPathsToDelete.length; i += 100) {
        const chunk = photoPathsToDelete.slice(i, i + 100);
        try {
          await supabase.storage.from('posts').remove(chunk);
        } catch {
          // Non-fatal if storage objects were already cleaned up
        }
      }
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : 'Could not delete your group posts and comments right now.';
    throw new Error(message);
  }
}
