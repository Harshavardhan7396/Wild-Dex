import React from 'react';
import { PHOTO_NOMINATION_CONFIRM_TEXT } from '../../services/photoOfTheDayService';

interface NominateConfirmModalProps {
  open: boolean;
  speciesName?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export const NominateConfirmModal: React.FC<NominateConfirmModalProps> = ({
  open,
  speciesName,
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Enter in Photo of the Day"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-surface-container-lowest border border-outline-variant/30 p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-primary/12 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              photo_camera
            </span>
          </div>
          <div className="min-w-0">
            <h3 className="font-headline-sm text-base font-bold text-on-surface">
              Enter in Photo of the Day
            </h3>
            {speciesName && (
              <p className="font-label-sm text-xs text-on-surface-variant truncate mt-0.5">
                {speciesName}
              </p>
            )}
          </div>
        </div>

        <p className="font-body-sm text-sm text-on-surface leading-relaxed">
          {PHOTO_NOMINATION_CONFIRM_TEXT}
        </p>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-error-container/30 border border-error/35 space-y-2"
          >
            <p className="font-body-sm text-xs text-error font-medium break-words">
              {error}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="px-3.5 py-1.5 rounded-full bg-error text-on-error font-label-sm text-xs font-semibold disabled:opacity-60"
            >
              {busy ? 'Retrying...' : 'Retry'}
            </button>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 min-h-[40px] rounded-full bg-surface-container text-on-surface font-label-sm text-xs font-semibold hover:bg-surface-container-high transition-colors disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="px-5 py-2 min-h-[40px] rounded-full bg-primary text-on-primary font-label-sm text-xs font-bold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60 flex items-center gap-1.5"
          >
            {busy && (
              <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden="true">
                progress_activity
              </span>
            )}
            <span>{busy ? 'Entering...' : 'Enter'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
