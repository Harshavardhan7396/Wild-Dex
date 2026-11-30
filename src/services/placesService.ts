import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type WildPlaceType =
  | 'forest'
  | 'tiger_reserve'
  | 'national_park'
  | 'wildlife_sanctuary'
  | 'bird_sanctuary'
  | 'lake'
  | 'other'
  | string;

export interface WildPlace {
  id: string;
  slug: string;
  name: string;
  placeType: WildPlaceType;
  state: string;
  district: string;
  summary: string;
  overview: string;
  howToReach: string;
  bestTime: string;
  entryInfo: string;
  thingsToDo: string[];
  rules: string[];
  safetyTips: string[];
  whatToCarry: string[];
  stayInfo: string;
  officialUrl: string;
  bookingUrl: string;
  wikiTitle: string;
  photoUrl: string;
  lat: number | null;
  lng: number | null;
  radiusKm: number | null;
  verified: boolean;
  verifiedOn: string | null;
  sourceNotes: string;
  published: boolean;
  sortOrder: number;
}

export interface WikipediaPlaceSummary {
  title: string;
  extract: string;
  thumbnailUrl: string;
  originalImageUrl: string;
  pageUrl: string;
}

export interface PlaceFilterChip {
  key: string;
  label: string;
}

export interface NearbyPlaceSpeciesItem {
  taxonId: number;
  commonName: string;
  scientificName: string;
  photoUrl: string;
  observationsCount: number;
  iconicTaxonName: string;
}

const WILD_PLACES_COLUMNS =
  'id, slug, name, place_type, state, district, summary, overview, how_to_reach, best_time, entry_info, things_to_do, rules, safety_tips, what_to_carry, stay_info, official_url, booking_url, wiki_title, photo_url, lat, lng, radius_km, verified, verified_on, source_notes, published, sort_order';

const PLACE_TYPE_ORDER: string[] = [
  'tiger_reserve',
  'national_park',
  'wildlife_sanctuary',
  'bird_sanctuary',
  'forest',
  'lake',
  'other',
];

const PLACE_TYPE_LABELS: Record<string, string> = {
  forest: 'Forest',
  tiger_reserve: 'Tiger reserve',
  national_park: 'National park',
  wildlife_sanctuary: 'Wildlife sanctuary',
  bird_sanctuary: 'Bird sanctuary',
  lake: 'Lake',
  other: 'Other',
};

const wikiCache = new Map<string, WikipediaPlaceSummary | null>();
const wikiInflight = new Map<string, Promise<WikipediaPlaceSummary | null>>();

export function getPlaceTypeLabel(placeType?: string | null): string {
  const key = (placeType || '').trim().toLowerCase();
  if (!key) return 'Other';
  if (PLACE_TYPE_LABELS[key]) return PLACE_TYPE_LABELS[key];
  return key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatVerifiedDate(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return trimmed;
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return trimmed;
  }
}

export function toSafeExternalUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function normalizeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
      .filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
          .filter(Boolean);
      }
    } catch {
      // Plain text fallback
    }
    return [trimmed];
  }
  return [];
}

function parseOptionalNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function mapWildPlaceRow(row: Record<string, unknown>): WildPlace {
  const sortNum = Number(row.sort_order);
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? '').trim(),
    name: String(row.name ?? '').trim(),
    placeType: String(row.place_type ?? 'other').trim().toLowerCase() || 'other',
    state: String(row.state ?? '').trim(),
    district: String(row.district ?? '').trim(),
    summary: String(row.summary ?? '').trim(),
    overview: String(row.overview ?? '').trim(),
    howToReach: String(row.how_to_reach ?? '').trim(),
    bestTime: String(row.best_time ?? '').trim(),
    entryInfo: String(row.entry_info ?? '').trim(),
    thingsToDo: normalizeStringArray(row.things_to_do),
    rules: normalizeStringArray(row.rules),
    safetyTips: normalizeStringArray(row.safety_tips),
    whatToCarry: normalizeStringArray(row.what_to_carry),
    stayInfo: String(row.stay_info ?? '').trim(),
    officialUrl: toSafeExternalUrl(String(row.official_url ?? '')),
    bookingUrl: toSafeExternalUrl(String(row.booking_url ?? '')),
    wikiTitle: String(row.wiki_title ?? '').trim(),
    photoUrl: toSafeExternalUrl(String(row.photo_url ?? '')),
    lat: parseOptionalNumber(row.lat),
    lng: parseOptionalNumber(row.lng),
    radiusKm: parseOptionalNumber(row.radius_km),
    verified: Boolean(row.verified),
    verifiedOn: row.verified_on ? String(row.verified_on).trim() : null,
    sourceNotes: String(row.source_notes ?? '').trim(),
    published: row.published !== false,
    sortOrder: Number.isFinite(sortNum) ? sortNum : 9999,
  };
}

export function buildPlaceTypeChips(places: WildPlace[]): PlaceFilterChip[] {
  const present = new Set<string>();
  for (const p of places) {
    const t = p.placeType.trim().toLowerCase();
    if (t) present.add(t);
  }
  const ordered = Array.from(present).sort((a, b) => {
    const ia = PLACE_TYPE_ORDER.indexOf(a);
    const ib = PLACE_TYPE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
  return ordered.map((key) => ({
    key,
    label: getPlaceTypeLabel(key),
  }));
}

export function buildPlaceStateChips(places: WildPlace[]): PlaceFilterChip[] {
  const present = new Set<string>();
  for (const p of places) {
    const s = p.state.trim();
    if (s) present.add(s);
  }
  return Array.from(present)
    .sort((a, b) => a.localeCompare(b))
    .map((state) => ({ key: state, label: state }));
}

export async function fetchWildPlaces(): Promise<WildPlace[]> {
  if (!isSupabaseConfigured) {
    throw new Error('Forest Guide database is not configured yet.');
  }

  try {
    const { data, error } = await supabase
      .from('wild_places')
      .select(WILD_PLACES_COLUMNS)
      .eq('published', true)
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true });

    if (error) {
      throw new Error(error.message || 'Could not load Forest Guide places.');
    }

    return ((data || []) as Record<string, unknown>[]).map(mapWildPlaceRow);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not load Forest Guide places right now.');
  }
}

export async function fetchWildPlaceBySlug(slug: string): Promise<WildPlace | null> {
  const cleanSlug = decodeURIComponent(slug || '').trim();
  if (!cleanSlug) return null;

  if (!isSupabaseConfigured) {
    throw new Error('Forest Guide database is not configured yet.');
  }

  try {
    const { data, error } = await supabase
      .from('wild_places')
      .select(WILD_PLACES_COLUMNS)
      .eq('slug', cleanSlug)
      .eq('published', true)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || 'Could not load this place.');
    }

    if (!data) return null;
    return mapWildPlaceRow(data as Record<string, unknown>);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not load this place right now.');
  }
}

export async function fetchWikipediaPlaceSummary(
  wikiTitle?: string | null
): Promise<WikipediaPlaceSummary | null> {
  const cleanTitle = (wikiTitle || '').trim();
  if (!cleanTitle) return null;

  const cacheKey = cleanTitle.toLowerCase();
  if (wikiCache.has(cacheKey)) {
    return wikiCache.get(cacheKey) ?? null;
  }
  if (wikiInflight.has(cacheKey)) {
    return wikiInflight.get(cacheKey)!;
  }

  const normalizedSlug = cleanTitle.replace(/\s+/g, '_');
  const promise = (async (): Promise<WikipediaPlaceSummary | null> => {
    try {
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(normalizedSlug)}`
      );
      if (!res.ok) {
        wikiCache.set(cacheKey, null);
        return null;
      }
      const data = await res.json();
      if (!data || data.type === 'https://mediawiki.org/wiki/HyperSwitch/errors/not_found') {
        wikiCache.set(cacheKey, null);
        return null;
      }

      const summary: WikipediaPlaceSummary = {
        title: String(data.title || cleanTitle).trim(),
        extract: String(data.extract || '').trim(),
        thumbnailUrl: toSafeExternalUrl(data?.thumbnail?.source || ''),
        originalImageUrl: toSafeExternalUrl(
          data?.originalimage?.source || data?.thumbnail?.source || ''
        ),
        pageUrl:
          toSafeExternalUrl(data?.content_urls?.desktop?.page || '') ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(normalizedSlug)}`,
      };
      wikiCache.set(cacheKey, summary);
      return summary;
    } catch {
      wikiCache.set(cacheKey, null);
      return null;
    } finally {
      wikiInflight.delete(cacheKey);
    }
  })();

  wikiInflight.set(cacheKey, promise);
  return promise;
}

export async function fetchNearbyPlaceSpecies(params: {
  lat: number;
  lng: number;
  radiusKm?: number | null;
  signal?: AbortSignal;
}): Promise<NearbyPlaceSpeciesItem[]> {
  const { lat, lng, radiusKm, signal } = params;
  const radius = Math.min(100, Math.max(5, Math.round(radiusKm || 25)));
  const url = `https://api.inaturalist.org/v1/observations/species_counts?lat=${encodeURIComponent(
    String(lat)
  )}&lng=${encodeURIComponent(String(lng))}&radius=${radius}&per_page=12&locale=en`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      throw new Error(`Could not load nearby species (${res.status}).`);
    }
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    return results
      .map((entry: any) => {
        const taxon = entry?.taxon;
        if (!taxon?.id) return null;
        return {
          taxonId: Number(taxon.id),
          commonName:
            String(taxon.preferred_common_name || taxon.name || 'Wild species').trim(),
          scientificName: String(taxon.name || '').trim(),
          photoUrl: toSafeExternalUrl(
            taxon.default_photo?.medium_url || taxon.default_photo?.square_url || ''
          ),
          observationsCount: Number(entry?.count ?? taxon.observations_count ?? 0),
          iconicTaxonName: String(taxon.iconic_taxon_name || '').trim(),
        } satisfies NearbyPlaceSpeciesItem;
      })
      .filter((item: NearbyPlaceSpeciesItem | null): item is NearbyPlaceSpeciesItem => Boolean(item));
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new Error(err?.message || 'Could not load species sightings nearby.');
  }
}
