import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PackingItem,
  PlaceChecklistItem,
  SavedTrip,
  WildPlace,
  createSavedTrip,
  deleteSavedTrip,
  fetchPlaceChecklist,
  fetchSavedTripsForPlace,
  updateSavedTrip,
} from '../../services/placesService';
import { CURATED_SPECIES } from '../../services/speciesService';

interface PlaceTripTabProps {
  place: WildPlace;
  initialTripId?: string | null;
  onGoToSpeciesTab?: () => void;
  onNotify?: (message: string) => void;
}

function getLocalDateStr(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTripDate(raw?: string | null): string {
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

export function formatTripDateRange(start?: string | null, end?: string | null): string {
  const s = formatTripDate(start);
  const e = formatTripDate(end);
  if (s && e) {
    return s === e ? s : `${s} – ${e}`;
  }
  if (s) return `Starts ${s}`;
  if (e) return `Until ${e}`;
  return 'Dates not set';
}

function isWithinNext7Days(startDate: string | null, endDate: string | null): boolean {
  if (!startDate && !endDate) return false;
  const today = getLocalDateStr(0);
  const in7Days = getLocalDateStr(7);
  if (startDate && startDate >= today && startDate <= in7Days) return true;
  if (startDate && endDate && startDate <= in7Days && endDate >= today) return true;
  if (!startDate && endDate && endDate >= today && endDate <= in7Days) return true;
  return false;
}

function getSpeciesRoute(taxonId: number, scientificName: string): string {
  const sciLower = scientificName.trim().toLowerCase();
  if (sciLower) {
    const curated = CURATED_SPECIES.find(
      (sp) => sp.scientificName.trim().toLowerCase() === sciLower
    );
    if (curated?.id) return `/species/${encodeURIComponent(curated.id)}`;
  }
  return `/species/${encodeURIComponent(`inat-${taxonId}`)}`;
}

export const PlaceTripTab: React.FC<PlaceTripTabProps> = ({
  place,
  initialTripId,
  onGoToSpeciesTab,
  onNotify,
}) => {
  const [trips, setTrips] = useState<SavedTrip[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(initialTripId || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);

  // Editing trip metadata
  const [editingDetails, setEditingDetails] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftStartDate, setDraftStartDate] = useState('');
  const [draftEndDate, setDraftEndDate] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);

  // Packing checklist actions
  const [newPackingText, setNewPackingText] = useState('');
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [packingBusy, setPackingBusy] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<SavedTrip | null>(null);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Species I want to see (from place_checklist)
  const [checklistSpecies, setChecklistSpecies] = useState<PlaceChecklistItem[]>([]);
  const [speciesLoading, setSpeciesLoading] = useState(true);
  const [speciesError, setSpeciesError] = useState<string | null>(null);

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSavedTripsForPlace(place.id);
      setTrips(list);
      setSelectedTripId((prev) => {
        if (initialTripId && list.some((t) => t.id === initialTripId)) {
          return initialTripId;
        }
        if (prev && list.some((t) => t.id === prev)) {
          return prev;
        }
        return list[0]?.id ?? null;
      });
    } catch (err: any) {
      setError(err?.message || 'Could not load your trips for this place.');
    } finally {
      setLoading(false);
    }
  }, [place.id, initialTripId]);

  const loadChecklistSpecies = useCallback(async () => {
    setSpeciesLoading(true);
    setSpeciesError(null);
    try {
      const list = await fetchPlaceChecklist(place.id);
      setChecklistSpecies(list);
    } catch (err: any) {
      setSpeciesError(err?.message || 'Could not load your starred species.');
    } finally {
      setSpeciesLoading(false);
    }
  }, [place.id]);

  useEffect(() => {
    loadTrips();
    loadChecklistSpecies();
  }, [loadTrips, loadChecklistSpecies]);

  const selectedTrip = useMemo(
    () => trips.find((t) => t.id === selectedTripId) ?? trips[0] ?? null,
    [trips, selectedTripId]
  );

  // Sync draft form whenever selected trip changes or user clicks Edit
  const populateDraftFromTrip = useCallback((trip: SavedTrip) => {
    setDraftTitle(trip.title);
    setDraftStartDate(trip.startDate || '');
    setDraftEndDate(trip.endDate || '');
    setDraftNotes(trip.notes || '');
    setDetailsError(null);
  }, []);

  useEffect(() => {
    if (selectedTrip && !editingDetails) {
      populateDraftFromTrip(selectedTrip);
    }
  }, [selectedTrip, editingDetails, populateDraftFromTrip]);

  const handlePlanTripHere = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await createSavedTrip({
        placeId: place.id,
        placeName: place.name,
        whatToCarry: place.whatToCarry,
      });
      setTrips((prev) => [created, ...prev]);
      setSelectedTripId(created.id);
      populateDraftFromTrip(created);
      setEditingDetails(true);
      onNotify?.('Trip created.');
    } catch (err: any) {
      onNotify?.(err?.message || 'Could not create trip.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrip || savingDetails) return;

    const cleanTitle = draftTitle.trim();
    if (!cleanTitle) {
      setDetailsError('Please enter a trip title.');
      return;
    }
    if (cleanTitle.length > 80) {
      setDetailsError('Title cannot exceed 80 characters.');
      return;
    }
    if (draftStartDate && draftEndDate && draftEndDate < draftStartDate) {
      setDetailsError('End date cannot be before the start date.');
      return;
    }
    if (draftNotes.length > 1500) {
      setDetailsError('Notes cannot exceed 1500 characters.');
      return;
    }

    setSavingDetails(true);
    setDetailsError(null);
    try {
      const updated = await updateSavedTrip({
        id: selectedTrip.id,
        title: cleanTitle,
        startDate: draftStartDate || null,
        endDate: draftEndDate || null,
        notes: draftNotes,
        packing: selectedTrip.packing,
      });
      setTrips((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setEditingDetails(false);
      onNotify?.('Trip saved.');
    } catch (err: any) {
      setDetailsError(err?.message || 'Could not save trip changes.');
    } finally {
      setSavingDetails(false);
    }
  };

  const persistPackingList = async (trip: SavedTrip, nextPacking: PackingItem[]) => {
    const previousTrips = trips;
    setPackingBusy(true);
    setTrips((prev) =>
      prev.map((t) => (t.id === trip.id ? { ...t, packing: nextPacking } : t))
    );

    try {
      const updated = await updateSavedTrip({
        id: trip.id,
        packing: nextPacking,
      });
      setTrips((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err: any) {
      setTrips(previousTrips);
      onNotify?.(err?.message || 'Could not update packing checklist.');
    } finally {
      setPackingBusy(false);
    }
  };

  const handleTogglePackingItem = (idx: number) => {
    if (!selectedTrip || packingBusy) return;
    const next = selectedTrip.packing.map((item, i) =>
      i === idx ? { ...item, done: !item.done } : item
    );
    persistPackingList(selectedTrip, next);
  };

  const handleAddPackingItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrip || packingBusy) return;
    const clean = newPackingText.trim();
    if (!clean) return;
    const next = [...selectedTrip.packing, { text: clean, done: false }];
    setNewPackingText('');
    persistPackingList(selectedTrip, next);
  };

  const handleStartRename = (idx: number) => {
    if (!selectedTrip) return;
    setRenamingIndex(idx);
    setRenameDraft(selectedTrip.packing[idx]?.text || '');
  };

  const handleSaveRename = (idx: number) => {
    if (!selectedTrip || packingBusy) return;
    const clean = renameDraft.trim();
    if (!clean) return;
    const next = selectedTrip.packing.map((item, i) =>
      i === idx ? { ...item, text: clean } : item
    );
    setRenamingIndex(null);
    setRenameDraft('');
    persistPackingList(selectedTrip, next);
  };

  const handleRemovePackingItem = (idx: number) => {
    if (!selectedTrip || packingBusy) return;
    const next = selectedTrip.packing.filter((_, i) => i !== idx);
    if (renamingIndex === idx) {
      setRenamingIndex(null);
      setRenameDraft('');
    }
    persistPackingList(selectedTrip, next);
  };

  const handleConfirmDeleteTrip = async () => {
    if (!deleteTarget || deletingTrip) return;
    const targetId = deleteTarget.id;
    setDeletingTrip(true);
    setDeleteError(null);
    try {
      await deleteSavedTrip(targetId);
      const remaining = trips.filter((t) => t.id !== targetId);
      setTrips(remaining);
      if (selectedTripId === targetId) {
        setSelectedTripId(remaining[0]?.id ?? null);
        setEditingDetails(false);
      }
      setDeleteTarget(null);
      onNotify?.('Trip deleted.');
    } catch (err: any) {
      setDeleteError(err?.message || 'Could not delete trip.');
    } finally {
      setDeletingTrip(false);
    }
  };

  const handlePrintPdf = () => {
    try {
      window.print();
    } catch {
      onNotify?.('Could not open print dialog.');
    }
  };

  const showBeforeYouGo = Boolean(
    selectedTrip && isWithinNext7Days(selectedTrip.startDate, selectedTrip.endDate)
  );
  const packedCount = selectedTrip
    ? selectedTrip.packing.filter((i) => i.done).length
    : 0;
  const totalPacking = selectedTrip ? selectedTrip.packing.length : 0;

  return (
    <div className="space-y-4 min-w-0">
      {/* Top Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={creating}
          onClick={handlePlanTripHere}
          className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-xs sm:text-sm font-semibold shadow-sm hover:opacity-95 inline-flex items-center gap-2 disabled:opacity-60"
        >
          {creating ? (
            <span className="material-symbols-outlined text-[18px] animate-spin" aria-hidden="true">
              progress_activity
            </span>
          ) : (
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
          )}
          <span>{creating ? 'Creating trip...' : 'Plan a trip here'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/my-trips"
            className="min-h-[44px] px-4 py-2 rounded-full bg-surface-container-low border border-outline-variant/35 text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              luggage
            </span>
            <span>All my trips</span>
          </Link>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="min-h-[44px] px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs font-semibold hover:opacity-95 inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              print
            </span>
            <span>Print or save as PDF</span>
          </button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-3 animate-pulse" aria-label="Loading trips">
          <div className="h-24 rounded-2xl bg-surface-container-high" />
          <div className="h-44 rounded-2xl bg-surface-container-high" />
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[30px] text-error" aria-hidden="true">
            error_outline
          </span>
          <p className="font-body-md text-sm text-on-surface font-medium max-w-md">
            {error}
          </p>
          <button
            type="button"
            onClick={loadTrips}
            className="min-h-[44px] px-5 py-2 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && trips.length === 0 && (
        <div className="p-6 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-secondary-container/50 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
              luggage
            </span>
          </div>
          <div className="space-y-1 max-w-sm">
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              No trips planned here yet
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              Tap "Plan a trip here" to set your dates, write notes, and get a ready-to-tick packing checklist.
            </p>
          </div>
        </div>
      )}

      {/* Multiple Trips Selector (if user has more than 1 trip for this place) */}
      {!loading && !error && trips.length > 1 && (
        <div className="no-print space-y-2">
          <p className="text-xs font-semibold text-on-surface-variant px-1">
            Your trips for {place.name} ({trips.length})
          </p>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5">
            {trips.map((trip) => {
              const active = selectedTrip?.id === trip.id;
              return (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => {
                    setSelectedTripId(trip.id);
                    setEditingDetails(false);
                    setRenamingIndex(null);
                  }}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-left border transition-colors shrink-0 max-w-[230px] ${
                    active
                      ? 'bg-primary text-on-primary border-primary shadow-sm'
                      : 'bg-surface-container-low text-on-surface border-outline-variant/30 hover:bg-surface-container'
                  }`}
                >
                  <p className="text-xs font-bold truncate">{trip.title}</p>
                  <p
                    className={`text-[11px] truncate ${
                      active ? 'text-on-primary/80' : 'text-on-surface-variant'
                    }`}
                  >
                    {formatTripDateRange(trip.startDate, trip.endDate)}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Selected Trip Card */}
      {!loading && !error && selectedTrip && (
        <div className="space-y-4">
          {/* Before You Go (Next 7 Days) */}
          {showBeforeYouGo && (
            <section className="p-4 rounded-2xl bg-tertiary-fixed/50 border border-tertiary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print-avoid-break">
              <div className="flex items-start gap-2.5 min-w-0">
                <span
                  className="material-symbols-outlined text-[22px] text-tertiary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  notifications_active
                </span>
                <div className="min-w-0 space-y-0.5">
                  <h3 className="font-headline-sm text-sm sm:text-base font-bold text-on-tertiary-fixed">
                    Before you go
                  </h3>
                  <p className="text-xs sm:text-sm text-on-tertiary-fixed/90">
                    Check the official website for closures, fees and permit rules.
                  </p>
                </div>
              </div>
              {place.officialUrl && (
                <a
                  href={place.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print min-h-[44px] px-4 py-2 rounded-full bg-tertiary text-on-tertiary font-label-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 hover:opacity-95"
                >
                  <span>Official website</span>
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    open_in_new
                  </span>
                </a>
              )}
            </section>
          )}

          {/* Trip Header / Details / Edit Form */}
          <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-4 print-avoid-break">
            {!editingDetails ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="font-headline-sm text-lg font-bold text-on-surface break-words">
                      {selectedTrip.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-secondary font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                        calendar_month
                      </span>
                      <span>{formatTripDateRange(selectedTrip.startDate, selectedTrip.endDate)}</span>
                    </p>
                  </div>

                  <div className="no-print flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        populateDraftFromTrip(selectedTrip);
                        setEditingDetails(true);
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-full bg-surface-container-low border border-outline-variant/35 text-on-surface text-xs font-semibold hover:bg-surface-container inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                        edit
                      </span>
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(selectedTrip);
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-full bg-error-container/35 text-error text-xs font-semibold hover:bg-error-container/55 inline-flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                        delete
                      </span>
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                {selectedTrip.notes ? (
                  <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1">
                    <p className="text-[11px] font-semibold text-on-surface-variant">Trip notes</p>
                    <p className="text-xs sm:text-sm text-on-surface whitespace-pre-line break-words leading-relaxed">
                      {selectedTrip.notes}
                    </p>
                  </div>
                ) : (
                  <p className="no-print text-xs text-on-surface-variant">
                    Tap Edit to add trip dates and notes.
                  </p>
                )}
              </>
            ) : (
              <form onSubmit={handleSaveDetails} className="no-print space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline-sm text-base font-bold text-on-surface">
                    Edit trip details
                  </h3>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="trip-title-input"
                      className="font-label-md text-xs font-semibold text-on-surface"
                    >
                      Trip title
                    </label>
                    <span className="text-[11px] text-on-surface-variant tabular-nums">
                      {draftTitle.length}/80
                    </span>
                  </div>
                  <input
                    id="trip-title-input"
                    type="text"
                    required
                    maxLength={80}
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder={`Trip to ${place.name}`}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="trip-start-date"
                      className="block font-label-md text-xs font-semibold text-on-surface mb-1"
                    >
                      Start date
                    </label>
                    <input
                      id="trip-start-date"
                      type="date"
                      value={draftStartDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftStartDate(val);
                        if (draftEndDate && val && draftEndDate < val) {
                          setDraftEndDate(val);
                        }
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="trip-end-date"
                      className="block font-label-md text-xs font-semibold text-on-surface mb-1"
                    >
                      End date
                    </label>
                    <input
                      id="trip-end-date"
                      type="date"
                      min={draftStartDate || undefined}
                      value={draftEndDate}
                      onChange={(e) => setDraftEndDate(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="trip-notes-input"
                      className="font-label-md text-xs font-semibold text-on-surface"
                    >
                      Notes
                    </label>
                    <span className="text-[11px] text-on-surface-variant tabular-nums">
                      {draftNotes.length}/1500
                    </span>
                  </div>
                  <textarea
                    id="trip-notes-input"
                    rows={4}
                    maxLength={1500}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    placeholder="Gate timings, permit numbers, driver contact, or stay details..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:border-primary resize-y"
                  />
                </div>

                {detailsError && (
                  <p className="text-xs text-error font-medium">{detailsError}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingDetails}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {savingDetails && (
                      <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">
                        progress_activity
                      </span>
                    )}
                    <span>{savingDetails ? 'Saving...' : 'Save changes'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingDetails}
                    onClick={() => {
                      populateDraftFromTrip(selectedTrip);
                      setEditingDetails(false);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-surface-container-high text-on-surface text-xs sm:text-sm font-semibold disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Packing Checklist */}
          <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                  checklist
                </span>
                <h3 className="font-headline-sm text-base font-bold text-on-surface">
                  Packing checklist
                </h3>
              </div>
              <span className="text-xs font-semibold text-on-surface-variant tabular-nums">
                {packedCount} of {totalPacking} packed
              </span>
            </div>

            {totalPacking > 0 && (
              <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                <div
                  className="h-full bg-secondary transition-all duration-300"
                  style={{
                    width: `${totalPacking > 0 ? Math.round((packedCount / totalPacking) * 100) : 0}%`,
                  }}
                />
              </div>
            )}

            {selectedTrip.packing.length === 0 ? (
              <p className="text-xs sm:text-sm text-on-surface-variant">
                No packing items yet. Add what you need below.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {selectedTrip.packing.map((item, idx) => {
                  const isRenaming = renamingIndex === idx;
                  return (
                    <li
                      key={`${idx}-${item.text}`}
                      className="rounded-xl bg-surface-container-low border border-outline-variant/20 px-2.5 py-1.5 flex items-center gap-2 min-w-0"
                    >
                      {!isRenaming ? (
                        <>
                          <button
                            type="button"
                            disabled={packingBusy}
                            onClick={() => handleTogglePackingItem(idx)}
                            className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 text-left"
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
                              className={`text-sm break-words min-w-0 ${
                                item.done
                                  ? 'line-through text-on-surface-variant'
                                  : 'text-on-surface'
                              }`}
                            >
                              {item.text}
                            </span>
                          </button>

                          <div className="no-print flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={packingBusy}
                              onClick={() => handleStartRename(idx)}
                              aria-label={`Rename ${item.text}`}
                              title="Rename item"
                              className="w-10 h-10 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-primary"
                            >
                              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                                edit
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={packingBusy}
                              onClick={() => handleRemovePackingItem(idx)}
                              aria-label={`Remove ${item.text}`}
                              title="Remove item"
                              className="w-10 h-10 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-error-container/30 hover:text-error"
                            >
                              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                                close
                              </span>
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="no-print flex-1 flex flex-wrap items-center gap-2 py-1 min-w-0">
                          <input
                            type="text"
                            maxLength={120}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveRename(idx);
                              } else if (e.key === 'Escape') {
                                setRenamingIndex(null);
                                setRenameDraft('');
                              }
                            }}
                            aria-label="Rename packing item"
                            className="flex-1 min-w-[140px] min-h-[40px] px-3 py-1.5 rounded-lg bg-surface border border-outline-variant/40 text-sm text-on-surface focus:outline-none focus:border-primary"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!renameDraft.trim() || packingBusy}
                              onClick={() => handleSaveRename(idx)}
                              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold disabled:opacity-50"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingIndex(null);
                                setRenameDraft('');
                              }}
                              className="min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs text-on-surface-variant font-medium"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <form onSubmit={handleAddPackingItem} className="no-print flex gap-2 pt-1">
              <input
                type="text"
                value={newPackingText}
                onChange={(e) => setNewPackingText(e.target.value)}
                maxLength={120}
                placeholder="Add item to pack..."
                aria-label="Add packing item"
                className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base sm:text-sm text-on-surface focus:outline-none focus:border-primary"
              />
              <button
                type="submit"
                disabled={!newPackingText.trim() || packingBusy}
                className="min-h-[44px] px-4 py-2 rounded-full bg-primary text-on-primary text-xs sm:text-sm font-semibold disabled:opacity-50 shrink-0"
              >
                Add
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Species I Want to See (from place_checklist) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm space-y-3 print-avoid-break">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary" aria-hidden="true">
              star
            </span>
            <h3 className="font-headline-sm text-base font-bold text-on-surface">
              Species I want to see
            </h3>
          </div>
          {onGoToSpeciesTab && (
            <button
              type="button"
              onClick={onGoToSpeciesTab}
              className="no-print text-xs font-semibold text-primary hover:underline min-h-[36px] px-1"
            >
              Browse Species
            </button>
          )}
        </div>

        {speciesLoading && (
          <div className="space-y-2 animate-pulse">
            <div className="h-12 rounded-xl bg-surface-container-high" />
            <div className="h-12 rounded-xl bg-surface-container-high" />
          </div>
        )}

        {!speciesLoading && speciesError && (
          <div className="p-3 rounded-xl bg-error-container/20 border border-error/25 flex items-center justify-between gap-2 text-xs">
            <span>{speciesError}</span>
            <button
              type="button"
              onClick={loadChecklistSpecies}
              className="px-3 py-1.5 rounded-full bg-primary text-on-primary font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {!speciesLoading && !speciesError && checklistSpecies.length === 0 && (
          <p className="text-xs sm:text-sm text-on-surface-variant">
            No species starred for this place yet. Tap the star in the Species tab to build your sightings wishlist.
          </p>
        )}

        {!speciesLoading && !speciesError && checklistSpecies.length > 0 && (
          <ul className="space-y-2">
            {checklistSpecies.map((sp) => (
              <li key={sp.taxonId}>
                <Link
                  to={getSpeciesRoute(sp.taxonId, sp.scientificName)}
                  className="p-3 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 flex items-center justify-between gap-3 min-w-0 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-on-surface truncate">
                      {sp.commonName || sp.scientificName}
                    </p>
                    {sp.scientificName && (
                      <p className="text-xs italic text-on-surface-variant truncate">
                        {sp.scientificName}
                      </p>
                    )}
                  </div>
                  {sp.seenOn && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/75 text-on-secondary-container text-[11px] font-semibold shrink-0">
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                        check_circle
                      </span>
                      <span>Seen {formatTripDate(sp.seenOn)}</span>
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Print-Only Safety Tips & Official Links for Complete PDF Trip Sheet */}
      {(place.safetyTips.length > 0 || place.officialUrl || place.bookingUrl) && (
        <div className="hidden print:block space-y-4">
          {place.safetyTips.length > 0 && (
            <section className="p-4 rounded-2xl border border-outline-variant/30 space-y-2 print-avoid-break">
              <h3 className="font-headline-sm text-base font-bold text-on-surface">
                Safety tips
              </h3>
              <ul className="space-y-1.5 text-sm text-on-surface list-disc pl-5">
                {place.safetyTips.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            </section>
          )}

          {(place.officialUrl || place.bookingUrl) && (
            <section className="p-4 rounded-2xl border border-outline-variant/30 space-y-1.5 print-avoid-break">
              <h3 className="font-headline-sm text-base font-bold text-on-surface">
                Official links
              </h3>
              {place.officialUrl && (
                <p className="text-xs text-on-surface break-all">
                  Official website: {place.officialUrl}
                </p>
              )}
              {place.bookingUrl && (
                <p className="text-xs text-on-surface break-all">
                  Book or get a permit: {place.bookingUrl}
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {/* Delete Trip Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingTrip) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete trip"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-surface-container p-6 shadow-2xl flex flex-col gap-4 text-center border border-outline-variant/30"
          >
            <div className="w-12 h-12 rounded-full bg-error-container text-on-error-container flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                delete
              </span>
            </div>
            <div className="space-y-1">
              <h3 className="font-headline-sm text-base font-bold text-on-surface">
                Delete this trip?
              </h3>
              <p className="text-xs sm:text-sm text-on-surface-variant">
                "{deleteTarget.title}" and its packing checklist will be permanently deleted.
              </p>
            </div>
            {deleteError && (
              <p className="text-xs text-error font-medium">{deleteError}</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={deletingTrip}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
                className="flex-1 min-h-[44px] rounded-full bg-surface-container-high text-on-surface text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingTrip}
                onClick={handleConfirmDeleteTrip}
                className="flex-1 min-h-[44px] rounded-full bg-error text-on-error text-sm font-bold disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {deletingTrip && (
                  <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">
                    progress_activity
                  </span>
                )}
                <span>{deletingTrip ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
