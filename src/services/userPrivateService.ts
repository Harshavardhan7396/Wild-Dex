import { supabase, isSupabaseConfigured } from '../lib/supabase';

export const CURRENT_TOUR_VERSION = 1;

const LOCAL_TOUR_VERSION_PREFIX = 'wilddex_tour_version_';
const PENDING_TOUR_VERSION_PREFIX = 'wilddex_tour_pending_';

export interface FavoriteSpeciesItem {
  id: number;
  commonName: string;
  scientificName: string;
  photoUrl?: string;
}

export interface UserPrivateData {
  userId: string;
  interests: string[];
  favoriteSpecies: FavoriteSpeciesItem[];
  onboardingDone: boolean;
  locationConsent: boolean;
  homeLat: number | null;
  homeLng: number | null;
  homeLabel: string;
  tourVersion: number;
}

export interface SaveUserPrivatePayload {
  interests: string[];
  favoriteSpecies: FavoriteSpeciesItem[];
  onboardingDone: boolean;
  locationConsent: boolean;
  homeLat: number | null;
  homeLng: number | null;
  homeLabel?: string;
  tourVersion?: number;
}

const USER_PRIVATE_COLUMNS =
  'user_id, interests, favorite_species, onboarding_done, location_consent, home_lat, home_lng, home_label, tour_version';

export function getLocalTourVersion(userId: string): number {
  if (!userId) return 0;
  try {
    const raw = localStorage.getItem(`${LOCAL_TOUR_VERSION_PREFIX}${userId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function setLocalTourVersion(userId: string, version: number): void {
  if (!userId) return;
  try {
    localStorage.setItem(`${LOCAL_TOUR_VERSION_PREFIX}${userId}`, String(version));
  } catch {}
}

export function getPendingTourVersion(userId: string): number {
  if (!userId) return 0;
  try {
    const raw = localStorage.getItem(`${PENDING_TOUR_VERSION_PREFIX}${userId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function setPendingTourVersion(userId: string, version: number): void {
  if (!userId) return;
  try {
    localStorage.setItem(`${PENDING_TOUR_VERSION_PREFIX}${userId}`, String(version));
  } catch {}
}

export function clearPendingTourVersion(userId: string): void {
  if (!userId) return;
  try {
    localStorage.removeItem(`${PENDING_TOUR_VERSION_PREFIX}${userId}`);
  } catch {}
}

export function roundCoordTo2Decimals(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.round(value * 100) / 100;
}

export function parseFavoriteSpeciesList(raw: unknown): FavoriteSpeciesItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): FavoriteSpeciesItem | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'number' ? obj.id : Number(obj.id);
      const commonName =
        typeof obj.commonName === 'string'
          ? obj.commonName
          : typeof obj.common_name === 'string'
          ? obj.common_name
          : typeof obj.name === 'string'
          ? obj.name
          : '';
      const scientificName =
        typeof obj.scientificName === 'string'
          ? obj.scientificName
          : typeof obj.scientific_name === 'string'
          ? obj.scientific_name
          : '';
      if (!commonName && !scientificName) return null;
      return {
        id: Number.isFinite(id) ? id : 0,
        commonName: commonName || scientificName,
        scientificName: scientificName || commonName,
        photoUrl:
          typeof obj.photoUrl === 'string'
            ? obj.photoUrl
            : typeof obj.photo_url === 'string'
            ? obj.photo_url
            : undefined,
      };
    })
    .filter((x): x is FavoriteSpeciesItem => x !== null);
}

/**
 * Fetches ONLY the currently signed-in user's user_private row.
 * Never requests any other user's row.
 */
export async function fetchMyUserPrivate(): Promise<UserPrivateData | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const { data: userRes, error: authErr } = await supabase.auth.getUser();
    const signedInUserId = userRes?.user?.id;
    if (authErr || !signedInUserId) {
      return null;
    }

    const { data, error } = await supabase
      .from('user_private')
      .select(USER_PRIVATE_COLUMNS)
      .eq('user_id', signedInUserId)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      console.warn('Error querying user_private table:', error);
      return null;
    }

    if (!data) {
      return {
        userId: signedInUserId,
        interests: [],
        favoriteSpecies: [],
        onboardingDone: false,
        locationConsent: false,
        homeLat: null,
        homeLng: null,
        homeLabel: '',
        tourVersion: 0,
      };
    }

    const locationConsent = Boolean(data.location_consent);
    const homeLat = locationConsent ? roundCoordTo2Decimals(data.home_lat) : null;
    const homeLng = locationConsent ? roundCoordTo2Decimals(data.home_lng) : null;
    const parsedTourVersion =
      typeof data.tour_version === 'number' && Number.isFinite(data.tour_version)
        ? data.tour_version
        : Number(data.tour_version) || 0;

    return {
      userId: data.user_id,
      interests: Array.isArray(data.interests)
        ? data.interests.filter((x: unknown): x is string => typeof x === 'string')
        : [],
      favoriteSpecies: parseFavoriteSpeciesList(data.favorite_species),
      onboardingDone: data.onboarding_done === true,
      locationConsent,
      homeLat,
      homeLng,
      homeLabel:
        locationConsent && typeof data.home_label === 'string' ? data.home_label.trim() : '',
      tourVersion: parsedTourVersion,
    };
  } catch (err) {
    console.error('Exception reading user_private:', err);
    return null;
  }
}

/**
 * Upserts ONLY the currently signed-in user's user_private row on user_id.
 * Rounds home_lat and home_lng to 2 decimals (~1 km).
 */
export async function upsertMyUserPrivate(
  payload: SaveUserPrivatePayload
): Promise<UserPrivateData> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured. Please check your environment settings.');
  }

  const { data: userRes, error: authErr } = await supabase.auth.getUser();
  if (authErr || !userRes?.user) {
    throw new Error('Please sign in to save your preferences.');
  }

  const signedInUserId = userRes.user.id;
  const roundedLat = payload.locationConsent ? roundCoordTo2Decimals(payload.homeLat) : null;
  const roundedLng = payload.locationConsent ? roundCoordTo2Decimals(payload.homeLng) : null;
  const cleanLabel = payload.locationConsent ? (payload.homeLabel || '').trim() : '';

  const row: Record<string, any> = {
    user_id: signedInUserId,
    interests: payload.interests,
    favorite_species: payload.favoriteSpecies,
    onboarding_done: payload.onboardingDone,
    location_consent: payload.locationConsent,
    home_lat: roundedLat,
    home_lng: roundedLng,
    home_label: cleanLabel,
  };

  if (typeof payload.tourVersion === 'number' && Number.isFinite(payload.tourVersion)) {
    row.tour_version = payload.tourVersion;
  }

  const { error } = await supabase
    .from('user_private')
    .upsert([row], { onConflict: 'user_id' });

  if (error) {
    console.error('Supabase upsert user_private error:', error);
    throw new Error(error.message || 'Could not save your preferences.');
  }

  const resolvedTourVersion =
    typeof payload.tourVersion === 'number' && Number.isFinite(payload.tourVersion)
      ? payload.tourVersion
      : getLocalTourVersion(signedInUserId);

  return {
    userId: signedInUserId,
    interests: payload.interests,
    favoriteSpecies: payload.favoriteSpecies,
    onboardingDone: payload.onboardingDone,
    locationConsent: payload.locationConsent,
    homeLat: roundedLat,
    homeLng: roundedLng,
    homeLabel: cleanLabel,
    tourVersion: resolvedTourVersion,
  };
}

/**
 * Save user_private.tour_version on finish or skip, keeping a localStorage copy
 * and queuing a silent retry if the network write fails.
 */
export async function saveUserTourVersion(
  userId: string,
  version: number = CURRENT_TOUR_VERSION
): Promise<boolean> {
  if (!userId) return false;
  setLocalTourVersion(userId, version);

  if (!isSupabaseConfigured) {
    setPendingTourVersion(userId, version);
    return false;
  }

  try {
    const { error } = await supabase
      .from('user_private')
      .upsert([{ user_id: userId, tour_version: version }], { onConflict: 'user_id' });

    if (error) {
      setPendingTourVersion(userId, version);
      return false;
    }

    clearPendingTourVersion(userId);
    return true;
  } catch {
    setPendingTourVersion(userId, version);
    return false;
  }
}

/**
 * Quietly retries saving tour_version if a previous save failed offline.
 */
export async function syncPendingTourVersionIfNeeded(
  userId: string,
  remoteTourVersion: number
): Promise<number> {
  if (!userId) return remoteTourVersion;

  if (remoteTourVersion >= CURRENT_TOUR_VERSION) {
    setLocalTourVersion(userId, remoteTourVersion);
    clearPendingTourVersion(userId);
    return remoteTourVersion;
  }

  const pendingVersion = getPendingTourVersion(userId);
  if (pendingVersion > remoteTourVersion && isSupabaseConfigured) {
    try {
      const { error } = await supabase
        .from('user_private')
        .upsert([{ user_id: userId, tour_version: pendingVersion }], {
          onConflict: 'user_id',
        });
      if (!error) {
        setLocalTourVersion(userId, pendingVersion);
        clearPendingTourVersion(userId);
        return pendingVersion;
      }
    } catch {}
    return pendingVersion;
  }

  return Math.max(remoteTourVersion, getLocalTourVersion(userId));
}

