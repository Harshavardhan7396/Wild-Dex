import React, { useState } from 'react';
import {
  FirebaseAlbum,
  createFirebaseAlbum,
} from '../../services/supabaseCollectionService';

interface CreateAlbumModalProps {
  open: boolean;
  userId: string;
  onClose: () => void;
  onCreated: (album: FirebaseAlbum) => void;
  onError?: (message: string) => void;
}

export const CreateAlbumModal: React.FC<CreateAlbumModalProps> = ({
  open,
  userId,
  onClose,
  onCreated,
  onError,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!open) return null;

  const handleClose = () => {
    if (submitting) return;
    setLocalError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!userId || !trimmedName || submitting) return;

    setSubmitting(true);
    setLocalError(null);
    try {
      const created = await createFirebaseAlbum({
        userId,
        name: trimmedName,
        description: description.trim(),
      });
      setName('');
      setDescription('');
      onCreated(created);
    } catch (err: any) {
      const msg = err?.message || 'Failed to create album.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Create Field Album"
      onClick={handleClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-surface rounded-3xl p-6 shadow-2xl flex flex-col gap-4 border border-outline-variant/30"
      >
        <div className="flex items-center justify-between pb-2 border-b border-outline-variant/20">
          <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Create Field Album
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="font-label-md text-xs font-bold text-on-surface">
            Album Name *
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Olympic Peninsula Rainforest"
            className="w-full p-2.5 rounded-xl bg-surface-container border border-outline-variant/40 text-on-surface font-body-sm text-sm"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="font-label-md text-xs font-bold text-on-surface">
            Description (Optional)
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Species recorded along the Hoh River trail..."
            rows={2}
            className="w-full p-2.5 rounded-xl bg-surface-container border border-outline-variant/40 text-on-surface font-body-sm text-xs resize-none"
          />
        </div>

        {localError && (
          <p className="font-body-sm text-xs text-error">{localError}</p>
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            className="flex-1 py-2.5 rounded-full bg-surface-container text-on-surface font-label-md font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="flex-1 py-2.5 rounded-full bg-primary text-on-primary font-label-md font-bold shadow-md disabled:opacity-50"
          >
            {submitting ? 'Creating...' : 'Create Album'}
          </button>
        </div>
      </form>
    </div>
  );
};
