import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type PhotoOfTheDaySource = 'editor' | 'auto';

export interface FeaturedPhoto {
  postId: string;
  authorId: string;
  username: string;
  avatarUrl: string;
  speciesName: string;
  scientificName: string;
  category: string;
  caption: string;
  photoUrl: string;
  placeLabel: string;
  featureDate: string;
  editorNote: string;
  source?: PhotoOfTheDaySource;
  likes: number;
}

export const PHOTO_ARCHIVE_PAGE_SIZE = 20;

function ensureSupabaseConfigured() {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Please check your environment variables.');
  }
}

export function resolveFeaturedPhotoUrl(rawUrl?: string | null): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean) || clean.startsWith('data:') || clean.startsWith('blob:')) {
    return clean;
  }
  const normalizedPath = clean.replace(/^\/+/, '');
  const { data } = supabase.storage.from('posts').getPublicUrl(normalizedPath);
  return data?.publicUrl || '';
}

function resolveAvatarUrl(rawUrl?: string | null): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean) || clean.startsWith('data:') || clean.startsWith('blob:')) {
    return clean;
  }
  const normalizedPath = clean.replace(/^\/+/, '');
  const { data } = supabase.storage.from('avatars').getPublicUrl(normalizedPath);
  return data?.publicUrl || '';
}

function normalizeFeaturedPhotoRow(row: any): FeaturedPhoto | null {
  if (!row || typeof row !== 'object') return null;
  const postId = String(row.post_id ?? '').trim();
  const featureDate = String(row.feature_date ?? '').trim();
  if (!postId && !row.photo_url) return null;

  const rawSource = String(row.source ?? '').trim().toLowerCase();
  const source: PhotoOfTheDaySource | undefined =
    rawSource === 'editor' ? 'editor' : rawSource === 'auto' ? 'auto' : undefined;

  return {
    postId,
    authorId: String(row.author_id ?? '').trim(),
    username: String(row.username ?? '').trim() || 'Explorer',
    avatarUrl: resolveAvatarUrl(row.avatar_url),
    speciesName: String(row.species_name ?? '').trim() || 'Wildlife sighting',
    scientificName: String(row.scientific_name ?? '').trim(),
    category: String(row.category ?? '').trim(),
    caption: String(row.caption ?? '').trim(),
    photoUrl: resolveFeaturedPhotoUrl(row.photo_url),
    placeLabel: String(row.place_label ?? '').trim(),
    featureDate,
    editorNote: String(row.editor_note ?? '').trim(),
    source,
    likes: Math.max(0, Number(row.likes ?? 0) || 0),
  };
}

export function formatFeaturedDate(rawDate?: string | null): string {
  const clean = (rawDate || '').trim();
  if (!clean) return '';
  try {
    const parsed = new Date(`${clean.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return clean;
    return parsed.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return clean;
  }
}

export async function fetchPhotoOfTheDay(pDate?: string): Promise<FeaturedPhoto | null> {
  ensureSupabaseConfigured();
  try {
    const cleanDate = (pDate || '').trim();
    const { data, error } = cleanDate
      ? await supabase.rpc('photo_of_the_day', { p_date: cleanDate })
      : await supabase.rpc('photo_of_the_day');

    if (error) {
      throw new Error(error.message || 'Could not load Photo of the Day.');
    }

    const row = Array.isArray(data) ? data[0] : data;
    return normalizeFeaturedPhotoRow(row);
  } catch (err: any) {
    console.error('Error fetching Photo of the Day:', err);
    throw new Error(err?.message || 'Could not load Photo of the Day.');
  }
}

export async function fetchPhotoArchive(
  limit = PHOTO_ARCHIVE_PAGE_SIZE,
  offset = 0
): Promise<FeaturedPhoto[]> {
  ensureSupabaseConfigured();
  try {
    const { data, error } = await supabase.rpc('photo_archive', {
      p_limit: limit,
      p_offset: offset,
    });

    if (error) {
      throw new Error(error.message || 'Could not load past featured photos.');
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    return rows
      .map((row) => normalizeFeaturedPhotoRow(row))
      .filter((item): item is FeaturedPhoto => item !== null);
  } catch (err: any) {
    console.error('Error fetching Photo of the Day archive:', err);
    throw new Error(err?.message || 'Could not load past featured photos.');
  }
}

export async function fetchHasLikedFeaturedPhoto(postId: string): Promise<boolean> {
  ensureSupabaseConfigured();
  if (!postId) return false;
  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user?.id) {
      return false;
    }

    const { data, error } = await supabase
      .from('post_likes')
      .select('post_id')
      .eq('post_id', postId)
      .eq('user_id', userData.user.id)
      .maybeSingle();

    if (error) {
      console.warn('Could not check post_likes status:', error);
      return false;
    }

    return Boolean(data);
  } catch (err) {
    console.warn('Error checking post like status:', err);
    return false;
  }
}

export async function toggleFeaturedPhotoLike(
  postId: string,
  currentlyLiked: boolean
): Promise<boolean> {
  ensureSupabaseConfigured();
  if (!postId) {
    throw new Error('Missing photo post id.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to like photos.');
    }

    if (currentlyLiked) {
      const { error } = await supabase
        .from('post_likes')
        .delete()
        .eq('post_id', postId)
        .eq('user_id', userId);

      if (error) {
        throw new Error(error.message || 'Could not remove like.');
      }
      return false;
    } else {
      const { error } = await supabase
        .from('post_likes')
        .insert([{ post_id: postId, user_id: userId }]);

      if (error) {
        if (String(error.code || '') === '23505') {
          return true;
        }
        throw new Error(error.message || 'Could not like this photo.');
      }
      return true;
    }
  } catch (err: any) {
    console.error('Error updating post_likes:', err);
    throw err instanceof Error ? err : new Error('Could not update like.');
  }
}

export const PHOTO_NOMINATION_CONFIRM_TEXT =
  'Your photo may be shown on the Home page and in the Photo of the Day archive for everyone. You keep all rights. You can withdraw any time before it is chosen.';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isPostUnder30Days(createdAt?: string | null): boolean {
  if (!createdAt) return false;
  const parsed = new Date(createdAt).getTime();
  if (!Number.isFinite(parsed)) return false;
  return Date.now() - parsed < THIRTY_DAYS_MS;
}

export function isPostEligibleForContest(params: {
  isOwnPost: boolean;
  visibility?: string | null;
  photoUrl?: string | null;
  photoPath?: string | null;
  createdAt?: string | null;
}): boolean {
  if (!params.isOwnPost) return false;
  if (params.visibility !== 'public') return false;
  const hasPhoto = Boolean((params.photoUrl || '').trim() || (params.photoPath || '').trim());
  if (!hasPhoto) return false;
  return isPostUnder30Days(params.createdAt);
}

export interface MyPhotoEntry {
  postId: string;
  speciesName: string;
  scientificName: string;
  photoUrl: string;
  placeLabel: string;
  createdAt: string;
  featureDate: string | null;
}

export async function fetchMyNominatedPostIds(): Promise<Set<string>> {
  if (!isSupabaseConfigured) return new Set();
  try {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user?.id) return new Set();

    const { data, error } = await supabase
      .from('photo_nominations')
      .select('post_id');

    if (error) {
      console.warn('Could not load photo_nominations:', error);
      return new Set();
    }

    const ids = new Set<string>();
    for (const row of data || []) {
      const id = String((row as any)?.post_id || '').trim();
      if (id) ids.add(id);
    }
    return ids;
  } catch (err) {
    console.warn('Error loading photo_nominations:', err);
    return new Set();
  }
}

export async function fetchFeaturedDatesForPosts(
  postIds: string[]
): Promise<Record<string, string>> {
  if (!isSupabaseConfigured || !postIds || postIds.length === 0) return {};
  const uniqueIds = Array.from(new Set(postIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  try {
    const todayIso = getTodayLocalIsoDate();
    const { data, error } = await supabase
      .from('featured_photos')
      .select('post_id, feature_date')
      .in('post_id', uniqueIds)
      .lte('feature_date', todayIso);

    if (error) {
      console.warn('Could not load featured_photos:', error);
      return {};
    }

    const map: Record<string, string> = {};
    for (const row of data || []) {
      const postId = String((row as any)?.post_id || '').trim();
      const featureDate = String((row as any)?.feature_date || '').trim();
      if (postId && featureDate) {
        if (!map[postId] || featureDate > map[postId]) {
          map[postId] = featureDate;
        }
      }
    }
    return map;
  } catch (err) {
    console.warn('Error loading featured_photos:', err);
    return {};
  }
}

export async function nominatePost(postId: string): Promise<void> {
  ensureSupabaseConfigured();
  if (!postId) {
    throw new Error('Missing post id.');
  }

  try {
    const { error } = await supabase.rpc('nominate_post', {
      p_post: postId,
    });

    if (error) {
      throw new Error(error.message || 'Could not enter this photo.');
    }
  } catch (err: any) {
    console.error('Error calling nominate_post:', err);
    throw err instanceof Error ? err : new Error(err?.message || 'Could not enter this photo.');
  }
}

export async function withdrawNomination(postId: string): Promise<void> {
  ensureSupabaseConfigured();
  if (!postId) {
    throw new Error('Missing post id.');
  }

  try {
    const { error } = await supabase.rpc('withdraw_nomination', {
      p_post: postId,
    });

    if (error) {
      throw new Error(error.message || 'Could not withdraw this entry.');
    }
  } catch (err: any) {
    console.error('Error calling withdraw_nomination:', err);
    throw err instanceof Error ? err : new Error(err?.message || 'Could not withdraw this entry.');
  }
}

export async function fetchMyPhotoEntries(): Promise<MyPhotoEntry[]> {
  ensureSupabaseConfigured();
  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user?.id) {
      return [];
    }

    const { data: nominations, error: nomErr } = await supabase
      .from('photo_nominations')
      .select('post_id');

    if (nomErr) {
      throw new Error(nomErr.message || 'Could not load your entered photos.');
    }

    const postIds = Array.from(
      new Set(
        (nominations || [])
          .map((row: any) => String(row?.post_id || '').trim())
          .filter(Boolean)
      )
    );

    if (postIds.length === 0) {
      return [];
    }

    const [postsRes, featuredMap] = await Promise.all([
      supabase.from('community_posts').select('*').in('id', postIds),
      fetchFeaturedDatesForPosts(postIds),
    ]);

    if (postsRes.error) {
      throw new Error(postsRes.error.message || 'Could not load post details.');
    }

    const postById = new Map<string, any>();
    for (const row of postsRes.data || []) {
      const id = String((row as any)?.id || '').trim();
      if (id) postById.set(id, row);
    }

    const entries: MyPhotoEntry[] = postIds.map((postId) => {
      const row = postById.get(postId);
      const rawPhoto = String(row?.photo_url || row?.photo_path || '').trim();
      return {
        postId,
        speciesName: String(row?.species_name || row?.species || 'Wildlife photo').trim(),
        scientificName: String(row?.scientific_name || '').trim(),
        photoUrl: resolveFeaturedPhotoUrl(rawPhoto),
        placeLabel: String(row?.place_label || '').trim(),
        createdAt: String(row?.created_at || '').trim(),
        featureDate: featuredMap[postId] || null,
      };
    });

    entries.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });

    return entries;
  } catch (err: any) {
    console.error('Error fetching my photo entries:', err);
    throw err instanceof Error ? err : new Error(err?.message || 'Could not load your entries.');
  }
}

