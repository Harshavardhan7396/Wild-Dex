import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import { PlaceLeafletMap } from '../components/places/PlaceLeafletMap';
import { PlaceSpeciesTab } from '../components/places/PlaceSpeciesTab';
import { PlaceTripTab } from '../components/places/PlaceTripTab';
import {
  WildPlace,
  WikipediaPlaceSummary,
  fetchWikipediaPlaceSummary,
  fetchWildPlaceBySlug,
  formatVerifiedDate,
  getPlaceTypeLabel,
} from '../services/placesService';

type PlaceTabId = 'overview' | 'visit' | 'species' | 'trip';

const PLACE_DISCLAIMER =
  'Rules, fees, timings and closures change. Always confirm with the official forest department before you travel. Never enter restricted or core areas without permission.';

export const PlaceDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const { currentUser, loading: authLoading } = useAuth();

  const [place, setPlace] = useState<WildPlace | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [wikiSummary, setWikiSummary] = useState<WikipediaPlaceSummary | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const tabParam = searchParams.get('tab');
  const resolvedInitialTab: PlaceTabId =
    tabParam === 'overview' || tabParam === 'visit' || tabParam === 'species' || tabParam === 'trip'
      ? tabParam
      : 'overview';
  const [activeTab, setActiveTab] = useState<PlaceTabId>(resolvedInitialTab);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (
      tabParam === 'overview' ||
      tabParam === 'visit' ||
      tabParam === 'species' ||
      tabParam === 'trip'
    ) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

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
          <section className="rounded-3xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm overflow-hidden print-avoid-break">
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
          </section>

          {/* Tabs */}
          <div
            className="no-print grid grid-cols-2 sm:flex sm:items-center gap-1.5 p-1.5 rounded-2xl bg-surface-container-low border border-outline-variant/25"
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

              {!place.overview &&
                !place.bestTime &&
                place.thingsToDo.length === 0 &&
                !wikiSummary?.extract && (
                  <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center text-sm text-on-surface-variant">
                    No overview details have been added for this place yet.
                  </div>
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
            <PlaceSpeciesTab place={place} onNotify={setToast} />
          )}

          {/* TAB 4: My trip */}
          {activeTab === 'trip' && (
            <PlaceTripTab
              place={place}
              initialTripId={searchParams.get('tripId')}
              onGoToSpeciesTab={() => setActiveTab('species')}
              onNotify={setToast}
            />
          )}

          {/* Mandatory Footer Disclaimer */}
          <div
            role="note"
            className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-xs text-on-surface-variant leading-relaxed print-avoid-break"
          >
            {PLACE_DISCLAIMER}
          </div>
        </article>
      )}
    </div>
  );
};
