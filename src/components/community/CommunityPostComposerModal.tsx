import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import {
  CollectionItem,
  getSupabaseUserCollection,
} from '../../services/supabaseCollectionService';
import {
  COMMUNITY_POST_CREATED_EVENT,
  CommunityPost,
  PostVisibility,
  containsExactCoordinates,
  createCommunityPost,
} from '../../services/communityService';
import { useMobileKeyboardViewport } from '../../hooks/useMobileKeyboardViewport';

export interface CommunityPostComposerModalProps {
  open: boolean;
  defaultPlaceLabel?: string;
  onClose: () => void;
  onPosted?: (post: CommunityPost) => void;
}

const POST_CATEGORIES: { value: string; label: string }[] = [
  { value: '', label: 'Select category (optional)' },
  { value: 'birds', label: 'Birds' },
  { value: 'mammals', label: 'Mammals' },
  { value: 'insects', label: 'Insects & Spiders' },
  { value: 'plants', label: 'Plants & Trees' },
  { value: 'fungi', label: 'Fungi & Mushrooms' },
  { value: 'reptiles', label: 'Reptiles' },
  { value: 'amphibians', label: 'Amphibians' },
  { value: 'marine', label: 'Marine & Aquatic' },
  { value: 'other', label: 'Other' },
];

export const CommunityPostComposerModal: React.FC<CommunityPostComposerModalProps> = ({
  open,
  defaultPlaceLabel = '',
  onClose,
  onPosted,
}) => {
  const { currentUser, setAuthModalOpen } = useAuth();

  const [composerMode, setComposerMode] = useState<'collection' | 'upload'>('collection');
  const [collectionItems, setCollectionItems] = useState<CollectionItem[]>([]);
  const [collectionLoading, setCollectionLoading] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string>('');
  const [speciesNameInput, setSpeciesNameInput] = useState('');
  const [scientificNameInput, setScientificNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [captionInput, setCaptionInput] = useState('');
  const [placeLabelInput, setPlaceLabelInput] = useState('');
  const [visibilityInput, setVisibilityInput] = useState<PostVisibility>('public');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { isMobile, viewportHeight, viewportOffsetTop, handleFocusScrollIntoView } =
    useMobileKeyboardViewport(open);

  useEffect(() => {
    return () => {
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
      }
    };
  }, [uploadedPreviewUrl]);

  useEffect(() => {
    if (!open) return;

    if (!currentUser) {
      onClose();
      setAuthModalOpen(true);
      return;
    }

    let cancelled = false;
    setError(null);
    setCaptionInput('');
    setVisibilityInput('public');
    setPlaceLabelInput(defaultPlaceLabel || '');
    setUploadedFile(null);
    setUploadedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });

    setCollectionLoading(true);
    setCollectionError(null);
    getSupabaseUserCollection(currentUser.id)
      .then((items) => {
        if (cancelled) return;
        setCollectionItems(items);
        if (items.length > 0) {
          setComposerMode('collection');
          setSelectedCollectionId(items[0].id);
          setSpeciesNameInput(items[0].commonName);
          setScientificNameInput(items[0].scientificName);
          setCategoryInput(items[0].category || '');
        } else {
          setComposerMode('upload');
          setSelectedCollectionId('');
          setSpeciesNameInput('');
          setScientificNameInput('');
          setCategoryInput('');
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        console.error('Could not load collection items for composer:', err);
        setCollectionError(err?.message || 'Could not load your collection items.');
        setComposerMode('upload');
      })
      .finally(() => {
        if (!cancelled) setCollectionLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, currentUser?.id, defaultPlaceLabel]);

  const selectedCollectionItem = useMemo(
    () => collectionItems.find((item) => item.id === selectedCollectionId) || null,
    [collectionItems, selectedCollectionId]
  );

  if (!open || !currentUser) return null;

  const handleRequestClose = () => {
    if (submitting) return;
    setError(null);
    setUploadedFile(null);
    if (uploadedPreviewUrl) {
      URL.revokeObjectURL(uploadedPreviewUrl);
      setUploadedPreviewUrl('');
    }
    onClose();
  };

  const handleSelectCollectionItem = (item: CollectionItem) => {
    setSelectedCollectionId(item.id);
    setSpeciesNameInput(item.commonName);
    setScientificNameInput(item.scientificName);
    setCategoryInput(item.category || '');
    setError(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file (JPG, PNG, or WebP).');
      return;
    }
    if (uploadedPreviewUrl) URL.revokeObjectURL(uploadedPreviewUrl);
    setUploadedFile(file);
    setUploadedPreviewUrl(URL.createObjectURL(file));
    setError(null);
  };

  const handlePublishPost = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submitting) return;

    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }

    setError(null);

    const photoSource: File | string | null =
      composerMode === 'collection'
        ? selectedCollectionItem?.photoUrl || null
        : uploadedFile;

    if (!photoSource) {
      setError(
        composerMode === 'collection'
          ? 'Please pick one of your collection items or upload a photo.'
          : 'Please upload a photo to share.'
      );
      return;
    }

    if (!speciesNameInput.trim()) {
      setError('Please enter the species or animal name.');
      return;
    }

    if (!captionInput.trim()) {
      setError('Please add a short caption about what you spotted.');
      return;
    }

    if (captionInput.trim().length > 500) {
      setError('Caption must be 500 characters or fewer.');
      return;
    }

    if (containsExactCoordinates(placeLabelInput)) {
      setError(
        'Please use a general place name (like a city or park) instead of exact coordinates.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const createdPost = await createCommunityPost({
        userId: currentUser.id,
        collectionItemId:
          composerMode === 'collection' ? selectedCollectionItem?.id || null : null,
        speciesName: speciesNameInput.trim(),
        scientificName: scientificNameInput.trim(),
        category: categoryInput.trim(),
        caption: captionInput.trim(),
        placeLabel: placeLabelInput.trim(),
        photoSource,
        visibility: visibilityInput,
      });

      setUploadedFile(null);
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
        setUploadedPreviewUrl('');
      }
      setCaptionInput('');
      setSpeciesNameInput('');
      setScientificNameInput('');
      setCategoryInput('');

      window.dispatchEvent(
        new CustomEvent(COMMUNITY_POST_CREATED_EVENT, { detail: createdPost })
      );
      onPosted?.(createdPost);
    } catch (err: any) {
      console.error('Publish post error:', err);
      setError(err?.message || 'Could not publish your post. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const mobileSheetStyle: React.CSSProperties | undefined =
    isMobile && viewportHeight
      ? {
          height: `${viewportHeight}px`,
          marginTop: `${viewportOffsetTop}px`,
        }
      : undefined;

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-xs flex items-start md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="New post"
      onClick={handleRequestClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={mobileSheetStyle}
        className="w-full h-[100dvh] md:h-auto md:max-w-lg bg-surface md:rounded-3xl md:p-6 shadow-2xl md:border md:border-outline-variant/25 md:max-h-[90dvh] flex flex-col md:block overflow-hidden md:overflow-y-auto"
      >
        {/* Mobile Fixed Top Bar (< 768px) */}
        <div className="flex md:hidden items-center justify-between gap-2 px-3 py-2.5 border-b border-outline-variant/20 bg-surface shrink-0 pt-safe">
          <button
            type="button"
            disabled={submitting}
            onClick={handleRequestClose}
            className="min-h-[44px] px-2.5 rounded-full text-sm font-medium text-on-surface-variant hover:bg-surface-container active:scale-95 transition-all disabled:opacity-50"
          >
            Cancel
          </button>
          <h2 className="font-headline-sm text-base text-on-surface font-bold truncate text-center">
            New post
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePublishPost()}
            className="min-h-[44px] px-3 rounded-full text-sm font-bold text-primary hover:bg-primary/10 active:scale-95 transition-all disabled:opacity-60 inline-flex items-center justify-center gap-1"
          >
            {submitting && (
              <span className="material-symbols-outlined text-[16px] animate-spin">
                progress_activity
              </span>
            )}
            <span>{submitting ? 'Posting' : 'Post'}</span>
          </button>
        </div>

        {/* Desktop Header (>= 768px) */}
        <div className="hidden md:flex items-center justify-between gap-2 pb-3 border-b border-outline-variant/20">
          <h2 className="font-headline-sm text-headline-sm text-primary font-bold">
            New post
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={handleRequestClose}
            aria-label="Close composer"
            className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Scrollable Middle Form */}
        <form
          id="community-post-composer-form"
          onSubmit={handlePublishPost}
          onFocusCapture={handleFocusScrollIntoView}
          className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-24 md:px-0 md:pt-4 md:pb-0 md:overflow-visible flex flex-col gap-3.5"
        >
          {/* Source Mode Switch */}
          <div className="flex bg-surface-container-low p-1 rounded-full gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setComposerMode('collection');
                if (selectedCollectionItem) {
                  setSpeciesNameInput(selectedCollectionItem.commonName);
                  setScientificNameInput(selectedCollectionItem.scientificName);
                  setCategoryInput(selectedCollectionItem.category || '');
                }
              }}
              className={`flex-1 py-1.5 px-3 rounded-full font-label-md text-label-md transition-all ${
                composerMode === 'collection'
                  ? 'bg-surface-container-lowest text-primary font-bold shadow-sm'
                  : 'text-on-surface-variant'
              }`}
            >
              From My Collection
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('upload')}
              className={`flex-1 py-1.5 px-3 rounded-full font-label-md text-label-md transition-all ${
                composerMode === 'upload'
                  ? 'bg-surface-container-lowest text-primary font-bold shadow-sm'
                  : 'text-on-surface-variant'
              }`}
            >
              Upload Photo
            </button>
          </div>

          {composerMode === 'collection' ? (
            <div className="flex flex-col gap-2">
              <label className="font-label-md text-label-md text-on-surface font-semibold">
                Pick a saved discovery
              </label>
              {collectionLoading ? (
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Loading your collection...
                </p>
              ) : collectionError ? (
                <p className="font-body-sm text-body-sm text-error">{collectionError}</p>
              ) : collectionItems.length === 0 ? (
                <div className="p-3 rounded-xl bg-surface-container text-body-sm text-on-surface-variant flex items-center justify-between gap-2">
                  <span>No saved items in your collection yet.</span>
                  <button
                    type="button"
                    onClick={() => setComposerMode('upload')}
                    className="text-primary font-semibold shrink-0"
                  >
                    Upload photo instead
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                  {collectionItems.map((item) => {
                    const isSelected = item.id === selectedCollectionId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectCollectionItem(item)}
                        className={`text-left rounded-xl overflow-hidden border transition-all ${
                          isSelected
                            ? 'border-primary ring-2 ring-primary/40 bg-primary-container/20'
                            : 'border-outline-variant/25 bg-surface-container-low hover:border-primary/50'
                        }`}
                      >
                        <div className="aspect-[4/3] w-full bg-surface-container overflow-hidden">
                          <img
                            src={item.photoUrl}
                            alt={item.commonName}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="px-2 py-1.5 font-label-sm text-[11px] font-semibold text-on-surface truncate">
                          {item.commonName}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <label className="font-label-md text-label-md text-on-surface font-semibold">
                Photo (resized to 1280px max)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
              {uploadedPreviewUrl ? (
                <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-surface-container">
                  <img
                    src={uploadedPreviewUrl}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute bottom-2 right-2 px-3 py-1.5 rounded-full bg-surface/90 text-on-surface font-label-sm font-semibold shadow-sm"
                  >
                    Change Photo
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-8 rounded-xl border-2 border-dashed border-outline-variant hover:border-primary bg-surface-container-low flex flex-col items-center gap-1.5 text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[28px]">add_photo_alternate</span>
                  <span className="font-label-md text-label-md font-semibold">
                    Choose a photo from device
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Species Name */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="composer-species-name"
              className="font-label-md text-label-md text-on-surface font-semibold"
            >
              Species or animal name
            </label>
            <input
              id="composer-species-name"
              type="text"
              required
              value={speciesNameInput}
              onChange={(e) => setSpeciesNameInput(e.target.value)}
              placeholder="e.g. Red Fox, Monarch Butterfly, Coast Redwood"
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low text-on-surface border border-outline-variant/30 text-base md:text-sm focus:outline-none focus:border-primary"
            />
          </div>

          {/* Optional Category */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="composer-category"
              className="font-label-md text-label-md text-on-surface font-semibold"
            >
              Category
            </label>
            <select
              id="composer-category"
              value={categoryInput}
              onChange={(e) => setCategoryInput(e.target.value)}
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low text-on-surface border border-outline-variant/30 text-base md:text-sm focus:outline-none focus:border-primary"
            >
              {POST_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>

          {/* Caption */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="composer-caption"
                className="font-label-md text-label-md text-on-surface font-semibold"
              >
                Caption
              </label>
              <span
                className={`font-label-sm text-label-sm tabular-nums ${
                  captionInput.length >= 480
                    ? 'text-error font-semibold'
                    : 'text-on-surface-variant'
                }`}
              >
                {captionInput.length}/500
              </span>
            </div>
            <textarea
              id="composer-caption"
              rows={3}
              maxLength={500}
              required
              value={captionInput}
              onChange={(e) => setCaptionInput(e.target.value.slice(0, 500))}
              placeholder="What did you notice?"
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low text-on-surface border border-outline-variant/30 text-base md:text-sm focus:outline-none focus:border-primary resize-none"
            />
          </div>

          {/* General Place Name */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="composer-place"
              className="font-label-md text-label-md text-on-surface font-semibold"
            >
              General place name
            </label>
            <input
              id="composer-place"
              type="text"
              value={placeLabelInput}
              onChange={(e) => setPlaceLabelInput(e.target.value)}
              placeholder="e.g. Portland, OR or Local River Trail"
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low text-on-surface border border-outline-variant/30 text-base md:text-sm focus:outline-none focus:border-primary"
            />
            <span className="font-label-sm text-[11px] text-on-surface-variant">
              Use a city, park, or general area — never exact coordinates.
            </span>
          </div>

          {/* Visibility */}
          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md text-on-surface font-semibold">
              Who can see this?
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setVisibilityInput('public')}
                className={`flex-1 py-2.5 px-3 min-h-[44px] rounded-xl border font-label-md text-label-md font-semibold transition-all ${
                  visibilityInput === 'public'
                    ? 'border-primary bg-primary-container/30 text-primary'
                    : 'border-outline-variant/30 bg-surface-container-low text-on-surface-variant'
                }`}
              >
                Public
              </button>
              <button
                type="button"
                onClick={() => setVisibilityInput('followers')}
                className={`flex-1 py-2.5 px-3 min-h-[44px] rounded-xl border font-label-md text-label-md font-semibold transition-all ${
                  visibilityInput === 'followers'
                    ? 'border-primary bg-primary-container/30 text-primary'
                    : 'border-outline-variant/30 bg-surface-container-low text-on-surface-variant'
                }`}
              >
                Followers only
              </button>
            </div>
          </div>

          {/* Desktop Error Banner + Retry */}
          {error && (
            <div
              role="alert"
              className="hidden md:flex p-3 rounded-xl bg-error-container/30 border border-error/30 items-center justify-between gap-2 text-error font-body-sm text-body-sm"
            >
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handlePublishPost()}
                className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-xs font-bold shrink-0 disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          )}

          {/* Desktop Footer Actions (>= 768px) */}
          <div className="hidden md:flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleRequestClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-full bg-surface-container text-on-surface font-label-md font-semibold disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-full bg-primary text-on-primary font-label-md font-semibold shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
            >
              {submitting && (
                <span className="material-symbols-outlined text-[16px] animate-spin">
                  progress_activity
                </span>
              )}
              <span>{submitting ? 'Posting...' : 'Post'}</span>
            </button>
          </div>
        </form>

        {/* Mobile Sticky Bottom Bar (< 768px) */}
        <div
          className="md:hidden shrink-0 border-t border-outline-variant/25 bg-surface px-4 pt-3 space-y-2.5"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        >
          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-error-container/30 border border-error/30 flex items-center justify-between gap-2 text-xs text-error font-medium"
            >
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handlePublishPost()}
                className="px-3 py-1 rounded-full bg-error text-on-error font-label-sm text-xs font-bold shrink-0 disabled:opacity-60"
              >
                Retry
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePublishPost()}
            className="w-full min-h-[44px] py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-md hover:opacity-95 transition-opacity disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {submitting && (
              <span className="material-symbols-outlined text-[18px] animate-spin">
                progress_activity
              </span>
            )}
            <span>{submitting ? 'Posting...' : 'Post'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
