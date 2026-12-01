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

export type SpeciesConservationBadge = 'In Danger' | 'At Risk' | 'Common';

export interface NearbyPlaceSpeciesItem {
  taxonId: number;
  commonName: string;
  scientificName: string;
  photoUrl: string;
  observationsCount: number;
  iconicTaxonName: string;
  conservationLabel: SpeciesConservationBadge | null;
}

export interface PlaceSpeciesQueryResult {
  items: NearbyPlaceSpeciesItem[];
  totalResults: number;
  currentPage: number;
  hasMore: boolean;
}

export interface PlaceChecklistItem {
  id?: string;
  userId: string;
  placeId: string;
  taxonId: number;
  commonName: string;
  scientificName: string;
  seenOn: string | null;
}

export interface InatGroupOption {
  value: string;
  label: string;
}

export const INAT_GROUP_OPTIONS: InatGroupOption[] = [
  { value: 'all', label: 'All' },
  { value: 'Mammalia', label: 'Mammals' },
  { value: 'Aves', label: 'Birds' },
  { value: 'Reptilia', label: 'Reptiles' },
  { value: 'Amphibia', label: 'Amphibians' },
  { value: 'Insecta', label: 'Insects' },
  { value: 'Plantae', label: 'Plants' },
  { value: 'Fungi', label: 'Fungi' },
];

export const MONTH_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Any month' },
  { value: '1', label: 'January' },
  { value: '2', label: 'February' },
  { value: '3', label: 'March' },
  { value: '4', label: 'April' },
  { value: '5', label: 'May' },
  { value: '6', label: 'June' },
  { value: '7', label: 'July' },
  { value: '8', label: 'August' },
  { value: '9', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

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

  let rawTitle = cleanTitle;
  if (/^https?:\/\//i.test(rawTitle)) {
    try {
      const parsedUrl = new URL(rawTitle);
      const wikiParts = parsedUrl.pathname.split('/wiki/');
      if (wikiParts[1]) {
        rawTitle = decodeURIComponent(wikiParts[1]);
      }
    } catch {
      // Fall back to raw title string
    }
  }

  const normalizedSlug = rawTitle.replace(/\s+/g, '_');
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

const placeSpeciesCache = new Map<string, PlaceSpeciesQueryResult>();

function mapConservationBadge(conservationStatus: any): SpeciesConservationBadge | null {
  if (!conservationStatus || typeof conservationStatus !== 'object') return null;

  const rawCode = String(conservationStatus.status || '').trim().toUpperCase();
  const rawName = String(conservationStatus.status_name || '').trim().toLowerCase();
  const iucnNum = Number(conservationStatus.iucn);

  if (
    rawCode === 'CR' ||
    rawCode === 'EN' ||
    rawCode === 'EW' ||
    rawCode === 'EX' ||
    rawName.includes('critically') ||
    rawName.includes('endangered') ||
    (Number.isFinite(iucnNum) && iucnNum >= 40)
  ) {
    return 'In Danger';
  }

  if (
    rawCode === 'VU' ||
    rawCode === 'NT' ||
    rawName.includes('vulnerable') ||
    rawName.includes('near threatened') ||
    rawName.includes('near_threatened') ||
    rawName.includes('threatened') ||
    (Number.isFinite(iucnNum) && (iucnNum === 20 || iucnNum === 30))
  ) {
    return 'At Risk';
  }

  if (
    rawCode === 'LC' ||
    rawName.includes('least concern') ||
    rawName.includes('least_concern') ||
    (Number.isFinite(iucnNum) && iucnNum === 10)
  ) {
    return 'Common';
  }

  return null;
}

export function getPlaceSpeciesCacheKey(params: {
  placeId: string;
  group: string;
  month: string;
}): string {
  return `${params.placeId}::${params.group || 'all'}::${params.month || 'any'}`;
}

export function getCachedPlaceSpecies(params: {
  placeId: string;
  group: string;
  month: string;
}): PlaceSpeciesQueryResult | null {
  return placeSpeciesCache.get(getPlaceSpeciesCacheKey(params)) ?? null;
}

export async function fetchPlaceSpeciesCounts(params: {
  placeId: string;
  lat: number;
  lng: number;
  radiusKm?: number | null;
  group?: string;
  month?: string;
  page?: number;
  signal?: AbortSignal;
}): Promise<PlaceSpeciesQueryResult> {
  const {
    placeId,
    lat,
    lng,
    radiusKm,
    group = 'all',
    month = '',
    page = 1,
    signal,
  } = params;

  const cacheKey = getPlaceSpeciesCacheKey({ placeId, group, month });
  const existingCached = placeSpeciesCache.get(cacheKey);
  if (page <= 1 && existingCached) {
    return existingCached;
  }

  const radius =
    radiusKm && Number.isFinite(radiusKm) && radiusKm > 0
      ? Math.min(200, Math.max(1, Math.round(radiusKm)))
      : 25;

  const searchParams = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    radius: String(radius),
    quality_grade: 'research',
    locale: 'en',
    per_page: '60',
  });

  if (group && group !== 'all') {
    searchParams.set('iconic_taxa', group);
  }
  if (month) {
    searchParams.set('month', month);
  }
  if (page > 1) {
    searchParams.set('page', String(page));
  }

  const url = `https://api.inaturalist.org/v1/observations/species_counts?${searchParams.toString()}`;

  const requestController = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    requestController.abort();
  };

  if (signal) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, 10_000);

  try {
    const res = await fetch(url, { signal: requestController.signal });
    if (!res.ok) {
      throw new Error(`Could not load species sightings (${res.status}).`);
    }

    const data = await res.json();
    const totalResults = Number(data?.total_results ?? 0);
    const results = Array.isArray(data?.results) ? data.results : [];

    const mappedBatch: NearbyPlaceSpeciesItem[] = results
      .map((entry: any) => {
        const taxon = entry?.taxon;
        const taxonId = Number(taxon?.id);
        if (!Number.isFinite(taxonId) || taxonId <= 0) return null;

        const scientificName = String(taxon?.name || '').trim();
        const preferredCommon = String(taxon?.preferred_common_name || '').trim();
        const commonName = preferredCommon || scientificName || 'Wild species';

        return {
          taxonId,
          commonName,
          scientificName,
          photoUrl: toSafeExternalUrl(taxon?.default_photo?.square_url || ''),
          observationsCount: Math.max(0, Number(entry?.count ?? taxon?.observations_count ?? 0)),
          iconicTaxonName: String(taxon?.iconic_taxon_name || '').trim(),
          conservationLabel: mapConservationBadge(taxon?.conservation_status),
        } satisfies NearbyPlaceSpeciesItem;
      })
      .filter((item: NearbyPlaceSpeciesItem | null): item is NearbyPlaceSpeciesItem => Boolean(item));

    let combinedItems: NearbyPlaceSpeciesItem[] = mappedBatch;
    if (page > 1 && existingCached) {
      const seenIds = new Set(existingCached.items.map((i) => i.taxonId));
      const uniqueNew = mappedBatch.filter((i) => !seenIds.has(i.taxonId));
      combinedItems = [...existingCached.items, ...uniqueNew];
    }

    const hasMore =
      mappedBatch.length > 0 &&
      (totalResults > 0 ? combinedItems.length < totalResults && page * 60 < totalResults : mappedBatch.length >= 60);

    const result: PlaceSpeciesQueryResult = {
      items: combinedItems,
      totalResults: Math.max(totalResults, combinedItems.length),
      currentPage: page,
      hasMore,
    };

    placeSpeciesCache.set(cacheKey, result);
    return result;
  } catch (err: any) {
    if (timedOut) {
      throw new Error('Request timed out after 10 seconds. Please try again.');
    }
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new Error(err?.message || 'Could not load species sightings right now.');
  } finally {
    window.clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onCallerAbort);
    }
  }
}

export async function fetchPlaceChecklist(placeId: string): Promise<PlaceChecklistItem[]> {
  if (!isSupabaseConfigured || !placeId) return [];

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData?.user?.id) {
      return [];
    }
    const userId = userData.user.id;

    const { data, error } = await supabase
      .from('place_checklist')
      .select('id, user_id, place_id, taxon_id, common_name, scientific_name, seen_on')
      .eq('user_id', userId)
      .eq('place_id', placeId);

    if (error) {
      throw new Error(error.message || 'Could not load your species list.');
    }

    return ((data || []) as any[])
      .map((row) => ({
        id: row.id ? String(row.id) : undefined,
        userId: String(row.user_id || userId),
        placeId: String(row.place_id || placeId),
        taxonId: Number(row.taxon_id),
        commonName: String(row.common_name || '').trim(),
        scientificName: String(row.scientific_name || '').trim(),
        seenOn: row.seen_on ? String(row.seen_on).slice(0, 10) : null,
      }))
      .filter((item) => Number.isFinite(item.taxonId) && item.taxonId > 0);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not load your species list.');
  }
}

export async function addPlaceChecklistItem(params: {
  placeId: string;
  taxonId: number;
  commonName: string;
  scientificName: string;
  seenOn?: string | null;
}): Promise<PlaceChecklistItem> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to save species to your list.');
    }

    const payload: Record<string, unknown> = {
      user_id: userId,
      place_id: params.placeId,
      taxon_id: params.taxonId,
      common_name: params.commonName,
      scientific_name: params.scientificName,
    };
    if (params.seenOn !== undefined) {
      payload.seen_on = params.seenOn;
    }

    const { data, error } = await supabase
      .from('place_checklist')
      .insert([payload])
      .select('id, user_id, place_id, taxon_id, common_name, scientific_name, seen_on')
      .single();

    if (error) {
      throw new Error(error.message || 'Could not save to your list.');
    }

    return {
      id: data?.id ? String(data.id) : undefined,
      userId: String(data?.user_id || userId),
      placeId: String(data?.place_id || params.placeId),
      taxonId: Number(data?.taxon_id ?? params.taxonId),
      commonName: String(data?.common_name || params.commonName),
      scientificName: String(data?.scientific_name || params.scientificName),
      seenOn: data?.seen_on ? String(data.seen_on).slice(0, 10) : null,
    };
  } catch (err: any) {
    throw new Error(err?.message || 'Could not save to your list.');
  }
}

export async function removePlaceChecklistItem(params: {
  placeId: string;
  taxonId: number;
}): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to update your list.');
    }

    const { error } = await supabase
      .from('place_checklist')
      .delete()
      .eq('user_id', userId)
      .eq('place_id', params.placeId)
      .eq('taxon_id', params.taxonId);

    if (error) {
      throw new Error(error.message || 'Could not remove from your list.');
    }
  } catch (err: any) {
    throw new Error(err?.message || 'Could not remove from your list.');
  }
}

export async function updatePlaceChecklistSeenOn(params: {
  placeId: string;
  taxonId: number;
  commonName: string;
  scientificName: string;
  seenOn: string | null;
  existsInChecklist: boolean;
}): Promise<PlaceChecklistItem> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to save sighting date.');
    }

    if (!params.existsInChecklist) {
      return await addPlaceChecklistItem({
        placeId: params.placeId,
        taxonId: params.taxonId,
        commonName: params.commonName,
        scientificName: params.scientificName,
        seenOn: params.seenOn,
      });
    }

    const { data, error } = await supabase
      .from('place_checklist')
      .update({ seen_on: params.seenOn })
      .eq('user_id', userId)
      .eq('place_id', params.placeId)
      .eq('taxon_id', params.taxonId)
      .select('id, user_id, place_id, taxon_id, common_name, scientific_name, seen_on')
      .single();

    if (error) {
      throw new Error(error.message || 'Could not update sighting date.');
    }

    return {
      id: data?.id ? String(data.id) : undefined,
      userId: String(data?.user_id || userId),
      placeId: String(data?.place_id || params.placeId),
      taxonId: Number(data?.taxon_id ?? params.taxonId),
      commonName: String(data?.common_name || params.commonName),
      scientificName: String(data?.scientific_name || params.scientificName),
      seenOn: data?.seen_on ? String(data.seen_on).slice(0, 10) : null,
    };
  } catch (err: any) {
    throw new Error(err?.message || 'Could not update sighting date.');
  }
}

export interface PackingItem {
  text: string;
  done: boolean;
}

export interface SavedTrip {
  id: string;
  userId: string;
  placeId: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  notes: string;
  packing: PackingItem[];
  createdAt: string;
}

export interface SavedTripPlaceSummary {
  id: string;
  slug: string;
  name: string;
  state: string;
  district: string;
  placeType: WildPlaceType;
  photoUrl: string;
  wikiTitle: string;
}

export interface SavedTripWithPlace extends SavedTrip {
  place: SavedTripPlaceSummary | null;
}

export const DEFAULT_PACKING_BASICS: string[] = [
  'Water',
  'ID and permit copies',
  'First aid kit',
  'Phone power bank',
  'Closed shoes',
  'Insect repellent',
];

const SAVED_TRIPS_COLUMNS =
  'id, user_id, place_id, title, start_date, end_date, notes, packing, created_at';

function normalizePackingItems(raw: unknown): PackingItem[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }

  return list
    .map((entry: any) => {
      if (typeof entry === 'string') {
        const text = entry.trim();
        return text ? { text, done: false } : null;
      }
      if (entry && typeof entry === 'object') {
        const text = String(entry.text ?? '').trim();
        if (!text) return null;
        return { text, done: Boolean(entry.done) };
      }
      return null;
    })
    .filter((item: PackingItem | null): item is PackingItem => Boolean(item));
}

function mapSavedTripRow(row: any): SavedTrip {
  return {
    id: String(row?.id ?? ''),
    userId: String(row?.user_id ?? ''),
    placeId: String(row?.place_id ?? ''),
    title: String(row?.title ?? '').trim(),
    startDate: row?.start_date ? String(row.start_date).slice(0, 10) : null,
    endDate: row?.end_date ? String(row.end_date).slice(0, 10) : null,
    notes: String(row?.notes ?? ''),
    packing: normalizePackingItems(row?.packing),
    createdAt: String(row?.created_at ?? ''),
  };
}

export function buildDefaultPackingList(whatToCarry: string[] = []): PackingItem[] {
  const seen = new Set<string>();
  const items: PackingItem[] = [];

  for (const raw of [...whatToCarry, ...DEFAULT_PACKING_BASICS]) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ text: clean, done: false });
  }

  return items;
}

export async function fetchSavedTripsForPlace(placeId: string): Promise<SavedTrip[]> {
  if (!isSupabaseConfigured || !placeId) return [];

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) return [];

    const { data, error } = await supabase
      .from('saved_trips')
      .select(SAVED_TRIPS_COLUMNS)
      .eq('user_id', userId)
      .eq('place_id', placeId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Could not load your trips.');
    }

    return ((data || []) as any[]).map(mapSavedTripRow).filter((t) => Boolean(t.id));
  } catch (err: any) {
    throw new Error(err?.message || 'Could not load your trips.');
  }
}

export async function fetchAllMySavedTrips(): Promise<SavedTripWithPlace[]> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) return [];

    const { data, error } = await supabase
      .from('saved_trips')
      .select(SAVED_TRIPS_COLUMNS)
      .eq('user_id', userId)
      .order('start_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Could not load your trips.');
    }

    const trips = ((data || []) as any[]).map(mapSavedTripRow).filter((t) => Boolean(t.id));
    if (trips.length === 0) return [];

    const placeIds = Array.from(new Set(trips.map((t) => t.placeId).filter(Boolean)));
    const placeMap = new Map<string, SavedTripPlaceSummary>();

    if (placeIds.length > 0) {
      const { data: placeRows, error: placeErr } = await supabase
        .from('wild_places')
        .select('id, slug, name, state, district, place_type, photo_url, wiki_title')
        .in('id', placeIds);

      if (!placeErr && Array.isArray(placeRows)) {
        for (const row of placeRows as any[]) {
          const id = String(row?.id ?? '');
          if (!id) continue;
          placeMap.set(id, {
            id,
            slug: String(row.slug ?? '').trim(),
            name: String(row.name ?? '').trim(),
            state: String(row.state ?? '').trim(),
            district: String(row.district ?? '').trim(),
            placeType: String(row.place_type ?? 'other').trim().toLowerCase() || 'other',
            photoUrl: toSafeExternalUrl(String(row.photo_url ?? '')),
            wikiTitle: String(row.wiki_title ?? '').trim(),
          });
        }
      }
    }

    return trips.map((trip) => ({
      ...trip,
      place: placeMap.get(trip.placeId) ?? null,
    }));
  } catch (err: any) {
    throw new Error(err?.message || 'Could not load your trips.');
  }
}

export async function createSavedTrip(params: {
  placeId: string;
  placeName: string;
  whatToCarry: string[];
}): Promise<SavedTrip> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to plan a trip.');
    }

    const defaultTitle = `Trip to ${params.placeName || 'park'}`.trim().slice(0, 80);
    const packing = buildDefaultPackingList(params.whatToCarry);

    const { data, error } = await supabase
      .from('saved_trips')
      .insert([
        {
          user_id: userId,
          place_id: params.placeId,
          title: defaultTitle,
          start_date: null,
          end_date: null,
          notes: '',
          packing,
        },
      ])
      .select(SAVED_TRIPS_COLUMNS)
      .single();

    if (error) {
      throw new Error(error.message || 'Could not create trip.');
    }

    return mapSavedTripRow(data);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not create trip.');
  }
}

export async function updateSavedTrip(params: {
  id: string;
  title?: string;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string;
  packing?: PackingItem[];
}): Promise<SavedTrip> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to update this trip.');
    }

    const updatePayload: Record<string, unknown> = {};
    if (params.title !== undefined) {
      const cleanTitle = params.title.trim().slice(0, 80);
      if (!cleanTitle) throw new Error('Trip title cannot be empty.');
      updatePayload.title = cleanTitle;
    }
    if (params.startDate !== undefined) {
      updatePayload.start_date = params.startDate || null;
    }
    if (params.endDate !== undefined) {
      updatePayload.end_date = params.endDate || null;
    }
    if (params.notes !== undefined) {
      updatePayload.notes = params.notes.slice(0, 1500);
    }
    if (params.packing !== undefined) {
      updatePayload.packing = params.packing;
    }

    const { data, error } = await supabase
      .from('saved_trips')
      .update(updatePayload)
      .eq('id', params.id)
      .eq('user_id', userId)
      .select(SAVED_TRIPS_COLUMNS)
      .single();

    if (error) {
      throw new Error(error.message || 'Could not save trip changes.');
    }

    return mapSavedTripRow(data);
  } catch (err: any) {
    throw new Error(err?.message || 'Could not save trip changes.');
  }
}

export async function deleteSavedTrip(tripId: string): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to delete this trip.');
    }

    const { error } = await supabase
      .from('saved_trips')
      .delete()
      .eq('id', tripId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(error.message || 'Could not delete trip.');
    }
  } catch (err: any) {
    throw new Error(err?.message || 'Could not delete trip.');
  }
}

export async function deleteAllMyTrips(): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Database is not configured.');
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    const userId = userData?.user?.id;
    if (userErr || !userId) {
      throw new Error('Please sign in to delete your trips.');
    }

    const { error } = await supabase
      .from('saved_trips')
      .delete()
      .eq('user_id', userId);

    if (error) {
      throw new Error(error.message || 'Could not delete your trips.');
    }
  } catch (err: any) {
    throw new Error(err?.message || 'Could not delete your trips.');
  }
}
