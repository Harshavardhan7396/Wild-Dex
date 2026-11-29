import React from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../common/Avatar';
import type { FollowRequestItem } from '../../services/notificationsService';

interface FollowRequestsListViewProps {
  requests: FollowRequestItem[];
  loading?: boolean;
  error?: string | null;
  busyIds?: Record<string, boolean>;
  actionError?: string | null;
  statusMessage?: string | null;
  onRetry?: () => void;
  onConfirm: (req: FollowRequestItem) => void;
  onDelete: (req: FollowRequestItem) => void;
  onBack: () => void;
  onNavigateProfile?: () => void;
}

export const FollowRequestsListView: React.FC<FollowRequestsListViewProps> = ({
  requests,
  loading = false,
  error = null,
  busyIds = {},
  actionError = null,
  statusMessage = null,
  onRetry,
  onConfirm,
  onDelete,
  onBack,
  onNavigateProfile,
}) => {
  return (
    <div className="flex flex-col w-full">
      {/* Sub-header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline-variant/20">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface hover:bg-surface-container-high transition-colors shrink-0"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back</span>
        </button>
        <h2 className="font-headline-sm text-base sm:text-headline-sm font-bold text-on-surface truncate">
          Follow requests{requests.length > 0 ? ` (${requests.length})` : ''}
        </h2>
        <div className="w-10 shrink-0" />
      </div>

      {statusMessage && (
        <div className="mt-3 px-3.5 py-2 rounded-xl bg-primary/10 border border-primary/25 text-xs font-semibold text-on-surface flex items-center gap-2">
          <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
            check_circle
          </span>
          <span className="truncate">{statusMessage}</span>
        </div>
      )}

      {actionError && (
        <div className="mt-3 px-3.5 py-2 rounded-xl bg-error-container/30 border border-error/30 text-xs font-medium text-error">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="space-y-3 pt-4 animate-pulse" aria-label="Loading follow requests">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex items-center justify-between gap-2.5 py-1.5">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-11 h-11 rounded-full bg-surface-container-high shrink-0" />
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="h-3.5 w-28 rounded bg-surface-container-high" />
                  <div className="h-3 w-20 rounded bg-surface-container-high" />
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="h-8 w-16 rounded-full bg-surface-container-high" />
                <div className="h-8 w-16 rounded-full bg-surface-container-high" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="my-4 p-6 rounded-2xl bg-error-container/25 border border-error/30 text-center flex flex-col items-center gap-2.5">
          <span className="material-symbols-outlined text-[28px] text-error">
            error_outline
          </span>
          <p className="font-body-sm text-sm text-on-surface font-medium">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold"
            >
              Retry
            </button>
          )}
        </div>
      ) : requests.length === 0 ? (
        <div className="py-12 px-4 text-center flex flex-col items-center gap-2">
          <span className="material-symbols-outlined text-[36px] text-on-surface-variant">
            person_add_disabled
          </span>
          <p className="font-body-md text-sm text-on-surface-variant">
            No pending follow requests.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-outline-variant/15 pt-1" aria-label="Follow requests">
          {requests.map((req) => {
            const isBusy = Boolean(busyIds[req.requesterId]);
            return (
              <li
                key={req.requesterId || req.username}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 py-3"
              >
                <Link
                  to={`/u/${encodeURIComponent(req.username)}`}
                  onClick={onNavigateProfile}
                  className="flex items-center gap-3 min-w-0 flex-1 group"
                >
                  <Avatar
                    src={req.avatarUrl}
                    name={req.displayName || req.username}
                    alt={req.username}
                    size="md"
                    ring
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-label-md text-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                      {req.username}
                    </p>
                    {req.displayName && (
                      <p className="font-body-sm text-xs text-on-surface-variant truncate">
                        {req.displayName}
                      </p>
                    )}
                  </div>
                </Link>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onConfirm(req);
                    }}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-primary text-on-primary font-label-sm text-xs font-semibold hover:opacity-95 transition-opacity disabled:opacity-60"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onDelete(req);
                    }}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-surface-container text-on-surface border border-outline-variant/40 hover:bg-surface-container-high font-label-sm text-xs font-semibold transition-colors disabled:opacity-60"
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
