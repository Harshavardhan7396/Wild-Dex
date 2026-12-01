import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPromptCard } from '../components/auth/AuthPromptCard';
import {
  SavedTripWithPlace,
  fetchAllMySavedTrips,
} from '../services/placesService';
import { formatTripDateRange } from '../components/places/PlaceTripTab';

export const MyTripsPage: React.FC = () => {
  const { currentUser, loading: authLoading } = useAuth();
  const [trips, setTrips] = useState<SavedTripWithPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTrips = useCallback(async () => {
    if (!currentUser) {
      setTrips([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const list = await fetchAllMySavedTrips();
      setTrips(list);
    } catch (err: any) {
      setError(err?.message || 'Could not load your trips right now.');
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (authLoading) return;
    loadTrips();
  }, [authLoading, loadTrips]);

  if (!authLoading && !currentUser) {
    return (
      <div className="flex flex-col w-full max-w-3xl mx-auto px-3 sm:px-margin pb-12 pt-2">
        <AuthPromptCard
          title="Sign in to see your planned trips"
          description="Plan forest and park visits, track packing checklists, and review species you want to see."
          icon="luggage"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full min-w-0 max-w-4xl mx-auto px-3 sm:px-margin pb-12 pt-2 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <h1 className="font-headline-sm sm:font-headline-md text-primary font-bold">
            My trips
          </h1>
          <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant">
            All your planned forest and park visits in one place.
          </p>
        </div>

        <Link
          to="/places"
          className="min-h-[44px] px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-xs font-semibold hover:opacity-95 inline-flex items-center gap-1.5 shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            park
          </span>
          <span>Forest Guide</span>
        </Link>
      </div>

      {/* Loading Skeletons */}
      {loading && (
        <div className="space-y-3 animate-pulse" aria-label="Loading trips">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/20 space-y-3"
            >
              <div className="h-5 w-2/3 rounded bg-surface-container-high" />
              <div className="h-3.5 w-1/2 rounded bg-surface-container-high" />
              <div className="h-2.5 w-full rounded-full bg-surface-container-high" />
            </div>
          ))}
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
            className="min-h-[44px] px-5 py-2 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm"
          >
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && trips.length === 0 && (
        <div className="p-6 sm:p-8 rounded-3xl bg-surface-container-low border border-outline-variant/25 text-center flex flex-col items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-secondary-container/45 text-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
              luggage
            </span>
          </div>
          <div className="space-y-1 max-w-sm">
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              No trips yet
            </h2>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              Open any park or forest in Forest Guide and tap "Plan a trip here" to start packing.
            </p>
          </div>
          <Link
            to="/places"
            className="mt-1 min-h-[44px] px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <span>Explore Forest Guide</span>
          </Link>
        </div>
      )}

      {/* Trips List */}
      {!loading && !error && trips.length > 0 && (
        <div className="space-y-3">
          {trips.map((trip) => {
            const totalPacking = trip.packing.length;
            const donePacking = trip.packing.filter((i) => i.done).length;
            const pct = totalPacking > 0 ? Math.round((donePacking / totalPacking) * 100) : 0;
            const placeName = trip.place?.name || 'Wild place';
            const locationMeta = [trip.place?.district, trip.place?.state]
              .filter(Boolean)
              .join(', ');
            const destination = trip.place?.slug
              ? `/places/${encodeURIComponent(trip.place.slug)}?tab=trip&tripId=${encodeURIComponent(
                  trip.id
                )}`
              : '/places';

            return (
              <Link
                key={trip.id}
                to={destination}
                className="group block p-4 sm:p-5 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm hover:border-primary/40 hover:shadow-md transition-all space-y-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <div className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold text-on-surface group-hover:text-primary transition-colors break-words">
                      {trip.title}
                    </h2>
                    <p className="text-xs sm:text-sm font-semibold text-secondary truncate">
                      {placeName}
                      {locationMeta ? ` · ${locationMeta}` : ''}
                    </p>
                    <p className="text-xs text-on-surface-variant flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        calendar_month
                      </span>
                      <span>{formatTripDateRange(trip.startDate, trip.endDate)}</span>
                    </p>
                  </div>

                  <span
                    className="material-symbols-outlined text-[20px] text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 mt-1"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </div>

                {/* Packing Progress Bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
                    <span>Packing checklist</span>
                    <span className="font-semibold text-on-surface tabular-nums">
                      {donePacking} of {totalPacking} packed ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className="h-full bg-secondary transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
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
