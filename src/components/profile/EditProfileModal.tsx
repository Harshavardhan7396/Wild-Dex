import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '../common/Avatar';
import {
  UpdateMyProfileResult,
  updateMyProfile,
} from '../../services/publicProfileService';
import { useMobileKeyboardViewport } from '../../hooks/useMobileKeyboardViewport';

interface EditProfileModalProps {
  open: boolean;
  userId: string;
  initialUsername: string;
  initialDisplayName: string;
  initialBio: string;
  initialAvatarUrl: string;
  onClose: () => void;
  onSaved: (result: UpdateMyProfileResult) => void;
}

const CROP_VIEWPORT_PX = 240;
const OUTPUT_SIZE_PX = 512;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

async function renderSquareAvatar512Jpeg(params: {
  imageUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): Promise<Blob> {
  const { imageUrl, naturalWidth, naturalHeight, zoom, offsetX, offsetY } = params;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not read selected image.'));
    el.src = imageUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_SIZE_PX;
  canvas.height = OUTPUT_SIZE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare image cropper.');
  }

  // Base cover scale in CROP_VIEWPORT_PX square
  const baseScale = Math.max(
    CROP_VIEWPORT_PX / naturalWidth,
    CROP_VIEWPORT_PX / naturalHeight
  );
  const effectiveScale = baseScale * zoom;

  const displayedW = naturalWidth * effectiveScale;
  const displayedH = naturalHeight * effectiveScale;

  // Center + offset in viewport pixels, then map to OUTPUT_SIZE_PX
  const ratio = OUTPUT_SIZE_PX / CROP_VIEWPORT_PX;
  const drawW = displayedW * ratio;
  const drawH = displayedH * ratio;
  const drawX = (OUTPUT_SIZE_PX - drawW) / 2 + offsetX * ratio;
  const drawY = (OUTPUT_SIZE_PX - drawH) / 2 + offsetY * ratio;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, OUTPUT_SIZE_PX, OUTPUT_SIZE_PX);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not compress profile photo.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      0.86
    );
  });
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  open,
  userId,
  initialUsername,
  initialDisplayName,
  initialBio,
  initialAvatarUrl,
  onClose,
  onSaved,
}) => {
  const [username, setUsername] = useState(initialUsername);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [bio, setBio] = useState(initialBio);

  // Photo state
  const [removePhoto, setRemovePhoto] = useState(false);
  const [croppedBlob, setCroppedBlob] = useState<Blob | null>(null);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string>('');

  // Square cropper sub-view state
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [cropNaturalSize, setCropNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [croppingBusy, setCroppingBusy] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const { isMobile, viewportHeight, viewportOffsetTop, handleFocusScrollIntoView } =
    useMobileKeyboardViewport(open);

  // Reset form values whenever modal opens
  useEffect(() => {
    if (open) {
      setUsername(initialUsername || '');
      setDisplayName(initialDisplayName || '');
      setBio((initialBio || '').slice(0, 150));
      setRemovePhoto(false);
      setCroppedBlob(null);
      setCroppedPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return '';
      });
      setCropSourceUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setCropNaturalSize(null);
      setCropZoom(1);
      setCropOffset({ x: 0, y: 0 });
      setError(null);
      setConfirmDiscardOpen(false);
    }
  }, [open, initialUsername, initialDisplayName, initialBio, initialAvatarUrl]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (croppedPreviewUrl && croppedPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(croppedPreviewUrl);
      }
      if (cropSourceUrl && cropSourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(cropSourceUrl);
      }
    };
  }, [croppedPreviewUrl, cropSourceUrl]);

  if (!open) return null;

  const normalizedInitialBio = (initialBio || '').slice(0, 150);
  const hasUnsavedChanges =
    username.trim() !== (initialUsername || '').trim() ||
    displayName.trim() !== (initialDisplayName || '').trim() ||
    bio.trim() !== normalizedInitialBio.trim() ||
    Boolean(croppedBlob) ||
    removePhoto;

  const handleRequestClose = () => {
    if (saving || croppingBusy) return;
    if (cropSourceUrl) {
      handleCancelCrop();
      return;
    }
    if (hasUnsavedChanges) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const effectivePreviewUrl = removePhoto
    ? ''
    : croppedPreviewUrl || initialAvatarUrl || '';

  const getMaxOffsets = (w: number, h: number, zoom: number) => {
    const baseScale = Math.max(CROP_VIEWPORT_PX / w, CROP_VIEWPORT_PX / h);
    const dispW = w * baseScale * zoom;
    const dispH = h * baseScale * zoom;
    return {
      maxX: Math.max(0, (dispW - CROP_VIEWPORT_PX) / 2),
      maxY: Math.max(0, (dispH - CROP_VIEWPORT_PX) / 2),
    };
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.');
      return;
    }

    setError(null);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (cropSourceUrl && cropSourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(cropSourceUrl);
      }
      setCropSourceUrl(objectUrl);
      setCropNaturalSize({ w: img.naturalWidth || 512, h: img.naturalHeight || 512 });
      setCropZoom(1);
      setCropOffset({ x: 0, y: 0 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setError('Could not load the selected image.');
    };
    img.src = objectUrl;
  };

  const handleCropZoomChange = (nextZoom: number) => {
    setCropZoom(nextZoom);
    if (!cropNaturalSize) return;
    const { maxX, maxY } = getMaxOffsets(cropNaturalSize.w, cropNaturalSize.h, nextZoom);
    setCropOffset((prev) => ({
      x: clamp(prev.x, -maxX, maxX),
      y: clamp(prev.y, -maxY, maxY),
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropNaturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: cropOffset.x,
      origY: cropOffset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !cropNaturalSize) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const { maxX, maxY } = getMaxOffsets(cropNaturalSize.w, cropNaturalSize.h, cropZoom);
    setCropOffset({
      x: clamp(dragStateRef.current.origX + dx, -maxX, maxX),
      y: clamp(dragStateRef.current.origY + dy, -maxY, maxY),
    });
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const handleApplyCrop = async () => {
    if (!cropSourceUrl || !cropNaturalSize || croppingBusy) return;
    setCroppingBusy(true);
    setError(null);
    try {
      const jpegBlob = await renderSquareAvatar512Jpeg({
        imageUrl: cropSourceUrl,
        naturalWidth: cropNaturalSize.w,
        naturalHeight: cropNaturalSize.h,
        zoom: cropZoom,
        offsetX: cropOffset.x,
        offsetY: cropOffset.y,
      });

      const nextPreviewUrl = URL.createObjectURL(jpegBlob);
      if (croppedPreviewUrl && croppedPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(croppedPreviewUrl);
      }
      if (cropSourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(cropSourceUrl);
      }

      setCroppedBlob(jpegBlob);
      setCroppedPreviewUrl(nextPreviewUrl);
      setRemovePhoto(false);
      setCropSourceUrl(null);
      setCropNaturalSize(null);
    } catch (err: any) {
      setError(err?.message || 'Could not crop photo.');
    } finally {
      setCroppingBusy(false);
    }
  };

  const handleCancelCrop = () => {
    if (cropSourceUrl && cropSourceUrl.startsWith('blob:')) {
      URL.revokeObjectURL(cropSourceUrl);
    }
    setCropSourceUrl(null);
    setCropNaturalSize(null);
  };

  const handleRemovePhoto = () => {
    if (croppedPreviewUrl && croppedPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(croppedPreviewUrl);
    }
    setCroppedBlob(null);
    setCroppedPreviewUrl('');
    setRemovePhoto(true);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (saving || croppingBusy) return;

    const cleanUsername = username.trim();
    const cleanDisplayName = displayName.trim();
    const cleanBio = bio.trim();

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(cleanUsername)) {
      setError(
        'Username must be 3 to 20 characters using only letters, numbers, and underscores.'
      );
      return;
    }
    if (!cleanDisplayName) {
      setError('Please enter your name.');
      return;
    }
    if (cleanDisplayName.length > 50) {
      setError('Name must be 50 characters or fewer.');
      return;
    }
    if (cleanBio.length > 150) {
      setError('Bio must be 150 characters or fewer.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const result = await updateMyProfile({
        userId,
        username: cleanUsername,
        displayName: cleanDisplayName,
        bio: cleanBio,
        newAvatarBlob: croppedBlob,
        removePhoto,
        previousAvatarUrl: initialAvatarUrl,
      });
      onSaved(result);
    } catch (err: any) {
      setError(err?.message || 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  // Compute live crop preview image dimensions inside CROP_VIEWPORT_PX
  const cropImgStyle = (() => {
    if (!cropNaturalSize) return undefined;
    const baseScale = Math.max(
      CROP_VIEWPORT_PX / cropNaturalSize.w,
      CROP_VIEWPORT_PX / cropNaturalSize.h
    );
    const scale = baseScale * cropZoom;
    const w = cropNaturalSize.w * scale;
    const h = cropNaturalSize.h * scale;
    return {
      width: `${w}px`,
      height: `${h}px`,
      transform: `translate(${cropOffset.x}px, ${cropOffset.y}px)`,
    };
  })();

  const mobileSheetStyle: React.CSSProperties | undefined =
    isMobile && viewportHeight
      ? {
          height: `${viewportHeight}px`,
          marginTop: `${viewportOffsetTop}px`,
        }
      : undefined;

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-start md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit profile"
      onClick={handleRequestClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={mobileSheetStyle}
        className="w-full h-[100dvh] md:h-auto md:max-w-md bg-surface md:rounded-3xl md:p-6 shadow-2xl md:border md:border-outline-variant/30 md:max-h-[90dvh] flex flex-col md:block overflow-hidden md:overflow-y-auto md:pb-safe"
      >
        {/* Mobile Fixed Top Bar (< 768px) */}
        <div className="flex md:hidden items-center justify-between gap-2 px-3 py-2.5 border-b border-outline-variant/20 bg-surface shrink-0 pt-safe">
          <button
            type="button"
            disabled={saving || croppingBusy}
            onClick={handleRequestClose}
            className="min-h-[44px] px-2.5 rounded-full text-sm font-medium text-on-surface-variant hover:bg-surface-container active:scale-95 transition-all disabled:opacity-50"
          >
            Cancel
          </button>
          <h2 className="font-headline-sm text-base text-on-surface font-bold truncate text-center">
            {cropSourceUrl ? 'Crop profile photo' : 'Edit profile'}
          </h2>
          {cropSourceUrl ? (
            <div className="w-[64px]" aria-hidden="true" />
          ) : (
            <button
              type="button"
              disabled={saving || croppingBusy}
              onClick={() => handleSave()}
              className="min-h-[44px] px-3 rounded-full text-sm font-bold text-primary hover:bg-primary/10 active:scale-95 transition-all disabled:opacity-60 inline-flex items-center justify-center gap-1"
            >
              {saving && (
                <span className="material-symbols-outlined text-[16px] animate-spin">
                  progress_activity
                </span>
              )}
              <span>{saving ? 'Saving' : 'Save'}</span>
            </button>
          )}
        </div>

        {/* Desktop Header (>= 768px, unchanged) */}
        <div className="hidden md:flex items-center justify-between pb-3 border-b border-outline-variant/20">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            {cropSourceUrl ? 'Crop profile photo' : 'Edit profile'}
          </h2>
          <button
            type="button"
            disabled={saving || croppingBusy}
            onClick={handleRequestClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Choose profile photo"
        />

        {cropSourceUrl ? (
          /* Square Cropper Sub-View */
          <div className="flex-1 overflow-y-auto px-4 py-4 md:px-0 md:pt-4 md:pb-0 space-y-4 flex flex-col items-center">
            <p className="font-body-sm text-xs text-on-surface-variant text-center">
              Drag to reposition and use the slider to crop a square photo.
            </p>

            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="relative overflow-hidden rounded-2xl bg-black border-2 border-primary/50 shadow-lg touch-none select-none flex items-center justify-center cursor-grab active:cursor-grabbing shrink-0"
              style={{ width: `${CROP_VIEWPORT_PX}px`, height: `${CROP_VIEWPORT_PX}px` }}
            >
              <img
                src={cropSourceUrl}
                alt="Crop preview"
                draggable={false}
                style={cropImgStyle}
                className="max-w-none pointer-events-none select-none"
              />
              {/* Circular crop guide overlay */}
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none rounded-full ring-2 ring-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]"
              />
            </div>

            <div className="w-full max-w-[260px] flex items-center gap-3">
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                zoom_out
              </span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={cropZoom}
                onChange={(e) => handleCropZoomChange(Number(e.target.value))}
                aria-label="Zoom"
                className="flex-1 accent-primary"
              />
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                zoom_in
              </span>
            </div>

            <div className="w-full flex gap-2 pt-2 pb-safe md:pb-0">
              <button
                type="button"
                disabled={croppingBusy}
                onClick={handleCancelCrop}
                className="flex-1 py-2.5 min-h-[44px] rounded-full bg-surface-container text-on-surface font-label-md text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={croppingBusy}
                onClick={handleApplyCrop}
                className="flex-1 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-sm disabled:opacity-60"
              >
                {croppingBusy ? 'Processing...' : 'Use photo'}
              </button>
            </div>
          </div>
        ) : (
          /* Main Edit Profile Form */
          <>
            <form
              id="edit-profile-form"
              onSubmit={handleSave}
              onFocusCapture={handleFocusScrollIntoView}
              className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-24 md:px-0 md:pt-4 md:pb-0 md:overflow-visible space-y-4"
            >
              {/* Avatar Picker */}
              <div className="flex flex-col items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="relative group rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label="Change profile photo"
                >
                  <Avatar
                    src={effectivePreviewUrl}
                    name={displayName || username}
                    size="2xl"
                    ring
                    className="shadow-md group-hover:opacity-90 transition-opacity"
                  />
                  <span className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center shadow-md ring-2 ring-surface">
                    <span className="material-symbols-outlined text-[17px]">
                      photo_camera
                    </span>
                  </span>
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => fileInputRef.current?.click()}
                    className="font-label-sm text-xs font-bold text-primary hover:underline min-h-[32px]"
                  >
                    Change photo
                  </button>
                  {effectivePreviewUrl && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRemovePhoto}
                      className="font-label-sm text-xs font-semibold text-error hover:underline min-h-[32px]"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>

              {/* Name */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="edit-profile-name"
                    className="font-label-md text-xs font-bold text-on-surface"
                  >
                    Name
                  </label>
                  <span className="font-label-sm text-[11px] text-on-surface-variant tabular-nums">
                    {displayName.length}/50
                  </span>
                </div>
                <input
                  id="edit-profile-name"
                  type="text"
                  required
                  maxLength={50}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value.slice(0, 50))}
                  placeholder="Your name"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low border border-outline-variant/40 text-base md:text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              {/* Username */}
              <div className="space-y-1">
                <label
                  htmlFor="edit-profile-username"
                  className="font-label-md text-xs font-bold text-on-surface block"
                >
                  Username
                </label>
                <input
                  id="edit-profile-username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={20}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="nature_explorer"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low border border-outline-variant/40 text-base md:text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <p className="font-body-sm text-[11px] text-on-surface-variant leading-snug">
                  3 to 20 letters, numbers, or underscores. If you change your username, old profile links will stop working.
                </p>
              </div>

              {/* Bio */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="edit-profile-bio"
                    className="font-label-md text-xs font-bold text-on-surface"
                  >
                    Bio
                  </label>
                  <span
                    className={`font-label-sm text-[11px] tabular-nums ${
                      bio.length >= 140 ? 'text-error font-semibold' : 'text-on-surface-variant'
                    }`}
                  >
                    {bio.length}/150
                  </span>
                </div>
                <textarea
                  id="edit-profile-bio"
                  rows={3}
                  maxLength={150}
                  value={bio}
                  onChange={(e) => setBio(e.target.value.slice(0, 150))}
                  placeholder="Tell people what you love spotting..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-base md:text-sm text-on-surface resize-none focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              {/* Desktop Error Banner */}
              {error && (
                <div
                  role="alert"
                  className="hidden md:flex p-3 rounded-xl bg-error-container/30 border border-error/30 items-start gap-2 text-xs text-error font-medium"
                >
                  <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">
                    error_outline
                  </span>
                  <span>{error}</span>
                </div>
              )}

              {/* Desktop Footer Actions (>= 768px, unchanged) */}
              <div className="hidden md:flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRequestClose}
                  className="flex-1 py-2.5 rounded-full bg-surface-container text-on-surface font-label-md text-sm font-semibold hover:bg-surface-container-high transition-colors disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-md hover:opacity-95 transition-opacity disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                >
                  {saving && (
                    <span className="material-symbols-outlined text-[16px] animate-spin">
                      progress_activity
                    </span>
                  )}
                  <span>{saving ? 'Saving...' : 'Save'}</span>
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
                  className="p-2.5 rounded-xl bg-error-container/30 border border-error/30 flex items-start gap-2 text-xs text-error font-medium"
                >
                  <span className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">
                    error_outline
                  </span>
                  <span>{error}</span>
                </div>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave()}
                className="w-full min-h-[44px] py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-md hover:opacity-95 transition-opacity disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {saving && (
                  <span className="material-symbols-outlined text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
                <span>{saving ? 'Saving...' : 'Save changes'}</span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      {confirmDiscardOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved changes"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmDiscardOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl bg-surface p-5 shadow-2xl border border-outline-variant/30 space-y-4 text-center"
          >
            <div className="space-y-1">
              <h3 className="font-headline-sm text-base text-on-surface font-bold">
                Discard changes?
              </h3>
              <p className="font-body-sm text-xs text-on-surface-variant leading-relaxed">
                You have unsaved changes to your profile. If you leave now, your edits will be lost.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="flex-1 min-h-[44px] py-2 rounded-full bg-surface-container text-on-surface font-label-md text-xs font-semibold hover:bg-surface-container-high"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="flex-1 min-h-[44px] py-2 rounded-full bg-error text-on-error font-label-md text-xs font-bold hover:opacity-95"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
