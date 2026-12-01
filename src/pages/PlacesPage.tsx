import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import {
  WildPlace,
  buildPlaceStateChips,
  buildPlaceTypeChips,
  fetchWikipediaPlaceSummary,
  fetchWildPlaces,
  getPlaceTypeLabel,
} from '../services/placesService';

interface PlaceCardThumbnailProps {
  photoUrl: string;
  wikiTitle: string;
  name: string;
}

const PlaceCardThumbnail: React.FC<PlaceCardThumbnailProps> = ({
  photoUrl,
  wikiTitle,
  name,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string>(photoUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setResolvedUrl(photoUrl);
    setImgFailed(false);

    if (photoUrl || !wikiTitle) return;

    let active = true;
    fetchWikipediaPlaceSummary(wikiTitle)
      .then((summary) => {
        if (!active) return;
        const nextUrl = summary?.thumbnailUrl || summary?.originalImageUrl || '';
        if (nextUrl) {
          setResolvedUrl(nextUrl);
        }
      })
      .catch(() => {
        // Fallback to icon cleanly
      });

    return () => {
      active = false;
    };
  }, [photoUrl, wikiTitle]);

  if (resolvedUrl && !imgFailed) {
    return (
      <img
        src={resolvedUrl}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
      />
    );
  }

  return (
    <div className="w-full h-full bg-gradient-to-br from-secondary-container/45 via-surface-container to-primary-container/15 flex items-center justify-center text-primary">
      <span className="material-symbols-outlined text-[42px]" aria-hidden="true">
        eco
      </span>
    </div>
  );
};

export const PlacesPage: React.FC = () => {
  const { currentUser, loading: authLoading } = useAuth();
  const [places, setPlaces] = useState<WildPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<string | null>(null);

  const loadPlaces = useCallback(async () => {
    if (!currentUser) {
      setPlaces([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await fetchWildPlaces();
      setPlaces(data);
    } catch (err: any) {
      setError(err?.message || 'Could not load Forest Guide right now.');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (authLoading) return;
    loadPlaces();
  }, [authLoading, loadPlaces]);

  const typeChips = useMemo(() => buildPlaceTypeChips(places), [places]);
  const stateChips = useMemo(() => buildPlaceStateChips(places), [places]);

  const filteredPlaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return places.filter((place) => {
      if (selectedType && place.placeType !== selectedType) return false;
      if (selectedState && place.state !== selectedState) return false;
      if (!q) return true;
      return (
        place.name.toLowerCase().includes(q) ||
        place.state.toLowerCase().includes(q) ||
        place.district.toLowerCase().includes(q)
      );
    });
  }, [places, searchQuery, selectedType, selectedState]);

  const hasActiveFilters = Boolean(selectedType || selectedState || searchQuery.trim());

  if (!authLoading && !currentUser) {
    return (
      <div className="flex flex-col w-full max-w-3xl mx-auto px-3 sm:px-margin pb-12 pt-2">
        <AuthPromptCard
          title="Sign in to open the Forest Guide"
          description="Read about forests, national parks, tiger reserves, rules, and trip tips before you travel."
          icon="park"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full min-w-0 max-w-5xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
        <div className="space-y-1 min-w-0 flex-1">
          <h1 className="font-headline-sm sm:font-headline-md text-primary font-bold">
            Forest Guide
          </h1>
          <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
            Read about forests, parks, and wildlife reserves before you go — best times, rules, safety tips, and maps.
          </p>
        </div>

        <Link
          to="/my-trips"
          className="min-h-[44px] px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs sm:text-sm font-semibold hover:opacity-95 inline-flex items-center gap-1.5 shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            luggage
          </span>
          <span>My trips</span>
        </Link>
      </div>

      {/* Search & Filter Chips */}
      {!loading && !error && places.length > 0 && (
        <div className="space-y-3">
          <div className="relative">
            <span
              className="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search place, state, or district..."
              aria-label="Search forests and parks"
              className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container absolute right-1 top-1/2 -translate-y-1/2"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            )}
          </div>

          {/* Place Type Filter Chips */}
          {typeChips.length > 0 && (
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5"
              role="group"
              aria-label="Filter by place type"
            >
              <button
                type="button"
                aria-pressed={selectedType === null}
                onClick={() => setSelectedType(null)}
                className={`px-3.5 py-2 min-h-[40px] rounded-full font-label-md text-xs whitespace-nowrap shrink-0 transition-colors ${
                  selectedType === null
                    ? 'bg-primary text-on-primary font-semibold shadow-sm'
                    : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/30 hover:bg-surface-container'
                }`}
              >
                All types
              </button>
              {typeChips.map((chip) => {
                const active = selectedType === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedType(active ? null : chip.key)}
                    className={`px-3.5 py-2 min-h-[40px] rounded-full font-label-md text-xs whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-secondary text-on-secondary font-semibold shadow-sm'
                        : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/30 hover:bg-surface-container'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* State Filter Chips */}
          {stateChips.length > 0 && (
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5"
              role="group"
              aria-label="Filter by state"
            >
              <button
                type="button"
                aria-pressed={selectedState === null}
                onClick={() => setSelectedState(null)}
                className={`px-3.5 py-1.5 min-h-[38px] rounded-full font-label-md text-xs whitespace-nowrap shrink-0 transition-colors ${
                  selectedState === null
                    ? 'bg-surface-container-highest text-on-surface font-semibold'
                    : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/25 hover:bg-surface-container'
                }`}
              >
                All states
              </button>
              {stateChips.map((chip) => {
                const active = selectedState === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedState(active ? null : chip.key)}
                    className={`px-3.5 py-1.5 min-h-[38px] rounded-full font-label-md text-xs whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-primary text-on-primary font-semibold shadow-sm'
                        : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/25 hover:bg-surface-container'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-3 animate-pulse" aria-label="Loading places">
          <div className="h-11 w-full rounded-xl bg-surface-container-high" />
          <div className="flex gap-2 overflow-hidden">
            <div className="h-9 w-20 rounded-full bg-surface-container-high shrink-0" />
            <div className="h-9 w-28 rounded-full bg-surface-container-high shrink-0" />
            <div className="h-9 w-24 rounded-full bg-surface-container-high shrink-0" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl bg-surface-container-lowest border border-outline-variant/20 overflow-hidden"
              >
                <div className="aspect-[16/10] bg-surface-container-high" />
                <div className="p-4 space-y-2.5">
                  <div className="h-4 w-3/4 rounded bg-surface-container-high" />
                  <div className="h-3 w-1/2 rounded bg-surface-container-high" />
                  <div className="h-3.5 w-full rounded bg-surface-container-high" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error State with Retry */}
      {!loading && error && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-body-md text-on-surface font-medium max-w-md">
            {error}
          </p>
          <button
            type="button"
            onClick={loadPlaces}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && places.length === 0 && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              park
            </span>
          </div>
          <p className="font-body-md text-body-md text-on-surface font-medium">
            No places yet
          </p>
          <button
            type="button"
            onClick={loadPlaces}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-primary font-label-md font-semibold"
          >
            Refresh
          </button>
        </div>
      )}

      {/* Filtered Empty State */}
      {!loading && !error && places.length > 0 && filteredPlaces.length === 0 && (
        <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <p className="font-body-md text-body-md text-on-surface-variant">
            No places match your search.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedType(null);
                setSelectedState(null);
                setSearchQuery('');
              }}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md font-semibold"
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* Places Grid */}
      {!loading && !error && filteredPlaces.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPlaces.map((place) => {
            const typeLabel = getPlaceTypeLabel(place.placeType);
            const locationParts = [place.state, typeLabel].filter(Boolean);
            return (
              <Link
                key={place.id || place.slug}
                to={`/places/${encodeURIComponent(place.slug)}`}
                className="group rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm hover:border-primary/40 hover:shadow-md transition-all overflow-hidden flex flex-col min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-container shrink-0">
                  <PlaceCardThumbnail
                    photoUrl={place.photoUrl}
                    wikiTitle={place.wikiTitle}
                    name={place.name}
                  />
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3 min-w-0">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-headline-sm text-base text-on-surface font-bold group-hover:text-primary transition-colors leading-snug break-words">
                        {place.name}
                      </h2>
                    </div>

                    {locationParts.length > 0 && (
                      <p className="text-xs text-on-surface-variant font-medium truncate">
                        {locationParts.join(' · ')}
                      </p>
                    )}

                    {place.summary && (
                      <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant line-clamp-2 leading-relaxed">
                        {place.summary}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-outline-variant/15 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                        place.verified
                          ? 'bg-secondary-container/70 text-on-secondary-container'
                          : 'bg-surface-container text-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        {place.verified ? 'check_circle' : 'info'}
                      </span>
                      <span>{place.verified ? 'Checked' : 'Details not checked yet'}</span>
                    </span>

                    <span className="material-symbols-outlined text-[18px] text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" aria-hidden="true">
                      chevron_right
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
};
