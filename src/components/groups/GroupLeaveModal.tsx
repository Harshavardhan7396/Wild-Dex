import React, { useEffect } from 'react';
import { InterestGroupItem } from '../../services/groupsService';

interface GroupLeaveModalProps {
  group: InterestGroupItem | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const GroupLeaveModal: React.FC<GroupLeaveModalProps> = ({
  group,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!group) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [group, busy, onCancel]);

  if (!group) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-group-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-surface p-6 shadow-2xl border border-outline-variant/30 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1.5">
          <h2
            id="leave-group-title"
            className="font-headline-sm text-lg text-on-surface font-bold"
          >
            Leave {group.name}?
          </h2>
          <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
            You will be removed from this group&apos;s member list. You can join again anytime.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-sm font-semibold transition-colors disabled:opacity-60"
          >
            Stay
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-full bg-error text-on-error font-label-md text-sm font-semibold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60"
          >
            {busy ? 'Leaving...' : 'Leave group'}
          </button>
        </div>
      </div>
    </div>
  );
};
