import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { PlaceLeafletMap } from '../components/places/PlaceLeafletMap';
import {
  NearbyPlaceSpeciesItem,
  WildPlace,
  WikipediaPlaceSummary,
  fetchNearbyPlaceSpecies,
  fetchWikipediaPlaceSummary,
  fetchWildPlaceBySlug,
  formatVerifiedDate,
  getPlaceTypeLabel,
} from '../services/placesService';
import { ExploreSearchResult, searchSpecies } from '../services/speciesService';

type PlaceTabId = 'overview' | 'visit' | 'species' | 'trip';

interface TripCheckItem {
  id: string;
  text: string;
  done: boolean;
  custom?: boolean;
}

interface TripPlannerData {
  visitDate: string;
  notes: string;
  checklist: TripCheckItem[];
}

const PLACE_DISCLAIMER =
  'Rules, fees, timings and closures change. Always confirm with the official forest department before you travel. Never enter restricted or core areas without permission.';

export const PlaceDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { currentUser, loading: authLoading } = useAuth();

  const [place, setPlace] = useState<WildPlace | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wikiSummary, setWikiSummary] = useState<WikipediaPlaceSummary | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [activeTab, setActiveTab] = useState<PlaceTabId>('overview');
  const [toast, setToast] = useState<string | null>(null);

  // Species tab state
  const [nearbySpecies, setNearbySpecies] = useState<NearbyPlaceSpeciesItem[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [speciesQuery, setSpeciesQuery] = useState('');
  const [speciesResults, setSpeciesResults] = useState<ExploreSearchResult[]>([]);
  const [speciesSearching, setSpeciesSearching] = useState(false);
  const [speciesSearchError, setSpeciesSearchError] = useState<string | null>(null);

  // My trip tab state (persisted locally per user + place slug)
  const [tripData, setTripData] = useState<TripPlannerData>({
    visitDate: '',
    notes: '',
    checklist: [],
  });
  const [newChecklistItem, setNewChecklistItem] = useState('');

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadPlace = useCallback(async () => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    if (!slug) {
      setPlace(null);
      setNotFound(true);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    setNotFound(false);
    setHeroImgFailed(false);
    setWikiSummary(null);

    try {
      const found = await fetchWildPlaceBySlug(slug);
      if (!found) {
        setPlace(null);
        setNotFound(true);
      } else {
        setPlace(found);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load this place right now.');
    } finally {
      setLoading(false);
    }
  }, [slug, currentUser?.id]);

  useEffect(() => {
    if (authLoading) return;
    loadPlace();
  }, [authLoading, loadPlace]);

  // Fetch Wikipedia summary when wikiTitle is present
  useEffect(() => {
    if (!place?.wikiTitle) {
      setWikiSummary(null);
      return;
    }
    let active = true;
    fetchWikipediaPlaceSummary(place.wikiTitle)
      .then((res) => {
        if (active) setWikiSummary(res);
      })
      .catch(() => {
        if (active) setWikiSummary(null);
      });
    return () => {
      active = false;
    };
  }, [place?.id, place?.wikiTitle]);

  // Load nearby wildlife sightings from iNaturalist when Species tab is opened and coords exist
  const loadNearbySpecies = useCallback(
    async (signal?: AbortSignal) => {
      if (!place || place.lat === null || place.lng === null) {
        setNearbySpecies([]);
        return;
      }
      setNearbyLoading(true);
      setNearbyError(null);
      try {
        const list = await fetchNearbyPlaceSpecies({
          lat: place.lat,
          lng: place.lng,
          radiusKm: place.radiusKm,
          signal,
        });
        setNearbySpecies(list);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setNearbyError(err?.message || 'Could not load nearby species.');
      } finally {
        setNearbyLoading(false);
      }
    },
    [place]
  );

  useEffect(() => {
    if (activeTab !== 'species') return;
    if (!place || place.lat === null || place.lng === null) return;
    if (nearbySpecies.length > 0) return;

    const controller = new AbortController();
    loadNearbySpecies(controller.signal);
    return () => controller.abort();
  }, [activeTab, place, nearbySpecies.length, loadNearbySpecies]);

  // Debounced manual species search inside Species tab
  useEffect(() => {
    if (activeTab !== 'species') return;
    const trimmed = speciesQuery.trim();
    if (trimmed.length < 2) {
      setSpeciesResults([]);
      setSpeciesSearching(false);
      setSpeciesSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSpeciesSearching(true);
      setSpeciesSearchError(null);
      try {
        const res = await searchSpecies(trimmed, null, controller.signal);
        setSpeciesResults(res.slice(0, 12));
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setSpeciesSearchError(err?.message || 'Could not search species.');
      } finally {
        setSpeciesSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [speciesQuery, activeTab]);

  // Load / initialize My Trip local storage state
  const tripStorageKey = useMemo(() => {
    if (!currentUser?.id || !place?.slug) return '';
    return `wilddex_place_trip_v1_${currentUser.id}_${place.slug}`;
  }, [currentUser?.id, place?.slug]);

  useEffect(() => {
    if (!place || !tripStorageKey || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(tripStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as TripPlannerData;
        if (parsed && Array.isArray(parsed.checklist)) {
          setTripData(parsed);
          return;
        }
      }
    } catch {
      // Fall through to defaults
    }

    const defaultItems: TripCheckItem[] = [
      ...place.whatToCarry.map((item, idx) => ({
        id: `carry-${idx}`,
        text: item,
        done: false,
      })),
      ...place.thingsToDo.map((item, idx) => ({
        id: `todo-${idx}`,
        text: item,
        done: false,
      })),
    ];

    setTripData({
      visitDate: '',
      notes: '',
      checklist: defaultItems,
    });
  }, [place, tripStorageKey]);

  const saveTripData = useCallback(
    (next: TripPlannerData) => {
      setTripData(next);
      if (!tripStorageKey || typeof window === 'undefined') return;
      try {
        localStorage.setItem(tripStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [tripStorageKey]
  );

  const handleToggleChecklistItem = (id: string) => {
    saveTripData({
      ...tripData,
      checklist: tripData.checklist.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item
      ),
    });
  };

  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newChecklistItem.trim();
    if (!clean) return;
    saveTripData({
      ...tripData,
      checklist: [
        ...tripData.checklist,
        { id: `custom-${Date.now()}`, text: clean, done: false, custom: true },
      ],
    });
    setNewChecklistItem('');
  };

  const handleShare = async () => {
    if (!place) return;
    const shareUrl = `https://wild-dex-pearl.vercel.app/#/places/${encodeURIComponent(place.slug)}`;
    const shareTitle = `${place.name} — WildDex Forest Guide`;
    const shareText = place.summary || shareTitle;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setToast('Link copied to share.');
        return;
      }
      setToast('Sharing is not supported in this browser.');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          setToast('Link copied to share.');
          return;
        }
      } catch {
        // Ignore
      }
      setToast('Could not share right now.');
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch {
      setToast('Could not open print dialog on this device.');
    }
  };

  if (!authLoading && !currentUser) {
    return (
      <div className="flex flex-col w-full max-w-3xl mx-auto px-3 sm:px-margin pb-12 pt-2">
        <AuthPromptCard
          title="Sign in to view this place"
          description="Read park guides, rules, safety tips, and visit details with a free WildDex account."
          icon="park"
        />
      </div>
    );
  }

  const heroPhotoUrl =
    place?.photoUrl || wikiSummary?.originalImageUrl || wikiSummary?.thumbnailUrl || '';
  const hasCoords = Boolean(
    place && place.lat !== null && place.lng !== null && Number.isFinite(place.lat) && Number.isFinite(place.lng)
  );
  const formattedVerifiedOn = formatVerifiedDate(place?.verifiedOn);

  const hasPlanVisitContent = Boolean(
    place &&
      (place.howToReach ||
        place.entryInfo ||
        place.stayInfo ||
        place.rules.length > 0 ||
        place.safetyTips.length > 0 ||
        place.whatToCarry.length > 0 ||
        place.officialUrl ||
        place.bookingUrl ||
        hasCoords)
  );

  return (
    <div className="flex flex-col w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-20 md:bottom-8 left-1/2 -translate-x-1/2 z-[70] px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface text-xs font-semibold shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* Top Navigation & Share/Print */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/places"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-full bg-surface-container-low border border-outline-variant/30 text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          <span>Forest Guide</span>
        </Link>

        {place && !loading && !error && !notFound && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[44px] px-4 py-2 rounded-full bg-surface-container-low border border-outline-variant/35 text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                print
              </span>
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[44px] px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs font-semibold hover:opacity-95 inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                share
              </span>
              <span>Share</span>
            </button>
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-4 animate-pulse" aria-label="Loading place details">
          <div className="h-12 rounded-2xl bg-surface-container-high" />
          <div className="rounded-3xl bg-surface-container-lowest border border-outline-variant/20 overflow-hidden">
            <div className="h-56 sm:h-72 bg-surface-container-high" />
            <div className="p-5 space-y-3">
              <div className="h-7 w-2/3 rounded bg-surface-container-high" />
              <div className="h-4 w-1/3 rounded bg-surface-container-high" />
              <div className="h-4 w-full rounded bg-surface-container-high" />
            </div>
          </div>
          <div className="h-11 rounded-2xl bg-surface-container-high" />
          <div className="h-40 rounded-2xl bg-surface-container-high" />
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-body-md text-on-surface font-medium max-w-md">
            {error}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={loadPlace}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
            >
              Retry
            </button>
            <Link
              to="/places"
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-on-surface font-label-md font-semibold inline-flex items-center"
            >
              All places
            </Link>
          </div>
        </div>
      )}

      {/* Place Not Found */}
      {!loading && !error && notFound && (
        <div className="p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-surface-container-high text-on-surface-variant flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              location_off
            </span>
          </div>
          <h1 className="font-headline-sm text-lg text-on-surface font-bold">
            Place not found
          </h1>
          <p className="font-body-sm text-sm text-on-surface-variant max-w-md">
            We could not find this forest or park guide. It may have been moved or unpublished.
          </p>
          <Link
            to="/places"
            className="mt-1 px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold inline-flex items-center"
          >
            Back to Forest Guide
          </Link>
        </div>
      )}

      {/* Main Place Content */}
      {!loading && !error && !notFound && place && (
        <article className="space-y-4">
          {/* Verification Status Banner */}
          {place.verified ? (
            <div className="p-3.5 rounded-2xl bg-secondary-container/45 border border-secondary/25 flex items-center gap-2.5 text-xs sm:text-sm text-on-secondary-container font-medium">
              <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
                verified
              </span>
              <span>
                {formattedVerifiedOn
                  ? `Last checked ${formattedVerifiedOn}`
                  : 'Details checked'}
              </span>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-tertiary-fixed/50 border border-tertiary/25 flex items-start gap-2.5 text-xs sm:text-sm text-on-tertiary-fixed font-medium">
              <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
                info
              </span>
              <span>
                These details are not checked yet. Confirm with the forest department before you travel.
              </span>
            </div>
          )}

          {/* Hero Photo & Header */}
          <header className="rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm overflow-hidden print-avoid-break">
            <div className="w-full h-56 sm:h-72 bg-surface-container overflow-hidden">
              {heroPhotoUrl && !heroImgFailed ? (
                <img
                  src={heroPhotoUrl}
                  alt={place.name}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-secondary-container/50 via-surface-container to-primary-container/20 flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[56px]" aria-hidden="true">
                    park
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 sm:p-6 space-y-2.5">
              <p className="text-xs font-semibold text-secondary">
                {[place.district, place.state, getPlaceTypeLabel(place.placeType)]
                  .filter(Boolean)
                  .join(' · ')}
              </p>

              <h1 className="font-headline-md sm:font-headline-lg text-on-surface font-bold break-words">
                {place.name}
              </h1>

              {place.summary && (
                <p className="font-body-lg text-sm sm:text-base text-on-surface-variant leading-relaxed">
                  {place.summary}
                </p>
              )}
            </div>
          </header>

          {/* Tabs */}
          <div
            className="no-print flex items-center gap-1.5 p-1.5 rounded-2xl bg-surface-container-low border border-outline-variant/25 overflow-x-auto no-scrollbar"
            role="tablist"
            aria-label="Place sections"
          >
            {(
              [
                { id: 'overview', label: 'Overview', icon: 'description' },
                { id: 'visit', label: 'Plan your visit', icon: 'map' },
                { id: 'species', label: 'Species', icon: 'pets' },
                { id: 'trip', label: 'My trip', icon: 'checklist' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 min-w-fit px-3.5 py-2.5 min-h-[44px] rounded-xl font-label-md text-xs sm:text-sm whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors ${
                    selected
                      ? 'bg-primary text-on-primary font-semibold shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: Overview */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {place.overview && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-2 print-avoid-break">
                  <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                    Overview
                  </h2>
                  <p className="font-body-md text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line">
                    {place.overview}
                  </p>
                </section>
              )}

              {place.bestTime && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-2 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                      calendar_month
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Best time to visit
                    </h2>
                  </div>
                  <p className="font-body-md text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line">
                    {place.bestTime}
                  </p>
                </section>
              )}

              {place.thingsToDo.length > 0 && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-secondary" aria-hidden="true">
                      task_alt
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Things to do
                    </h2>
                  </div>
                  <ul className="space-y-2">
                    {place.thingsToDo.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-sm sm:text-base text-on-surface leading-relaxed"
                      >
                        <span
                          className="material-symbols-outlined text-[18px] text-secondary shrink-0 mt-0.5"
                          aria-hidden="true"
                        >
                          check_box
                        </span>
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {wikiSummary?.extract && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-low border border-outline-variant/25 space-y-2.5 print-avoid-break">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-headline-sm text-base text-on-surface font-bold">
                      About from Wikipedia
                    </h2>
                  </div>
                  <p className="font-body-md text-sm text-on-surface-variant leading-relaxed">
                    {wikiSummary.extract}
                  </p>
                  {wikiSummary.pageUrl && (
                    <a
                      href={wikiSummary.pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-primary hover:underline min-h-[36px]"
                    >
                      <span>Read more on Wikipedia</span>
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  )}
                </section>
              )}

              {place.sourceNotes && (
                <p className="text-xs text-on-surface-variant px-1">
                  Source note: {place.sourceNotes}
                </p>
              )}
            </div>
          )}

          {/* TAB 2: Plan your visit */}
          {activeTab === 'visit' && (
            <div className="space-y-4">
              {/* Map (only when lat & lng exist) */}
              {hasCoords && place.lat !== null && place.lng !== null && (
                <section className="space-y-2">
                  <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold px-1">
                    Location map
                  </h2>
                  <PlaceLeafletMap
                    lat={place.lat}
                    lng={place.lng}
                    radiusKm={place.radiusKm}
                    name={place.name}
                  />
                </section>
              )}

              {/* Action Buttons */}
              {(place.officialUrl || place.bookingUrl || hasCoords) && (
                <div className="no-print flex flex-wrap items-center gap-2.5">
                  {place.officialUrl && (
                    <a
                      href={place.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-5 py-2.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-on-surface font-label-md text-xs sm:text-sm font-semibold hover:bg-surface-container inline-flex items-center gap-1.5"
                    >
                      <span>Official website</span>
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  )}

                  {place.bookingUrl && (
                    <a
                      href={place.bookingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 inline-flex items-center gap-1.5"
                    >
                      <span>Book or get a permit</span>
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  )}

                  {hasCoords && place.lat !== null && place.lng !== null && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lng}#map=12/${place.lat}/${place.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-5 py-2.5 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs sm:text-sm font-semibold hover:opacity-95 inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        map
                      </span>
                      <span>Open in maps</span>
                    </a>
                  )}
                </div>
              )}

              {place.howToReach && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-2 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                      directions
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      How to reach
                    </h2>
                  </div>
                  <p className="font-body-md text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line">
                    {place.howToReach}
                  </p>
                </section>
              )}

              {place.entryInfo && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-2 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                      confirmation_number
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Entry and permits
                    </h2>
                  </div>
                  <p className="font-body-md text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line">
                    {place.entryInfo}
                  </p>
                </section>
              )}

              {place.stayInfo && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-2 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                      hotel
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Where to stay
                    </h2>
                  </div>
                  <p className="font-body-md text-sm sm:text-base text-on-surface leading-relaxed whitespace-pre-line">
                    {place.stayInfo}
                  </p>
                </section>
              )}

              {place.rules.length > 0 && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-secondary" aria-hidden="true">
                      gavel
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Rules
                    </h2>
                  </div>
                  <ul className="space-y-2">
                    {place.rules.map((rule, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-sm sm:text-base text-on-surface leading-relaxed"
                      >
                        <span
                          className="material-symbols-outlined text-[18px] text-secondary shrink-0 mt-0.5"
                          aria-hidden="true"
                        >
                          check_circle
                        </span>
                        <span className="min-w-0 break-words">{rule}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {place.safetyTips.length > 0 && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-tertiary" aria-hidden="true">
                      warning
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      Safety tips
                    </h2>
                  </div>
                  <ul className="space-y-2">
                    {place.safetyTips.map((tip, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-sm sm:text-base text-on-surface leading-relaxed"
                      >
                        <span
                          className="material-symbols-outlined text-[18px] text-tertiary shrink-0 mt-0.5"
                          aria-hidden="true"
                        >
                          warning
                        </span>
                        <span className="min-w-0 break-words">{tip}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {place.whatToCarry.length > 0 && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                      backpack
                    </span>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      What to carry
                    </h2>
                  </div>
                  <ul className="space-y-2">
                    {place.whatToCarry.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-sm sm:text-base text-on-surface leading-relaxed"
                      >
                        <span
                          className="w-2 h-2 rounded-full bg-primary mt-2 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {!hasPlanVisitContent && (
                <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center text-sm text-on-surface-variant">
                  No visit details have been added for this place yet.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Species */}
          {activeTab === 'species' && (
            <div className="space-y-4">
              {/* Search species in WildDex */}
              <div className="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 space-y-3">
                <div>
                  <h2 className="font-headline-sm text-base text-on-surface font-bold">
                    Look up a species
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    Search wildlife or plants you might spot at {place.name}.
                  </p>
                </div>

                <div className="relative">
                  <span
                    className="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  >
                    search
                  </span>
                  <input
                    type="search"
                    value={speciesQuery}
                    onChange={(e) => setSpeciesQuery(e.target.value)}
                    placeholder="Search tiger, hornbill, orchid..."
                    aria-label="Search species"
                    className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
                  />
                  {speciesQuery && (
                    <button
                      type="button"
                      onClick={() => setSpeciesQuery('')}
                      aria-label="Clear species search"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container absolute right-1 top-1/2 -translate-y-1/2"
                    >
                      <span className="material-symbols-outlined text-[18px]">close</span>
                    </button>
                  )}
                </div>

                {speciesSearching && (
                  <p className="text-xs text-on-surface-variant flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px] animate-spin">
                      progress_activity
                    </span>
                    <span>Searching species...</span>
                  </p>
                )}

                {speciesSearchError && (
                  <p className="text-xs text-error">{speciesSearchError}</p>
                )}

                {!speciesSearching && speciesResults.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {speciesResults.map((sp) => (
                      <Link
                        key={sp.id}
                        to={`/species/${encodeURIComponent(sp.id)}`}
                        className="p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 flex items-center gap-3 min-w-0 transition-colors"
                      >
                        {sp.photoUrl ? (
                          <img
                            src={sp.photoUrl}
                            alt={sp.commonName}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover shrink-0 bg-surface-container"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-secondary-container/40 text-primary flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[20px]">eco</span>
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-label-md text-xs sm:text-sm font-semibold text-on-surface truncate">
                            {sp.commonName}
                          </p>
                          <p className="text-[11px] italic text-on-surface-variant truncate">
                            {sp.scientificName}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Nearby wildlife sightings when coordinates are present */}
              {hasCoords && (
                <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline-sm text-base text-on-surface font-bold">
                        Recorded nearby on iNaturalist
                      </h2>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        Real sightings logged around these coordinates.
                      </p>
                    </div>
                  </div>

                  {nearbyLoading && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-pulse">
                      {[0, 1, 2, 3].map((idx) => (
                        <div key={idx} className="h-16 rounded-xl bg-surface-container-high" />
                      ))}
                    </div>
                  )}

                  {!nearbyLoading && nearbyError && (
                    <div className="p-3 rounded-xl bg-error-container/25 border border-error/30 flex items-center justify-between gap-2 text-xs">
                      <span className="text-on-surface">{nearbyError}</span>
                      <button
                        type="button"
                        onClick={() => loadNearbySpecies()}
                        className="px-3 py-1 rounded-full bg-primary text-on-primary font-semibold shrink-0"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {!nearbyLoading && !nearbyError && nearbySpecies.length === 0 && (
                    <p className="text-xs sm:text-sm text-on-surface-variant">
                      No recent species sightings found in this area. Use the search box above to explore any species.
                    </p>
                  )}

                  {!nearbyLoading && !nearbyError && nearbySpecies.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {nearbySpecies.map((item) => (
                        <Link
                          key={item.taxonId}
                          to={`/species/${encodeURIComponent(`inat-${item.taxonId}`)}`}
                          className="p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 flex items-center gap-3 min-w-0 transition-colors"
                        >
                          {item.photoUrl ? (
                            <img
                              src={item.photoUrl}
                              alt={item.commonName}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-xl object-cover shrink-0 bg-surface-container"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-secondary-container/40 text-primary flex items-center justify-center shrink-0">
                              <span className="material-symbols-outlined text-[20px]">pets</span>
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="font-label-md text-xs sm:text-sm font-semibold text-on-surface truncate">
                              {item.commonName}
                            </p>
                            <p className="text-[11px] italic text-on-surface-variant truncate">
                              {item.scientificName}
                            </p>
                            <p className="text-[11px] text-on-surface-variant tabular-nums mt-0.5">
                              {item.observationsCount.toLocaleString()} sightings
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* TAB 4: My trip */}
          {activeTab === 'trip' && (
            <div className="space-y-4">
              <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline-sm text-base sm:text-lg text-on-surface font-bold">
                      My trip planner
                    </h2>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      Saved privately on this device for {place.name}.
                    </p>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="place-trip-date"
                    className="block font-label-md text-xs font-semibold text-on-surface mb-1.5"
                  >
                    Planned visit date (optional)
                  </label>
                  <input
                    id="place-trip-date"
                    type="date"
                    value={tripData.visitDate}
                    onChange={(e) =>
                      saveTripData({ ...tripData, visitDate: e.target.value })
                    }
                    className="w-full sm:w-auto px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-2">
                  <span className="block font-label-md text-xs font-semibold text-on-surface">
                    Packing &amp; trip checklist
                  </span>

                  {tripData.checklist.length === 0 ? (
                    <p className="text-xs text-on-surface-variant">
                      Add items below to keep track of what to pack or check before your visit.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {tripData.checklist.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => handleToggleChecklistItem(item.id)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 flex items-center gap-2.5 text-left transition-colors"
                          >
                            <span
                              className={`material-symbols-outlined text-[20px] shrink-0 ${
                                item.done ? 'text-primary' : 'text-on-surface-variant'
                              }`}
                              aria-hidden="true"
                            >
                              {item.done ? 'check_box' : 'check_box_outline_blank'}
                            </span>
                            <span
                              className={`text-sm flex-1 min-w-0 break-words ${
                                item.done
                                  ? 'line-through text-on-surface-variant'
                                  : 'text-on-surface'
                              }`}
                            >
                              {item.text}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form onSubmit={handleAddChecklistItem} className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newChecklistItem}
                      onChange={(e) => setNewChecklistItem(e.target.value)}
                      maxLength={120}
                      placeholder="Add item to pack or check..."
                      aria-label="Add checklist item"
                      className="flex-1 min-w-0 px-3.5 py-2 min-h-[44px] rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                    <button
                      type="submit"
                      disabled={!newChecklistItem.trim()}
                      className="px-4 py-2 min-h-[44px] rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold disabled:opacity-50 shrink-0"
                    >
                      Add
                    </button>
                  </form>
                </div>

                <div>
                  <label
                    htmlFor="place-trip-notes"
                    className="block font-label-md text-xs font-semibold text-on-surface mb-1.5"
                  >
                    Trip notes
                  </label>
                  <textarea
                    id="place-trip-notes"
                    rows={3}
                    maxLength={2000}
                    value={tripData.notes}
                    onChange={(e) =>
                      saveTripData({ ...tripData, notes: e.target.value })
                    }
                    placeholder="Gate timings, permit numbers, driver contact, or species you hope to see..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary resize-y"
                  />
                </div>
              </section>
            </div>
          )}

          {/* Mandatory Footer Disclaimer */}
          <footer className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-xs text-on-surface-variant leading-relaxed print-avoid-break">
            {PLACE_DISCLAIMER}
          </footer>
        </article>
      )}
    </div>
  );
};
