import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  INAT_GROUP_OPTIONS,
  MONTH_OPTIONS,
  NearbyPlaceSpeciesItem,
  PlaceChecklistItem,
  WildPlace,
  addPlaceChecklistItem,
  fetchPlaceChecklist,
  fetchPlaceSpeciesCounts,
  getCachedPlaceSpecies,
  removePlaceChecklistItem,
  updatePlaceChecklistSeenOn,
} from '../../services/placesService';
import { CURATED_SPECIES } from '../../services/speciesService';

interface PlaceSpeciesTabProps {
  place: WildPlace;
  onNotify?: (message: string) => void;
}

const SPECIES_PRIVACY_NOTE =
  'Species come from nature sightings reported by the public. Seeing any of them is never guaranteed. Exact spots of sensitive species are hidden by iNaturalist, and we do not show them either.';

function formatSeenDate(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  try {
    const parsed = new Date(`${clean.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return clean;
    return parsed.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return clean;
  }
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getConservationBadgeClass(label: NearbyPlaceSpeciesItem['conservationLabel']): string {
  if (label === 'In Danger') {
    return 'bg-error-container text-on-error-container';
  }
  if (label === 'At Risk') {
    return 'bg-tertiary-fixed text-on-tertiary-fixed';
  }
  return 'bg-secondary-container/75 text-on-secondary-container';
}

function getAppSpeciesRoute(taxonId: number, scientificName: string): string | null {
  const sciLower = scientificName.trim().toLowerCase();
  if (sciLower) {
    const curated = CURATED_SPECIES.find(
      (sp) => sp.scientificName.trim().toLowerCase() === sciLower
    );
    if (curated?.id) {
      return `/species/${encodeURIComponent(curated.id)}`;
    }
  }
  if (Number.isInteger(taxonId) && taxonId > 0) {
    return `/species/${encodeURIComponent(`inat-${taxonId}`)}`;
  }
  return null;
}

export const PlaceSpeciesTab: React.FC<PlaceSpeciesTabProps> = ({ place, onNotify }) => {
  const hasCoords = Boolean(
    place.lat !== null &&
      place.lng !== null &&
      Number.isFinite(place.lat) &&
      Number.isFinite(place.lng)
  );

  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [myListOnly, setMyListOnly] = useState<boolean>(false);

  const [items, setItems] = useState<NearbyPlaceSpeciesItem[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // "Species I want to see" checklist state (keyed by taxonId)
  const [checklistMap, setChecklistMap] = useState<Record<number, PlaceChecklistItem>>({});
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [busyTaxonIds, setBusyTaxonIds] = useState<Record<number, boolean>>({});
  const [editingSeenTaxonId, setEditingSeenTaxonId] = useState<number | null>(null);
  const [seenDateDraft, setSeenDateDraft] = useState<string>(getTodayDateString());
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  const activeRequestAbortRef = useRef<AbortController | null>(null);

  // Load user's checklist for this place
  const loadChecklist = useCallback(async () => {
    setChecklistError(null);
    try {
      const list = await fetchPlaceChecklist(place.id);
      const nextMap: Record<number, PlaceChecklistItem> = {};
      for (const row of list) {
        nextMap[row.taxonId] = row;
      }
      setChecklistMap(nextMap);
    } catch (err: any) {
      setChecklistError(err?.message || 'Could not load your saved species list.');
    }
  }, [place.id]);

  useEffect(() => {
    loadChecklist();
  }, [loadChecklist]);

  // Fetch iNaturalist species counts whenever place/group/month changes
  const loadSpeciesPage = useCallback(
    async (pageToLoad: number) => {
      if (!hasCoords || place.lat === null || place.lng === null) {
        setItems([]);
        setHasMore(false);
        setLoading(false);
        setLoadingMore(false);
        setError(null);
        return;
      }

      if (pageToLoad === 1) {
        const cached = getCachedPlaceSpecies({
          placeId: place.id,
          group: selectedGroup,
          month: selectedMonth,
        });
        if (cached) {
          if (activeRequestAbortRef.current) {
            activeRequestAbortRef.current.abort();
            activeRequestAbortRef.current = null;
          }
          setItems(cached.items);
          setCurrentPage(cached.currentPage);
          setHasMore(cached.hasMore);
          setLoading(false);
          setLoadingMore(false);
          setError(null);
          return;
        }
      }

      if (activeRequestAbortRef.current) {
        activeRequestAbortRef.current.abort();
      }
      const controller = new AbortController();
      activeRequestAbortRef.current = controller;

      if (pageToLoad === 1) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }

      try {
        const result = await fetchPlaceSpeciesCounts({
          placeId: place.id,
          lat: place.lat,
          lng: place.lng,
          radiusKm: place.radiusKm,
          group: selectedGroup,
          month: selectedMonth,
          page: pageToLoad,
          signal: controller.signal,
        });

        if (activeRequestAbortRef.current !== controller) return;

        setItems(result.items);
        setCurrentPage(result.currentPage);
        setHasMore(result.hasMore);
        setError(null);
      } catch (err: any) {
        if (err?.name === 'AbortError' || activeRequestAbortRef.current !== controller) {
          return;
        }
        const msg = err?.message || 'Could not load species sightings right now.';
        if (pageToLoad === 1) {
          setError(msg);
          setItems([]);
          setHasMore(false);
        } else {
          onNotify?.(msg);
        }
      } finally {
        if (activeRequestAbortRef.current === controller) {
          setLoading(false);
          setLoadingMore(false);
          activeRequestAbortRef.current = null;
        }
      }
    },
    [hasCoords, place.id, place.lat, place.lng, place.radiusKm, selectedGroup, selectedMonth, onNotify]
  );

  useEffect(() => {
    loadSpeciesPage(1);
    return () => {
      if (activeRequestAbortRef.current) {
        activeRequestAbortRef.current.abort();
        activeRequestAbortRef.current = null;
      }
    };
  }, [loadSpeciesPage]);

  const checklistEntries = useMemo(() => Object.values(checklistMap), [checklistMap]);
  const starredCount = checklistEntries.length;

  const displayedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    if (myListOnly) {
      const loadedByTaxon = new Map<number, NearbyPlaceSpeciesItem>();
      for (const item of items) {
        loadedByTaxon.set(item.taxonId, item);
      }

      const starredCards: NearbyPlaceSpeciesItem[] = checklistEntries.map((entry) => {
        const loaded = loadedByTaxon.get(entry.taxonId);
        if (loaded) return loaded;
        return {
          taxonId: entry.taxonId,
          commonName: entry.commonName || entry.scientificName || 'Wild species',
          scientificName: entry.scientificName,
          photoUrl: '',
          observationsCount: 0,
          iconicTaxonName: '',
          conservationLabel: null,
        };
      });

      if (!q) return starredCards;
      return starredCards.filter(
        (sp) =>
          sp.commonName.toLowerCase().includes(q) ||
          sp.scientificName.toLowerCase().includes(q)
      );
    }

    if (!q) return items;
    return items.filter(
      (sp) =>
        sp.commonName.toLowerCase().includes(q) ||
        sp.scientificName.toLowerCase().includes(q)
    );
  }, [items, checklistEntries, myListOnly, searchQuery]);

  const handleToggleStar = async (sp: NearbyPlaceSpeciesItem) => {
    if (busyTaxonIds[sp.taxonId]) return;

    const currentlyStarred = Boolean(checklistMap[sp.taxonId]);
    setBusyTaxonIds((prev) => ({ ...prev, [sp.taxonId]: true }));

    try {
      if (currentlyStarred) {
        await removePlaceChecklistItem({
          placeId: place.id,
          taxonId: sp.taxonId,
        });
        setChecklistMap((prev) => {
          const next = { ...prev };
          delete next[sp.taxonId];
          return next;
        });
        if (editingSeenTaxonId === sp.taxonId) {
          setEditingSeenTaxonId(null);
        }
      } else {
        const inserted = await addPlaceChecklistItem({
          placeId: place.id,
          taxonId: sp.taxonId,
          commonName: sp.commonName,
          scientificName: sp.scientificName,
        });
        setChecklistMap((prev) => ({ ...prev, [sp.taxonId]: inserted }));
      }
    } catch (err: any) {
      onNotify?.(err?.message || 'Could not update your list.');
    } finally {
      setBusyTaxonIds((prev) => {
        const next = { ...prev };
        delete next[sp.taxonId];
        return next;
      });
    }
  };

  const handleOpenSeenEditor = (sp: NearbyPlaceSpeciesItem) => {
    if (editingSeenTaxonId === sp.taxonId) {
      setEditingSeenTaxonId(null);
      return;
    }
    const existingDate = checklistMap[sp.taxonId]?.seenOn;
    setSeenDateDraft(existingDate || getTodayDateString());
    setEditingSeenTaxonId(sp.taxonId);
  };

  const handleSaveSeenDate = async (sp: NearbyPlaceSpeciesItem, nextDate: string | null) => {
    if (busyTaxonIds[sp.taxonId]) return;
    setBusyTaxonIds((prev) => ({ ...prev, [sp.taxonId]: true }));

    try {
      const updated = await updatePlaceChecklistSeenOn({
        placeId: place.id,
        taxonId: sp.taxonId,
        commonName: sp.commonName,
        scientificName: sp.scientificName,
        seenOn: nextDate,
        existsInChecklist: Boolean(checklistMap[sp.taxonId]),
      });
      setChecklistMap((prev) => ({ ...prev, [sp.taxonId]: updated }));
      setEditingSeenTaxonId(null);
      onNotify?.(nextDate ? 'Sighting date saved.' : 'Sighting date cleared.');
    } catch (err: any) {
      onNotify?.(err?.message || 'Could not save sighting date.');
    } finally {
      setBusyTaxonIds((prev) => {
        const next = { ...prev };
        delete next[sp.taxonId];
        return next;
      });
    }
  };

  if (!hasCoords) {
    return (
      <div className="space-y-4">
        <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center space-y-2">
          <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
            location_off
          </span>
          <p className="font-body-md text-sm text-on-surface-variant">
            Area coordinates are not set for this place yet, so nearby species sightings cannot be loaded.
          </p>
        </div>
        <p className="p-3.5 rounded-2xl bg-surface-container-low border border-outline-variant/20 text-xs text-on-surface-variant leading-relaxed">
          {SPECIES_PRIVACY_NOTE}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Privacy & Data Note */}
      <div className="p-3.5 rounded-2xl bg-surface-container-low border border-outline-variant/25 flex items-start gap-2.5 text-xs text-on-surface-variant leading-relaxed">
        <span className="material-symbols-outlined text-[18px] text-secondary shrink-0 mt-0.5" aria-hidden="true">
          info
        </span>
        <p className="min-w-0">{SPECIES_PRIVACY_NOTE}</p>
      </div>

      {/* Filters & Search */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 min-w-0">
        {/* Search box + Month chooser + My list toggle */}
        <div className="flex flex-col sm:flex-row gap-2.5 min-w-0">
          <div className="relative flex-1 min-w-0">
            <span
              className="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter loaded species by name..."
              aria-label="Filter loaded species by name"
              className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear species filter"
                className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container absolute right-1 top-1/2 -translate-y-1/2"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter by month"
              className="flex-1 sm:flex-initial min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/35 text-base sm:text-sm text-on-surface font-medium focus:outline-none focus:border-primary"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value || 'any'} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={myListOnly}
              onClick={() => setMyListOnly((prev) => !prev)}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl font-label-md text-xs sm:text-sm whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${
                myListOnly
                  ? 'bg-primary text-on-primary border-primary font-semibold shadow-sm'
                  : 'bg-surface-container-low text-on-surface border-outline-variant/35 hover:bg-surface-container font-medium'
              }`}
            >
              <span
                className="material-symbols-outlined text-[18px]"
                style={{ fontVariationSettings: myListOnly ? "'FILL' 1" : "'FILL' 0" }}
                aria-hidden="true"
              >
                star
              </span>
              <span>My list</span>
              {starredCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums font-bold ${
                    myListOnly
                      ? 'bg-on-primary/20 text-on-primary'
                      : 'bg-surface-container-high text-on-surface'
                  }`}
                >
                  {starredCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Group Chips */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5"
          role="group"
          aria-label="Filter by species group"
        >
          {INAT_GROUP_OPTIONS.map((group) => {
            const active = selectedGroup === group.value;
            return (
              <button
                key={group.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedGroup(group.value);
                  if (myListOnly) setMyListOnly(false);
                }}
                className={`px-3.5 py-2 min-h-[40px] rounded-full font-label-md text-xs whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-secondary text-on-secondary font-semibold shadow-sm'
                    : 'bg-surface-container-low text-on-surface-variant border border-outline-variant/30 hover:bg-surface-container'
                }`}
              >
                {group.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Checklist error notice (non-blocking) */}
      {checklistError && (
        <div className="p-3 rounded-xl bg-error-container/20 border border-error/25 flex items-center justify-between gap-2 text-xs text-on-surface">
          <span>{checklistError}</span>
          <button
            type="button"
            onClick={loadChecklist}
            className="px-3 py-1.5 min-h-[36px] rounded-full bg-primary text-on-primary font-semibold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && !myListOnly && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-pulse" aria-label="Loading species">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-2xl bg-surface-container-lowest border border-outline-variant/20 flex items-start gap-3"
            >
              <div className="w-16 h-16 rounded-xl bg-surface-container-high shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="h-4 w-3/4 rounded bg-surface-container-high" />
                <div className="h-3 w-1/2 rounded bg-surface-container-high" />
                <div className="h-3 w-1/3 rounded bg-surface-container-high" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State with Retry */}
      {!loading && error && !myListOnly && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-sm text-on-surface font-medium max-w-md">
            {error}
          </p>
          <button
            type="button"
            onClick={() => loadSpeciesPage(1)}
            className="px-5 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State for API results */}
      {!loading && !error && !myListOnly && items.length === 0 && (
        <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
            search_off
          </span>
          <p className="font-body-md text-sm text-on-surface font-medium">
            No records found. Try another month or group.
          </p>
          {(selectedGroup !== 'all' || selectedMonth !== '') && (
            <button
              type="button"
              onClick={() => {
                setSelectedGroup('all');
                setSelectedMonth('');
              }}
              className="px-4 py-2 min-h-[44px] rounded-full bg-surface border border-outline-variant/40 text-primary font-label-md text-xs font-semibold"
            >
              Show all groups &amp; months
            </button>
          )}
        </div>
      )}

      {/* Empty State for My List or Local Search Filter */}
      {((!loading && !error && items.length > 0) || myListOnly) && displayedItems.length === 0 && (
        <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <p className="font-body-md text-sm text-on-surface-variant">
            {myListOnly && starredCount === 0
              ? 'No species in your list yet. Tap the star on any species you want to see here.'
              : 'No species match your search.'}
          </p>
          {(searchQuery.trim() || myListOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                if (myListOnly && starredCount === 0) setMyListOnly(false);
              }}
              className="px-4 py-2 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-xs font-semibold"
            >
              {myListOnly && starredCount === 0 ? 'Browse all species' : 'Clear search'}
            </button>
          )}
        </div>
      )}

      {/* Species Cards */}
      {((!loading && !error) || myListOnly) && displayedItems.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {displayedItems.map((sp) => {
            const checklistEntry = checklistMap[sp.taxonId];
            const isStarred = Boolean(checklistEntry);
            const seenOn = checklistEntry?.seenOn || null;
            const isBusy = Boolean(busyTaxonIds[sp.taxonId]);
            const isEditingSeen = editingSeenTaxonId === sp.taxonId;
            const internalRoute = getAppSpeciesRoute(sp.taxonId, sp.scientificName);
            const iNatUrl = `https://www.inaturalist.org/taxa/${encodeURIComponent(String(sp.taxonId))}`;
            const showPhoto = Boolean(sp.photoUrl && !failedImages[sp.taxonId]);

            const cardInfoBody = (
              <div className="flex items-start gap-3 min-w-0 flex-1">
                {showPhoto ? (
                  <img
                    src={sp.photoUrl}
                    alt={sp.commonName}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [sp.taxonId]: true }))
                    }
                    className="w-16 h-16 rounded-xl object-cover bg-surface-container shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-secondary-container/40 text-primary flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                      eco
                    </span>
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-headline-sm text-sm sm:text-base font-bold text-on-surface group-hover:text-primary transition-colors leading-snug break-words">
                    {sp.commonName}
                  </p>

                  {sp.scientificName && (
                    <p className="text-xs italic text-on-surface-variant truncate">
                      {sp.scientificName}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {sp.observationsCount > 0 && (
                      <span className="text-xs text-on-surface-variant tabular-nums">
                        Seen {sp.observationsCount.toLocaleString()} times here
                      </span>
                    )}

                    {sp.conservationLabel && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${getConservationBadgeClass(
                          sp.conservationLabel
                        )}`}
                      >
                        {sp.conservationLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );

            return (
              <div
                key={sp.taxonId}
                className="p-3.5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm flex flex-col justify-between gap-3 min-w-0"
              >
                {internalRoute ? (
                  <Link
                    to={internalRoute}
                    className="group flex items-start justify-between gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl"
                  >
                    {cardInfoBody}
                    <span
                      className="material-symbols-outlined text-[18px] text-on-surface-variant group-hover:text-primary shrink-0 mt-1"
                      aria-hidden="true"
                    >
                      chevron_right
                    </span>
                  </Link>
                ) : (
                  <a
                    href={iNatUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start justify-between gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl"
                  >
                    {cardInfoBody}
                    <span
                      className="material-symbols-outlined text-[18px] text-on-surface-variant group-hover:text-primary shrink-0 mt-1"
                      aria-hidden="true"
                    >
                      open_in_new
                    </span>
                  </a>
                )}

                {/* Star ("Species I want to see") & "Seen it" controls */}
                <div className="pt-2 border-t border-outline-variant/15 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={isStarred}
                    onClick={() => handleToggleStar(sp)}
                    className={`min-h-[44px] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-50 ${
                      isStarred
                        ? 'bg-primary/10 text-primary border-primary/35'
                        : 'bg-surface-container-low text-on-surface-variant border-outline-variant/30 hover:bg-surface-container'
                    }`}
                    title="Species I want to see"
                  >
                    <span
                      className="material-symbols-outlined text-[18px]"
                      style={{ fontVariationSettings: isStarred ? "'FILL' 1" : "'FILL' 0" }}
                      aria-hidden="true"
                    >
                      star
                    </span>
                    <span>{isStarred ? 'Want to see' : 'Want to see'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleOpenSeenEditor(sp)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-50 ${
                        seenOn
                          ? 'bg-secondary-container/75 text-on-secondary-container border-secondary/30'
                          : 'bg-surface-container-low text-on-surface-variant border-outline-variant/30 hover:bg-surface-container'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                        {seenOn ? 'check_circle' : 'visibility'}
                      </span>
                      <span>
                        {seenOn ? `Seen ${formatSeenDate(seenOn)}` : 'Seen it'}
                      </span>
                    </button>

                    <a
                      href={iNatUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View ${sp.commonName} on iNaturalist`}
                      title="View on iNaturalist"
                      className="w-10 h-10 min-w-[40px] min-h-[40px] rounded-full bg-surface-container-low border border-outline-variant/25 text-on-surface-variant hover:text-primary flex items-center justify-center shrink-0"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        open_in_new
                      </span>
                    </a>
                  </div>
                </div>

                {/* Inline "Seen it" Date Editor */}
                {isEditingSeen && (
                  <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={seenDateDraft}
                      max={getTodayDateString()}
                      onChange={(e) => setSeenDateDraft(e.target.value)}
                      aria-label={`Date seen ${sp.commonName}`}
                      className="flex-1 min-w-[140px] min-h-[40px] px-2.5 py-1.5 rounded-lg bg-surface border border-outline-variant/40 text-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || !seenDateDraft}
                        onClick={() => handleSaveSeenDate(sp, seenDateDraft)}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold disabled:opacity-50"
                      >
                        Save
                      </button>
                      {seenOn && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSaveSeenDate(sp, null)}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-surface border border-outline-variant/40 text-xs text-error font-semibold"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingSeenTaxonId(null)}
                        className="min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs text-on-surface-variant font-medium"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Load More Button */}
      {!loading && !error && !myListOnly && hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => loadSpeciesPage(currentPage + 1)}
            className="min-h-[44px] px-6 py-2.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-primary font-label-md text-sm font-semibold hover:bg-surface-container inline-flex items-center gap-2 disabled:opacity-60"
          >
            {loadingMore && (
              <span className="material-symbols-outlined text-[18px] animate-spin" aria-hidden="true">
                progress_activity
              </span>
            )}
            <span>{loadingMore ? 'Loading more...' : 'Load more'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
