import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  scanSpecimenImage,
  compressImage,
  getAllScannerTestCases,
  EnrichedSpecimenScanResult,
} from '../services/scannerService';
import {
  SCANNER_SYSTEM_INSTRUCTION,
  ScannerTestCase,
} from '../config/scannerPrompt';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import {
  addSpecimenToFirebase,
  getFirebaseUserAlbums,
  FirebaseAlbum,
  compressImageToJpegBlob,
  deriveRarityTier,
} from '../services/supabaseCollectionService';
import { InfoTooltip } from '../components/common/InfoTooltip';
import {
  formatConservationStatus,
  getConservationMeaning,
  getMatchScoreMeaning,
  formatMatchScore,
} from '../utils/formatters';
import { CareSubjectFormModal, CareSubjectPrefill } from '../components/care/CareSubjectFormModal';
import { CareSubject, inferCareKindFromCategory } from '../services/careService';
import {
  AskQuestionFormModal,
  AskQuestionPrefill,
} from '../components/ask/AskQuestionFormModal';
import { AskQuestion, mapScanCategoryToAskCategory } from '../services/askService';
import { GroupIcon } from '../components/groups/GroupIcon';
import { InterestGroupItem, listGroups } from '../services/groupsService';

const PLANT_OR_ANIMAL_CATEGORIES = new Set([
  'plants',
  'plant',
  'mammals',
  'mammal',
  'birds',
  'bird',
  'reptiles',
  'reptile',
  'amphibians',
  'amphibian',
  'insects',
  'insect',
  'arachnid',
  'arachnids',
  'marine',
  'fish',
  'animal',
  'animals',
]);

function isPlantOrAnimalCategory(category?: string): boolean {
  return PLANT_OR_ANIMAL_CATEGORIES.has((category || '').trim().toLowerCase());
}

export const ScannerPage: React.FC = () => {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // Camera & hardware states
  const isMountedRef = useRef(true);
  const [hasCamera, setHasCamera] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'off'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<'Auto' | 'Animal' | 'Plant' | 'Insect' | 'Fungi' | 'Bird'>('Animal');

  // Scanning & AI states
  const [isScanning, setIsScanning] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [scanStep, setScanStep] = useState<string>('Starting WildDex AI...');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [retryImagePayload, setRetryImagePayload] = useState<string | null>(null);

  // 15-second cooldown timer on the scan button after each scan
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  // Feedback, collection & share
  const { currentUser, setAuthModalOpen } = useAuth();
  const [toast, setToast] = useState<string | null>(null);
  const [isSavedInDex, setIsSavedInDex] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showTestCasesModal, setShowTestCasesModal] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveNotes, setSaveNotes] = useState('');
  const [includeGps, setIncludeGps] = useState(true);
  const [careModalOpen, setCareModalOpen] = useState(false);
  const [carePrefill, setCarePrefill] = useState<CareSubjectPrefill | null>(null);
  const [askModalOpen, setAskModalOpen] = useState(false);
  const [askPrefill, setAskPrefill] = useState<AskQuestionPrefill | null>(null);
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [joinedGroupsForShare, setJoinedGroupsForShare] = useState<InterestGroupItem[]>([]);
  const [joinedGroupsLoading, setJoinedGroupsLoading] = useState(false);
  const [joinedGroupsError, setJoinedGroupsError] = useState<string | null>(null);
  const [isSavingToDex, setIsSavingToDex] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selectedAlbumId, setSelectedAlbumId] = useState('default');
  const [userAlbums, setUserAlbums] = useState<FirebaseAlbum[]>([]);
  const [selectedTestCaseId, setSelectedTestCaseId] = useState<string | null>(null);
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);

  const testCases = getAllScannerTestCases();

  // Active scan result state (shows result only after a real Gemini response)
  const [scanResult, setScanResult] = useState<EnrichedSpecimenScanResult | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const loadJoinedGroupsForShare = useCallback(async () => {
    if (!currentUser) return;
    setJoinedGroupsLoading(true);
    setJoinedGroupsError(null);
    try {
      const all = await listGroups();
      setJoinedGroupsForShare(all.filter((g) => g.isMember));
    } catch (err: unknown) {
      setJoinedGroupsError(
        err instanceof Error ? err.message : 'Could not load your groups.'
      );
    } finally {
      setJoinedGroupsLoading(false);
    }
  }, [currentUser]);

  const handleOpenGroupSharePicker = () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      showToast('Please sign in to share in a group');
      return;
    }
    setGroupPickerOpen(true);
    loadJoinedGroupsForShare();
  };

  const handleSelectGroupForShare = (group: InterestGroupItem) => {
    if (!scanResult) return;
    const commonName = (scanResult.commonName || '').trim();
    const sciName = (scanResult.scientificName || '').trim();
    const hasSci = Boolean(sciName && sciName !== 'N/A');
    const title = commonName
      ? (hasSci ? `${commonName} (${sciName})` : commonName).slice(0, 120)
      : 'Species sighting';
    const body = commonName
      ? `Spotted ${commonName}${hasSci ? ` (${sciName})` : ''}!`
      : 'Sharing a sighting.';
    const photoSourceUrl =
      capturedImage || (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) || '';

    setGroupPickerOpen(false);
    navigate(`/groups/${encodeURIComponent(group.slug)}`, {
      state: {
        prefillPost: {
          title,
          body,
          photoSourceUrl,
        },
      },
    });
  };

  // Clear any saved preview image from state, localStorage and sessionStorage on open
  useEffect(() => {
    setCapturedImage(null);
    setRetryImagePayload(null);
    setScanResult(null);
    setShowResult(false);
    setScanError(null);

    if (typeof window !== 'undefined') {
      const knownPreviewKeys = [
        'wilddex_scanner_preview',
        'wilddex_scan_preview',
        'wilddex_captured_image',
        'scanner_preview',
        'scan_preview',
        'capturedImage',
      ];
      for (const storage of [window.localStorage, window.sessionStorage]) {
        try {
          for (const key of knownPreviewKeys) {
            storage.removeItem(key);
          }
          for (let i = storage.length - 1; i >= 0; i--) {
            const k = storage.key(i);
            if (
              k &&
              (/scan.*preview/i.test(k) ||
                /preview.*scan/i.test(k) ||
                /captured.*image/i.test(k) ||
                /scanner.*image/i.test(k))
            ) {
              storage.removeItem(k);
            }
          }
        } catch {
          // Ignore storage access errors
        }
      }
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      const existingSrc = videoRef.current.srcObject;
      if (existingSrc && typeof (existingSrc as MediaStream).getTracks === 'function') {
        (existingSrc as MediaStream).getTracks().forEach((track) => track.stop());
      }
      videoRef.current.srcObject = null;
    }
  }, []);

  // Initialize camera with getUserMedia
  const initCamera = useCallback(async () => {
    setCameraStatus('starting');
    setCameraError(null);
    setHasCamera(false);
    stopCameraStream();

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera device access is not supported by this browser environment.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facingMode,
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });

      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setHasCamera(true);
      setCameraStatus('active');
      setCameraError(null);
    } catch (err: any) {
      console.warn('Camera initialization error:', err);
      if (!isMountedRef.current) return;
      setHasCamera(false);
      setCameraStatus('off');
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraError('Camera is off. Allow camera access, or upload a photo');
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        setCameraError('Camera is off. Allow camera access, or upload a photo');
      } else {
        setCameraError('Camera is off. Allow camera access, or upload a photo');
      }
    }
  }, [facingMode, stopCameraStream]);

  useEffect(() => {
    isMountedRef.current = true;
    initCamera();

    const handlePageHide = () => {
      stopCameraStream();
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      isMountedRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      stopCameraStream();
    };
  }, [initCamera, stopCameraStream]);

  // Ensure stream stays bound to video ref when camera is enabled
  useEffect(() => {
    if (videoRef.current && mediaStreamRef.current && hasCamera) {
      if (videoRef.current.srcObject !== mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
        videoRef.current.play().catch(() => {});
      }
    }
  }, [hasCamera]);

  // Sync collection status directly with Supabase collection_items table
  useEffect(() => {
    let isSubscribed = true;
    const checkCollectionStatus = async () => {
      if (!scanResult?.scientificName) {
        setIsSavedInDex(false);
        return;
      }
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          setIsSavedInDex(false);
          return;
        }
        const { data, error } = await supabase
          .from('collection_items')
          .select('id')
          .eq('owner_id', user.id)
          .ilike('scientific_name', scanResult.scientificName)
          .limit(1);

        if (isSubscribed) {
          setIsSavedInDex(!error && Boolean(data && data.length > 0));
        }
      } catch {
        if (isSubscribed) setIsSavedInDex(false);
      }
    };
    checkCollectionStatus();
    return () => {
      isSubscribed = false;
    };
  }, [scanResult]);

  // Fetch albums for save selection
  useEffect(() => {
    if (currentUser) {
      getFirebaseUserAlbums(currentUser.uid)
        .then((res) => {
          if (res) setUserAlbums(res);
        })
        .catch(() => {});
    }
  }, [currentUser]);

  // Core specimen identification runner
  const performIdentification = async (imageDataUrl: string, testCaseIdToRun?: string) => {
    if (isScanning || cooldownSeconds > 0) return;

    setIsScanning(true);
    setScanError(null);
    setRetryImagePayload(imageDataUrl);
    setShowResult(false);
    setSelectedPhotoIndex(0);

    try {
      // If the user is not signed in, show "Please sign in to scan"
      if (!testCaseIdToRun) {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) {
            setScanError('Please sign in to scan');
            showToast('Please sign in to scan');
            setAuthModalOpen(true);
            return;
          }
        } catch {
          setScanError('Please sign in to scan');
          showToast('Please sign in to scan');
          setAuthModalOpen(true);
          return;
        }
      }

      setScanStep('Compressing photo to 768px maximum...');
      await new Promise((r) => setTimeout(r, 200));

      setScanStep('WildDex AI is analyzing this photo...');
      const enrichedResult = await scanSpecimenImage(imageDataUrl, mode.toLowerCase(), testCaseIdToRun);

      setScanStep('Finding more photos and information...');
      await new Promise((r) => setTimeout(r, 300));

      setScanResult(enrichedResult);
      setShowResult(true);

      if (enrichedResult.notASpecies) {
        showToast('Not an animal or plant');
      } else if (enrichedResult.confidence < 0.6) {
        showToast('WildDex AI is not sure about this photo');
      } else {
        showToast(`Identified ${enrichedResult.commonName} (${(enrichedResult.confidence * 100).toFixed(0)}% sure)`);
      }
    } catch (err: any) {
      console.error('Scan execution error:', err);
      setScanError(
        err?.message ||
          'Analysis interrupted. The organism could not be clearly resolved. Please check camera focus, lighting, and retry.'
      );
      showToast(err?.message || 'Scan could not complete. Check error guidance.');
    } finally {
      // Always clear the loading state in a finally block
      setIsScanning(false);
      // Requirement: 15-second cooldown on the scan button after each scan
      setCooldownSeconds(15);
    }
  };

  // Trigger camera capture shutter
  const handleTriggerShutter = async () => {
    if (isScanning || cooldownSeconds > 0) return;

    let imgData: string | null = null;

    if (videoRef.current && hasCamera && videoRef.current.videoWidth > 0) {
      try {
        const video = videoRef.current;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 960;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          imgData = canvas.toDataURL('image/jpeg', 0.9);
          setCapturedImage(imgData);
        }
      } catch (err) {
        console.warn('Canvas frame capture error:', err);
      }
    }

    // Use uploaded/captured photo from this visit if camera stream is unavailable
    if (!imgData) {
      if (capturedImage) {
        imgData = capturedImage;
      } else {
        showToast('Camera is off. Allow camera access, or upload a photo');
        return;
      }
    }

    await performIdentification(imgData, selectedTestCaseId || undefined);
  };

  // Handle local photo upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (isScanning || cooldownSeconds > 0) {
        showToast(`Please wait ${cooldownSeconds}s before scanning again.`);
        return;
      }
      if (!file.type.startsWith('image/')) {
        showToast('Please select a valid image file (JPEG, PNG, WebP).');
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        const rawUrl = reader.result as string;
        try {
          // Resize and compress uploaded image to a maximum of 768px JPEG at quality 0.7 before sending
          const compressed = await compressImage(rawUrl, 768, 0.7);
          setCapturedImage(compressed);
          await performIdentification(compressed);
        } catch {
          setCapturedImage(rawUrl);
          await performIdentification(rawUrl);
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  // Switch to a canonical test case
  const handleSelectTestCase = async (tc: ScannerTestCase) => {
    if (isScanning || cooldownSeconds > 0) {
      showToast(`Please wait ${cooldownSeconds}s before scanning again.`);
      return;
    }
    setSelectedTestCaseId(tc.id);
    setShowTestCasesModal(false);
    setCapturedImage(null);
    showToast(`Evaluating ${tc.title.split(':')[0]}...`);
    await performIdentification('test-case-image', tc.id);
  };

  // ACTION 1: View Details in Species Encyclopedia
  const handleViewDetails = () => {
    if (!scanResult) return;
    if (scanResult.notASpecies) {
      showToast('Non-biological item cannot be viewed in species encyclopedia.');
      return;
    }

    const routeTarget =
      scanResult.matchedSpeciesId ||
      scanResult.scientificName.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    navigate(`/species/${encodeURIComponent(routeTarget)}`);
  };

  // ACTION 2: Add to Collection (Direct Supabase Storage + Database workflow)
  const handleAddToCollection = async () => {
    if (!scanResult) {
      console.warn('[Save Warning] No specimen scan result to save.');
      return;
    }
    if (scanResult.notASpecies) {
      showToast('Only animals and plants can be saved to your collection.');
      return;
    }

    if (isSavingToDex) return;

    // Requirement 2: Before saving, call supabase.auth.getUser(). If there is no real user, show "Please sign in to save" and stop.
    let user: any = null;
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData?.user) {
        console.warn('[Supabase Auth Warning] No active authenticated user session:', userError);
        setSaveError('Please sign in to save');
        showToast('Please sign in to save');
        setAuthModalOpen(true);
        return;
      }
      user = userData.user;
    } catch (authException: any) {
      console.error('[Supabase Auth Exception]:', authException);
      setSaveError('Please sign in to save');
      showToast('Please sign in to save');
      setAuthModalOpen(true);
      return;
    }

    setIsSavingToDex(true);
    setSaveError(null);

    try {
      // (a) compress the image to 1024px JPEG
      let jpegBlob: Blob;
      try {
        const sourceImage =
          capturedImage ||
          (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) ||
          '';

        if (!sourceImage) {
          throw new Error('No photo available to save. Take or upload a photo first.');
        }

        jpegBlob = await compressImageToJpegBlob(sourceImage, 1024);
      } catch (compressErr: any) {
        const errMsg = compressErr?.message || 'Failed to compress image to 1024px JPEG.';
        console.error('[Compression Error]:', compressErr);
        setSaveError(errMsg);
        showToast(errMsg);
        return;
      }

      // (b) upload to the "scans" bucket at {user_id}/{timestamp}.jpg
      const timestamp = Date.now();
      const photoPath = `${user.id}/${timestamp}.jpg`;
      try {
        const { error: uploadError } = await supabase.storage
          .from('scans')
          .upload(photoPath, jpegBlob, {
            contentType: 'image/jpeg',
            upsert: true,
          });

        if (uploadError) {
          console.error('[Supabase Storage Error]:', uploadError);
          const errMsg = uploadError.message || 'Failed to upload photo to scans bucket.';
          setSaveError(errMsg);
          showToast(errMsg);
          return;
        }
      } catch (storageException: any) {
        console.error('[Supabase Storage Exception]:', storageException);
        const errMsg = storageException?.message || 'Storage upload exception.';
        setSaveError(errMsg);
        showToast(errMsg);
        return;
      }

      // (c) insert into collection_items with owner_id = user.id
      try {
        const rarity = deriveRarityTier(scanResult.conservationStatusCode);
        const dbRow = {
          owner_id: user.id,
          album_id: selectedAlbumId && selectedAlbumId !== 'default' && selectedAlbumId !== 'all' ? selectedAlbumId : null,
          species_name: scanResult.commonName,
          scientific_name: scanResult.scientificName,
          category: scanResult.category || 'other',
          confidence: scanResult.confidence || 0.95,
          rarity: rarity,
          photo_path: photoPath,
          lat: null,
          lng: null,
          created_at: new Date().toISOString(),
        };

        const { error: insertError } = await supabase
          .from('collection_items')
          .insert([dbRow]);

        if (insertError) {
          console.error('[Supabase Database Insert Error]:', insertError);
          const errMsg = insertError.message || 'Failed to insert row into collection_items.';
          setSaveError(errMsg);
          showToast(errMsg);
          return;
        }
      } catch (insertException: any) {
        console.error('[Supabase Database Exception]:', insertException);
        const errMsg = insertException?.message || 'Database insert exception.';
        setSaveError(errMsg);
        showToast(errMsg);
        return;
      }

      // Requirement 4: Show "Saved to My Collection" only after the insert succeeds. On any failure, show the error with a Retry button.
      setIsSavedInDex(true);
      setSaveError(null);
      setShowSaveModal(false);
      showToast('Saved to My Collection');

      // Refresh collection list without needing a page reload
      window.dispatchEvent(new CustomEvent('wilddex:collection_updated'));
      window.dispatchEvent(new CustomEvent('wilddex:item_saved'));
    } finally {
      setIsSavingToDex(false);
    }
  };

  const handleConfirmSaveToFirebase = handleAddToCollection;

  // ACTION 3: Share Discovery
  const handleShare = async () => {
    if (!scanResult) return;
    const shareUrl = window.location.origin + '/species/' + encodeURIComponent(scanResult.scientificName);
    const shareTitle = `WildDex: ${scanResult.commonName}`;
    const shareText = `I found a ${scanResult.commonName} (${scanResult.scientificName}) with ${(scanResult.confidence * 100).toFixed(0)}% match score using WildDex!`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        showToast('Shared successfully!');
        return;
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.warn('Native share error:', err);
        }
      }
    }

    // Fallback: Show Share Modal and Copy to Clipboard
    try {
      await navigator.clipboard.writeText(`${shareTitle}\n${shareText}\n${shareUrl}`);
      showToast('Link copied to clipboard!');
    } catch {
      showToast('Sharing link prepared.');
    }
    setShowShareModal(true);
  };

  const isLowConfidence = Boolean(scanResult && scanResult.confidence < 0.6 && !scanResult.notASpecies);

  return (
    <div className="flex flex-col w-full relative select-none overflow-hidden pb-12 max-w-4xl mx-auto">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-inverse-surface text-inverse-on-surface font-label-md text-label-md shadow-2xl flex items-center gap-2 border border-outline-variant/40 animate-in fade-in zoom-in-95">
          <span className="material-symbols-outlined text-[18px] text-secondary-fixed">verified</span>
          <span>{toast}</span>
        </div>
      )}

      {/* TOP CAMERA CONTROLS HUD */}
      <div className="px-margin pt-2 pb-3 flex flex-col gap-space-sm z-30">
        <div className="flex items-center justify-between gap-space-xs">
          <button
            aria-label="Exit Scanner"
            className="w-11 h-11 rounded-full bg-inverse-surface/80 text-inverse-on-surface backdrop-blur-md flex items-center justify-center active:scale-90 transition-transform shadow-md"
            onClick={() => navigate(-1)}
            type="button"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>

          <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-inverse-surface/80 backdrop-blur-md text-inverse-on-surface shadow-md whitespace-nowrap shrink-0">
            <span className="w-2 h-2 rounded-full bg-secondary-fixed animate-ping shrink-0"></span>
            <span className="font-label-sm text-label-sm text-secondary-fixed tracking-wide font-semibold">
              WildDex AI
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Test Cases Runner Button */}
            <button
              aria-label="Inspect 5 System Test Cases"
              className="px-2.5 h-11 rounded-full bg-surface-container-highest/90 text-on-surface backdrop-blur-md flex items-center gap-1 text-xs font-bold active:scale-90 transition-transform shadow-md border border-outline-variant/40"
              onClick={() => setShowTestCasesModal(true)}
              type="button"
              title="Inspect System Prompt & 5 Test Cases"
            >
              <span className="material-symbols-outlined text-[18px] text-primary">fact_check</span>
              <span className="hidden sm:inline">5 Tests</span>
            </button>

            {/* Flip Camera Button */}
            <button
              aria-label="Flip Camera Lens"
              className="w-11 h-11 rounded-full bg-inverse-surface/80 text-inverse-on-surface backdrop-blur-md flex items-center justify-center active:scale-90 transition-transform shadow-md"
              onClick={() => {
                setFacingMode(facingMode === 'environment' ? 'user' : 'environment');
                showToast(`Switched to ${facingMode === 'environment' ? 'front lens' : 'macro environmental lens'}`);
              }}
              type="button"
              title="Flip camera"
            >
              <span className="material-symbols-outlined text-[20px]">flip_camera_ios</span>
            </button>

            {/* Torch toggle */}
            <button
              aria-label="Toggle Torch Flash"
              className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center active:scale-90 transition-transform shadow-md ${
                torchOn ? 'bg-secondary-fixed text-on-secondary-fixed' : 'bg-inverse-surface/80 text-inverse-on-surface'
              }`}
              onClick={() => {
                setTorchOn(!torchOn);
                showToast(torchOn ? 'Torch disabled' : 'Torch illumination enabled');
              }}
              type="button"
            >
              <span className="material-symbols-outlined text-[20px]">flash_on</span>
            </button>
          </div>
        </div>
      </div>

      {/* VIEWFINDER CANVAS CONTAINER */}
      <div className="px-margin w-full">
        <div className="relative w-full aspect-[4/5] sm:aspect-[16/10] max-h-[460px] rounded-3xl overflow-hidden mx-auto shadow-2xl bg-black border border-outline-variant/20">
          {/* Live camera stream video element - persistently mounted with absolute fill */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 z-0 ${
              hasCamera && !capturedImage ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          />

          {/* Captured or uploaded photo from this visit */}
          {capturedImage ? (
            <img
              src={capturedImage}
              alt="Captured Specimen"
              className="absolute inset-0 w-full h-full object-cover z-0"
            />
          ) : cameraStatus === 'starting' ? (
            <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-3 px-6 pb-14 text-center z-10">
              <span className="material-symbols-outlined text-[28px] text-secondary-fixed animate-spin">
                progress_activity
              </span>
              <p className="font-label-md text-sm text-white/90 font-medium">
                Starting camera...
              </p>
            </div>
          ) : !hasCamera ? (
            <div className="absolute inset-0 bg-neutral-950 flex flex-col items-center justify-center gap-3.5 px-5 pb-16 text-center z-20">
              <div className="w-14 h-14 rounded-full bg-white/10 text-secondary-fixed flex items-center justify-center">
                <span className="material-symbols-outlined text-[30px]">photo_camera</span>
              </div>
              <p className="font-body-md text-sm text-white/90 max-w-[260px] leading-relaxed">
                {cameraError || 'Camera is off. Allow camera access, or upload a photo'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => initCamera()}
                  className="px-4 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-xs font-bold shadow-sm active:scale-95 transition-transform"
                >
                  Allow camera
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 min-h-[44px] rounded-full bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold shadow-sm active:scale-95 transition-transform"
                >
                  Upload photo
                </button>
              </div>
            </div>
          ) : null}

          {/* Vignette Scrim - soft gradient when live camera or user photo is visible */}
          {(hasCamera || capturedImage) && (
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20 pointer-events-none z-[5]"></div>
          )}

          {/* AI Bounding Box & Target Lock - shown when live camera or user photo is visible */}
          {(hasCamera || capturedImage) && (
            <div className="absolute inset-0 m-auto w-[72%] max-w-xs aspect-square rounded-2xl p-1 pointer-events-none flex flex-col justify-between z-10">
              <div className="absolute -top-1 -left-1 w-7 h-7 border-t-4 border-l-4 border-secondary-fixed rounded-tl-xl shadow-[0_0_12px_rgba(159,247,159,0.8)]"></div>
              <div className="absolute -top-1 -right-1 w-7 h-7 border-t-4 border-r-4 border-secondary-fixed rounded-tr-xl shadow-[0_0_12px_rgba(159,247,159,0.8)]"></div>
              <div className="absolute -bottom-1 -left-1 w-7 h-7 border-b-4 border-l-4 border-secondary-fixed rounded-bl-xl shadow-[0_0_12px_rgba(159,247,159,0.8)]"></div>
              <div className="absolute -bottom-1 -right-1 w-7 h-7 border-b-4 border-r-4 border-secondary-fixed rounded-br-xl shadow-[0_0_12px_rgba(159,247,159,0.8)]"></div>

              {/* Realtime Laser Scanning Bar */}
              <div
                className={`w-full h-1 bg-gradient-to-r from-transparent via-secondary-fixed to-transparent shadow-[0_0_16px_#9ff79f] ${
                  isScanning ? 'animate-bounce' : 'animate-[pulse_1.8s_ease-in-out_infinite]'
                }`}
              ></div>

          {/* Live Floating Target Pill */}
          {scanResult ? (
            <div className="self-center bg-inverse-surface/90 backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-2 shadow-lg mb-2">
              <span
                className={`material-symbols-outlined text-[16px] text-secondary-fixed ${
                  isScanning ? 'animate-spin' : ''
                }`}
              >
                {isScanning ? 'sync' : 'psychology'}
              </span>
              <span className="font-label-sm text-label-sm text-inverse-on-surface font-semibold tracking-tight truncate max-w-[130px]">
                {isScanning ? 'Scanning...' : scanResult.commonName}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-full font-label-sm text-[10px] font-bold ${
                  scanResult.confidence >= 0.6
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-tertiary-container text-on-tertiary'
                }`}
              >
                {(scanResult.confidence * 100).toFixed(0)}%
              </span>
            </div>
          ) : isScanning ? (
            <div className="self-center bg-inverse-surface/90 backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-2 shadow-lg mb-2">
              <span className="material-symbols-outlined text-[16px] text-secondary-fixed animate-spin">
                sync
              </span>
              <span className="font-label-sm text-label-sm text-inverse-on-surface font-semibold tracking-tight">
                Scanning...
              </span>
            </div>
          ) : cooldownSeconds > 0 ? (
            <div className="self-center bg-inverse-surface/80 backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-2 shadow-lg mb-2">
              <span className="material-symbols-outlined text-[16px] text-tertiary-fixed">
                hourglass_top
              </span>
              <span className="font-label-sm text-label-sm text-inverse-on-surface font-medium tracking-tight">
                Cooldown: {cooldownSeconds}s
              </span>
            </div>
          ) : (
            <div className="self-center bg-inverse-surface/80 backdrop-blur-md px-3.5 py-1.5 rounded-full flex items-center gap-2 shadow-lg mb-2">
              <span className="material-symbols-outlined text-[16px] text-secondary-fixed">
                center_focus_strong
              </span>
              <span className="font-label-sm text-label-sm text-inverse-on-surface font-medium tracking-tight">
                Ready to Scan
              </span>
            </div>
          )}
          </div>
          )}

          {/* Viewfinder Mode Switcher Pills */}
          <div className="absolute bottom-3.5 inset-x-0 flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 z-20">
            {(['Auto', 'Animal', 'Plant', 'Insect', 'Fungi', 'Bird'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`px-2 sm:px-3 py-1 rounded-full font-label-md text-[11px] sm:text-label-md backdrop-blur-md transition-all whitespace-nowrap shrink-0 ${
                  mode === m
                    ? 'bg-secondary text-on-secondary font-bold shadow-[0_0_12px_rgba(18,109,39,0.5)]'
                    : 'bg-inverse-surface/70 text-inverse-on-surface hover:bg-inverse-surface active:scale-95'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SCANNING PROGRESS OVERLAY */}
      {isScanning && (
        <div className="mx-margin mt-3 p-4 rounded-2xl bg-surface-container-high border border-outline-variant/30 flex items-center gap-3.5 shadow-md animate-pulse">
          <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-primary text-[28px] animate-spin">
              progress_activity
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <span className="font-label-sm text-primary font-bold block uppercase tracking-wider text-[11px]">
              WildDex AI Analysis
            </span>
            <p className="font-body-sm text-on-surface text-xs truncate mt-0.5">{scanStep}</p>
          </div>
        </div>
      )}

      {/* FRIENDLY ERROR MESSAGE & RETRY CARD */}
      {scanError && (
        <div className="mx-margin mt-3 p-4 rounded-2xl bg-error-container text-on-error-container shadow-md border border-error/30 flex flex-col gap-3 animate-in fade-in">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[24px] text-error shrink-0 mt-0.5">error</span>
            <div className="flex-1">
              <h4 className="font-label-lg font-bold text-on-error-container">
                Specimen Analysis Interrupted
              </h4>
              <p className="font-body-sm text-xs opacity-90 mt-1 leading-relaxed">{scanError}</p>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-surface/50 text-[11px] space-y-1">
            <strong className="font-semibold block text-on-surface">Tips for better identification:</strong>
            <ul className="list-disc list-inside space-y-0.5 text-on-surface-variant">
              <li>Ensure the organism is centered and occupies at least 50% of the frame.</li>
              <li>Wipe camera lens and avoid motion blur or deep shadows.</li>
              <li>For plants, include leaf veins, flowers, or fruit if visible.</li>
            </ul>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              disabled={isScanning || cooldownSeconds > 0}
              onClick={() => {
                if (isScanning || cooldownSeconds > 0) return;
                if (retryImagePayload) {
                  performIdentification(retryImagePayload);
                } else {
                  handleTriggerShutter();
                }
              }}
              className={`flex-1 py-2 rounded-full font-label-md text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-transform ${
                cooldownSeconds > 0 || isScanning
                  ? 'bg-surface-container-high text-on-surface-variant/70 cursor-not-allowed opacity-80'
                  : 'bg-error text-on-error'
              }`}
            >
              <span className={`material-symbols-outlined text-[16px] ${isScanning ? 'animate-spin' : ''}`}>
                {cooldownSeconds > 0 ? 'hourglass_top' : 'refresh'}
              </span>
              <span>{cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Retry Scan'}</span>
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 py-2 rounded-full bg-surface-container-highest text-on-surface font-label-md text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined text-[16px]">upload_file</span>
              <span>Upload Photo</span>
            </button>
          </div>
        </div>
      )}

      {/* VIEWFINDER CAMERA SHUTTER & HARDWARE CONTROLS */}
      <div className="px-margin py-3 flex items-center justify-between z-20 max-w-md mx-auto w-full">
        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileUpload}
        />

        {/* Open Field Album Upload */}
        <button
          aria-label="Upload Photo"
          onClick={() => fileInputRef.current?.click()}
          className="w-12 h-12 rounded-2xl overflow-hidden bg-surface-container-high p-0.5 shadow-sm active:scale-95 transition-transform flex items-center justify-center relative hover:ring-2 hover:ring-primary"
          type="button"
          title="Upload photo from field device"
        >
          <span className="material-symbols-outlined text-[24px] text-primary">add_photo_alternate</span>
        </button>

        {/* Haptic AI Shutter Trigger Button with 15s Cooldown */}
        <button
          aria-label={cooldownSeconds > 0 ? `Cooldown: Wait ${cooldownSeconds}s` : "Analyze Specimen"}
          id="shutter-btn"
          disabled={isScanning || cooldownSeconds > 0}
          onClick={handleTriggerShutter}
          className={`relative group w-20 h-20 rounded-full bg-surface-container flex items-center justify-center shadow-lg active:scale-90 transition-all ${
            isScanning || cooldownSeconds > 0 ? 'opacity-85 cursor-not-allowed' : ''
          }`}
          title={cooldownSeconds > 0 ? `Cooldown: Wait ${cooldownSeconds}s` : "Analyze Specimen"}
        >
          <div
            className={`absolute inset-1 rounded-full transition-all ${
              cooldownSeconds > 0
                ? 'bg-surface-container-highest border border-outline-variant/40'
                : 'bg-gradient-to-tr from-secondary to-primary-fixed shadow-[0_0_18px_rgba(165,214,167,0.6)]'
            }`}
          ></div>
          <div className="relative w-14 h-14 rounded-full bg-surface flex flex-col items-center justify-center shadow-inner group-active:scale-95 transition-transform">
            {isScanning ? (
              <span
                className="material-symbols-outlined text-[28px] text-primary animate-spin"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                sync
              </span>
            ) : cooldownSeconds > 0 ? (
              <div className="flex flex-col items-center justify-center leading-none select-none text-center">
                <span className="text-primary font-bold text-sm tabular-nums">{cooldownSeconds}s</span>
                <span className="text-[9px] text-on-surface-variant font-medium uppercase tracking-tight mt-0.5">Wait</span>
              </div>
            ) : (
              <span
                className="material-symbols-outlined text-[28px] text-primary"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                lens
              </span>
            )}
          </div>
        </button>

        {/* Test Cases Quick Launcher */}
        <button
          aria-label="Test Cases"
          onClick={() => setShowTestCasesModal(true)}
          className="w-12 h-12 rounded-2xl bg-surface-container-high text-primary flex items-center justify-center shadow-sm active:scale-95 transition-transform hover:bg-surface-container-highest"
          type="button"
          title="Switch Test Case (5 Cases)"
        >
          <span className="material-symbols-outlined text-[22px]">checklist</span>
        </button>
      </div>

      {/* SCAN RESULT SHEET / DISCOVERY DRAWER */}
      {showResult && !isScanning && scanResult && (
        <section className="mt-2 mx-margin bg-surface-container-low rounded-3xl p-space-md shadow-xl flex flex-col gap-space-md relative overflow-hidden animate-in fade-in slide-in-from-bottom-8 border border-outline-variant/30">
          {/* Drag Handle & Header */}
          <div className="flex flex-col items-center gap-1.5">
            <div className="w-10 h-1.5 rounded-full bg-outline-variant/60"></div>
            <div className="w-full flex items-center justify-between pt-1">
              <div className="flex items-center gap-1.5 text-secondary">
                <span className="material-symbols-outlined text-[18px]">verified</span>
                <span className="font-label-sm text-label-sm font-bold tracking-wider uppercase">
                  {scanResult.notASpecies ? 'Non-Living Object' : 'Taxon Identified'}
                </span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface-variant font-mono">
                {scanResult.taxonomicRank.toUpperCase()} LEVEL
              </span>
            </div>
          </div>

          {/* LOW MATCH SCORE BANNER (If confidence is below 0.6, show "Not sure, try a clearer photo") */}
          {isLowConfidence && (
            <div className="p-3.5 rounded-2xl bg-tertiary-container text-on-tertiary shadow-sm flex items-start gap-3 border border-tertiary/20">
              <span className="material-symbols-outlined text-[24px] text-tertiary-fixed shrink-0 mt-0.5">
                help
              </span>
              <div className="flex flex-col">
                <span className="font-label-md text-label-md font-bold text-on-tertiary">
                  WildDex AI is not sure about this photo
                </span>
                <p className="font-body-sm text-body-sm opacity-90 mt-1 leading-relaxed">
                  Match score is {(scanResult.confidence * 100).toFixed(0)}% because the photo may be blurry, far away, or partly hidden. Check the Other Possible Matches below or try taking a closer photo.
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-2.5 px-3 py-1.5 rounded-full bg-tertiary text-on-tertiary self-start font-label-sm text-xs font-semibold shadow-sm active:scale-95 transition-transform flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[14px]">photo_camera</span>
                  <span>Try Clearer Photo</span>
                </button>
              </div>
            </div>
          )}

          {/* NON-SPECIES BANNER */}
          {scanResult.notASpecies && (
            <div className="p-3.5 rounded-2xl bg-surface-container-highest text-on-surface shadow-sm flex items-start gap-3 border border-outline-variant/40">
              <span className="material-symbols-outlined text-[24px] text-secondary shrink-0">inventory_2</span>
              <div className="flex flex-col">
                <span className="font-label-md text-label-md font-bold">Object Detected (Not an Animal or Plant)</span>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  {scanResult.reasoning}
                </p>
              </div>
            </div>
          )}

          {/* Identification Card Overview */}
          <div className="flex items-start gap-3.5 bg-surface-container-lowest p-3.5 rounded-2xl shadow-sm border border-outline-variant/20">
            {/* Primary Photo */}
            <div className="w-20 h-20 rounded-xl overflow-hidden shrink-0 shadow-inner bg-surface-container flex items-center justify-center relative group">
              {scanResult.enrichedPhotos && scanResult.enrichedPhotos.length > 0 ? (
                <img
                  className="w-full h-full object-cover transition-transform group-hover:scale-105"
                  alt={scanResult.commonName}
                  src={scanResult.enrichedPhotos[selectedPhotoIndex] || scanResult.enrichedPhotos[0]}
                />
              ) : capturedImage ? (
                <img className="w-full h-full object-cover" alt={scanResult.commonName} src={capturedImage} />
              ) : (
                <span className="material-symbols-outlined text-[36px] text-secondary">nature</span>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col">
              <div className="flex items-center gap-1">
                <span className="font-label-sm text-[10px] uppercase font-bold text-secondary tracking-widest capitalize">
                  {scanResult.category}
                </span>
                <span className="text-outline-variant text-[10px]">•</span>
                <span className="font-label-sm text-[10px] text-on-surface-variant truncate">
                  Group: {scanResult.taxonomicRank}
                </span>
              </div>
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold leading-tight truncate">
                {scanResult.commonName}
              </h2>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-[10px] uppercase font-bold text-outline">Science name:</span>
                <p className="font-body-sm text-body-sm text-on-surface-variant italic truncate">
                  {scanResult.scientificName}
                </p>
              </div>
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-[11px] font-semibold">
                  {scanResult.taxonomicRank === 'species' ? 'Exact Match' : 'Family Group'}
                </span>
                {(() => {
                  const rawFlags: any = scanResult.safetyFlags;
                  const flagList = Array.isArray(rawFlags)
                    ? rawFlags.map((f: any) => String(f || '').trim().toLowerCase())
                    : [];
                  const isVenomous = Boolean(rawFlags?.venomous || flagList.includes('venomous'));
                  const isToxic = Boolean(rawFlags?.toxic || flagList.includes('toxic') || flagList.includes('poisonous'));
                  const isEndangered = Boolean(rawFlags?.endangered || flagList.includes('endangered'));
                  const isInvasive = Boolean(rawFlags?.invasive || flagList.includes('invasive'));
                  return (
                    <>
                      {isVenomous && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container border border-error/35 font-label-sm text-[11px] font-bold">
                          <span className="material-symbols-outlined text-[13px]" aria-hidden="true">warning</span>
                          <span>Venomous: do not touch</span>
                        </span>
                      )}
                      {isToxic && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container border border-error/35 font-label-sm text-[11px] font-bold">
                          <span className="material-symbols-outlined text-[13px]" aria-hidden="true">science</span>
                          <span>Poisonous: do not eat</span>
                        </span>
                      )}
                      {isEndangered && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-label-sm text-[11px] font-semibold">
                          <span>Endangered: protect</span>
                          <InfoTooltip text={getConservationMeaning('EN')} />
                        </span>
                      )}
                      {isInvasive && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-label-sm text-[11px] font-semibold">
                          <span>Invasive species</span>
                        </span>
                      )}
                    </>
                  );
                })()}
                {scanResult.iNatObservationsCount && (
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-[11px] font-medium">
                    {scanResult.iNatObservationsCount.toLocaleString()} Wild Sightings
                  </span>
                )}
              </div>
            </div>

            {/* Circular Match Score Ring Indicator */}
            <div className="relative flex flex-col items-center justify-center shrink-0 w-16 h-16">
              <svg className="w-14 h-14 -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-surface-container-high"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.5"
                ></path>
                <path
                  className={scanResult.confidence >= 0.6 ? 'text-secondary' : 'text-tertiary'}
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray={`${Math.round(scanResult.confidence * 100)}, 100`}
                  strokeLinecap="round"
                  strokeWidth="3.5"
                ></path>
              </svg>
              <div className="absolute flex flex-col items-center leading-none">
                <span className="font-label-sm text-[12px] font-bold text-on-surface">
                  {(scanResult.confidence * 100).toFixed(0)}%
                </span>
                <span className="font-label-sm text-[8px] text-on-surface-variant">SURE</span>
              </div>
              <div className="absolute -bottom-1 -right-1">
                <InfoTooltip text={getMatchScoreMeaning(scanResult.confidence)} iconSize={13} />
              </div>
            </div>
          </div>

          {/* REAL DATA ENRICHMENT: iNaturalist & Wikipedia Photo Gallery */}
          {scanResult.enrichedPhotos && scanResult.enrichedPhotos.length > 0 && (
            <div className="flex flex-col gap-2 p-3 bg-surface-container rounded-2xl border border-outline-variant/20">
              <div className="flex items-center justify-between text-xs">
                <span className="font-label-sm font-bold uppercase tracking-wider text-secondary flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">collections</span>
                  <span>Verified Wild Photos (iNaturalist & Wiki)</span>
                </span>
                <span className="text-[11px] text-on-surface-variant truncate max-w-[180px]">
                  {scanResult.photoCredit || 'Community Attributed'}
                </span>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1">
                {scanResult.enrichedPhotos.map((url, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedPhotoIndex(idx)}
                    className={`relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                      selectedPhotoIndex === idx
                        ? 'border-primary shadow-md scale-105'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img alt={`Observation ${idx + 1}`} src={url} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>

              {scanResult.wikiDescription && (
                <p className="font-body-sm text-[11px] text-on-surface-variant line-clamp-2 leading-relaxed pt-1 border-t border-outline-variant/20">
                  {scanResult.wikiDescription}
                </p>
              )}
            </div>
          )}

          {/* Why We Matched This Card */}
          <div className="p-3 rounded-2xl bg-surface-container text-on-surface text-xs leading-relaxed border border-outline-variant/20">
            <strong className="text-primary font-semibold block mb-0.5">Why we matched this:</strong>
            {scanResult.reasoning}
          </div>

          {/* Safety Flag & Category Guidance Links, Yellow Caution Box, and Low-Confidence Flag Warning */}
          {(() => {
            const rawFlags: any = scanResult.safetyFlags;
            const flagList = Array.isArray(rawFlags)
              ? rawFlags.map((f: any) => String(f || '').trim().toLowerCase())
              : [];
            const isVenomous = Boolean(rawFlags?.venomous || flagList.includes('venomous'));
            const isToxic = Boolean(rawFlags?.toxic || flagList.includes('toxic') || flagList.includes('poisonous'));
            const isEndangered = Boolean(rawFlags?.endangered || flagList.includes('endangered'));
            const isInvasive = Boolean(rawFlags?.invasive || flagList.includes('invasive'));
            const hasAnyFlag = isVenomous || isToxic || isEndangered || isInvasive;

            const cat = (scanResult.category || '').trim().toLowerCase();
            const combinedName = `${scanResult.commonName || ''} ${scanResult.scientificName || ''}`.toLowerCase();
            const suggestsSnake = /\b(snake|viper|cobra|python|boa|rattlesnake|mamba|adder|krait|taipan|copperhead|cottonmouth|moccasin|asp|anaconda|crotalus|vipera|naja)\b/i.test(
              combinedName
            );

            const venomousSafetyRoute =
              cat === 'reptiles' || cat === 'reptile' || suggestsSnake
                ? '/safety/snakebite'
                : cat === 'insects' || cat === 'insect' || cat === 'arachnid' || cat === 'arachnids'
                ? '/safety/scorpion-spider'
                : '/safety';

            const toxicSafetyRoute =
              cat === 'plants' || cat === 'plant'
                ? '/safety/poisonous-plant'
                : cat === 'fungi' || cat === 'fungus' || cat === 'mushroom' || cat === 'mushrooms'
                ? '/safety/wild-mushroom'
                : '/safety';

            const isFungi = cat === 'fungi' || cat === 'fungus';
            const isPlant = cat === 'plants' || cat === 'plant';
            const isReptile = cat === 'reptiles' || cat === 'reptile';

            const yellowNoticeText = isFungi
              ? 'Never eat a wild mushroom because of an app. Ask a local expert.'
              : isPlant
              ? 'Never eat a wild plant because of an app. Ask a local expert.'
              : isReptile
              ? 'Never touch or handle a wild reptile because of an app. Ask a local expert.'
              : null;

            return (
              <>
                {isLowConfidence && hasAnyFlag && (
                  <div className="p-3.5 rounded-2xl bg-error-container/60 border border-error/40 flex items-start gap-2.5 text-on-error-container">
                    <span className="material-symbols-outlined text-[20px] text-error shrink-0 mt-0.5" aria-hidden="true">
                      gpp_maybe
                    </span>
                    <p className="font-label-md text-xs sm:text-sm font-bold leading-relaxed">
                      WildDex AI is not sure about this match. Treat it as dangerous until an expert checks.
                    </p>
                  </div>
                )}

                {!scanResult.notASpecies && yellowNoticeText && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5">
                    <span className="material-symbols-outlined text-[20px] text-amber-700 shrink-0 mt-0.5" aria-hidden="true">
                      warning
                    </span>
                    <p className="font-body-sm text-xs sm:text-sm font-semibold leading-relaxed">
                      {yellowNoticeText}
                    </p>
                  </div>
                )}

                {(isVenomous || isToxic) && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    {isVenomous && (
                      <Link
                        to={venomousSafetyRoute}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-full bg-error text-on-error font-label-md text-xs sm:text-sm font-bold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          medical_services
                        </span>
                        <span>What to do if bitten</span>
                      </Link>
                    )}

                    {isToxic && (
                      <Link
                        to={toxicSafetyRoute}
                        className="flex-1 min-h-[44px] px-4 py-2.5 rounded-full bg-error-container text-on-error-container border border-error/35 font-label-md text-xs sm:text-sm font-bold hover:opacity-95 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                          health_and_safety
                        </span>
                        <span>Poison safety steps</span>
                      </Link>
                    )}
                  </div>
                )}

                {/* Safety Tips */}
                <div className="grid grid-cols-2 gap-2">
                  {isVenomous ? (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-error-container text-on-error-container">
                      <span className="material-symbols-outlined text-[18px]">warning</span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-sm text-[11px] font-bold leading-none">Venomous: do not touch</span>
                        <span className="font-body-sm text-[10px] opacity-90 truncate">Stay back safely</span>
                      </div>
                    </div>
                  ) : isToxic ? (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-error-container text-on-error-container">
                      <span className="material-symbols-outlined text-[18px]">science</span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-sm text-[11px] font-bold leading-none">Poisonous: do not eat</span>
                        <span className="font-body-sm text-[10px] opacity-90 truncate">
                          Do not touch or eat
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-secondary-fixed text-on-secondary-fixed">
                      <span className="material-symbols-outlined text-[18px] text-secondary">check_circle</span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-sm text-[11px] font-bold leading-none">Safe from Venom</span>
                        <span className="font-body-sm text-[10px] opacity-90 truncate">No poisonous bite or sting</span>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-container-high text-on-surface">
                    <span className="material-symbols-outlined text-[18px] text-primary">eco</span>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="font-label-sm text-[11px] font-bold leading-none">
                          {isEndangered ? 'In Danger' : 'Not in Danger'}
                        </span>
                        <InfoTooltip text={getConservationMeaning(isEndangered ? 'EN' : 'LC')} iconSize={12} />
                      </div>
                      <span className="font-body-sm text-[10px] text-on-surface-variant truncate">
                        {isEndangered ? 'Needs protection' : 'Common, Not in Danger'}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}

          {/* Fun Facts */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-2xl bg-surface-container flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary">forest</span>
                <span className="font-label-sm text-label-sm font-medium">Where It Lives</span>
              </div>
              <p className="font-label-md text-label-md text-on-surface font-semibold truncate">
                {scanResult.quickFacts.habitat}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-surface-container flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary">restaurant</span>
                <span className="font-label-sm text-label-sm font-medium">What It Eats</span>
              </div>
              <p className="font-label-md text-label-md text-on-surface font-semibold truncate">
                {scanResult.quickFacts.diet}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-surface-container flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary">hourglass_bottom</span>
                <span className="font-label-sm text-label-sm font-medium">How Long It Lives</span>
              </div>
              <p className="font-label-md text-label-md text-on-surface font-semibold truncate">
                {scanResult.quickFacts.lifespan}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-surface-container flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary">straighten</span>
                <span className="font-label-sm text-label-sm font-medium">How Big It Gets</span>
              </div>
              <p className="font-label-md text-label-md text-on-surface font-semibold truncate">
                {scanResult.quickFacts.size}
              </p>
            </div>
          </div>

          {/* Other Possible Matches */}
          {scanResult.top3AlternateMatches && scanResult.top3AlternateMatches.length > 0 && (
            <div className="flex flex-col gap-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-label-sm text-label-sm text-on-surface-variant font-bold tracking-wider uppercase">
                  Other Possible Matches
                </span>
                <span className="text-[11px] text-primary font-medium">
                  {isLowConfidence ? 'Check these options closely' : 'Other possibilities'}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {scanResult.top3AlternateMatches.map((alt, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-surface-container flex flex-col gap-1 border border-outline-variant/30"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-label-md text-label-md font-bold text-on-surface">
                        {alt.commonName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant text-[11px] font-medium">
                        {(alt.confidence * 100).toFixed(0)}% sure
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] uppercase font-bold text-outline">Science name:</span>
                      <span className="font-body-sm text-body-sm italic text-on-surface-variant">
                        {alt.scientificName}
                      </span>
                    </div>
                    <p className="font-body-sm text-[11px] text-on-surface-variant mt-0.5">
                      <strong className="text-secondary">Difference: </strong>
                      {alt.distinctionReason}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Visible Save Error with Retry Button (Requirement 4) */}
          {saveError && (
            <div className="p-3.5 rounded-2xl bg-error-container text-on-error-container text-xs flex flex-col gap-2 border border-error/30 animate-in fade-in">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[20px] text-error shrink-0 mt-0.5">error</span>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-on-error-container">Could Not Save Specimen</p>
                  <p className="opacity-90 mt-0.5 leading-relaxed break-words">{saveError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleAddToCollection}
                disabled={isSavingToDex}
                className="self-end px-4 py-1.5 rounded-full bg-error text-on-error font-bold text-xs shadow-sm hover:opacity-90 active:scale-95 transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]">refresh</span>
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* WIRED UP SCAN RESULT SHEET BUTTONS: View Details, Add to Collection, Share */}
          <div className="flex items-center gap-2 pt-2">
            {/* 1. View Details Button */}
            <button
              onClick={handleViewDetails}
              disabled={scanResult.notASpecies}
              className={`flex-1 h-12 rounded-full font-label-lg text-label-lg flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 ${
                scanResult.notASpecies
                  ? 'bg-surface-container-highest text-on-surface-variant opacity-60 cursor-not-allowed'
                  : 'bg-primary text-on-primary hover:bg-primary-container hover:text-on-primary-container'
              }`}
            >
              <span>View Details</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>

            {/* 2. Add to Collection Button */}
            <button
              aria-label={isSavingToDex ? 'Saving to Collection...' : isSavedInDex ? 'Saved in Collection' : 'Add to Collection'}
              onClick={handleAddToCollection}
              disabled={scanResult.notASpecies || isSavingToDex}
              className={`w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-all shadow-sm ${
                isSavedInDex
                  ? 'bg-secondary text-on-secondary ring-2 ring-secondary/50'
                  : 'bg-secondary-container text-on-secondary-container hover:bg-secondary-container/80'
              }`}
              type="button"
              title={isSavedInDex ? 'Saved to My Collection' : 'Add to Collection'}
            >
              {isSavingToDex ? (
                <span className="material-symbols-outlined text-[20px] animate-spin">
                  progress_activity
                </span>
              ) : (
                <span
                  className="material-symbols-outlined text-[20px]"
                  style={{ fontVariationSettings: isSavedInDex ? "'FILL' 1" : "'FILL' 0" }}
                >
                  {isSavedInDex ? 'check' : 'bookmark_add'}
                </span>
              )}
            </button>

            {/* 3. Share Button */}
            <button
              aria-label="Share"
              onClick={handleShare}
              className="w-12 h-12 rounded-full bg-surface-container text-on-surface-variant flex items-center justify-center active:scale-95 transition-transform shadow-sm hover:bg-surface-container-high hover:text-on-surface"
              type="button"
              title="Share"
            >
              <span className="material-symbols-outlined text-[20px]">share</span>
            </button>
          </div>

          {!scanResult.notASpecies && inferCareKindFromCategory(scanResult.category) !== null && (
            <button
              type="button"
              onClick={() => {
                const kind = inferCareKindFromCategory(scanResult.category);
                if (!kind) return;
                if (!currentUser) {
                  setAuthModalOpen(true);
                  showToast('Please sign in to add to My Care');
                  return;
                }
                setCarePrefill({
                  kind,
                  speciesCommon: scanResult.commonName || '',
                  speciesScientific: scanResult.scientificName || '',
                });
                setCareModalOpen(true);
              }}
              className="w-full min-h-[44px] px-4 rounded-full bg-secondary-container/75 hover:bg-secondary-container text-on-secondary-container font-label-md text-label-md font-semibold flex items-center justify-center gap-2 transition-colors active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">favorite</span>
              <span>Add to My Care</span>
            </button>
          )}

          {(capturedImage || (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0])) && (
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  setAuthModalOpen(true);
                  showToast('Please sign in to ask the community');
                  return;
                }
                const photoSourceUrl =
                  capturedImage || (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) || '';
                const category = mapScanCategoryToAskCategory(scanResult.category);
                const rawName = (scanResult.commonName || '').trim();
                const title =
                  !scanResult.notASpecies &&
                  rawName &&
                  rawName.toLowerCase() !== 'unknown'
                    ? `Is this a ${rawName}?`.slice(0, 120)
                    : 'What is this?';
                setAskPrefill({
                  photoSourceUrl,
                  category,
                  title,
                });
                setAskModalOpen(true);
              }}
              className="w-full min-h-[44px] px-4 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold flex items-center justify-center gap-2 transition-colors active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px]">help</span>
              <span>Ask the community</span>
            </button>
          )}

          {!scanResult.notASpecies && isPlantOrAnimalCategory(scanResult.category) && (
            <button
              type="button"
              onClick={handleOpenGroupSharePicker}
              className="w-full min-h-[40px] px-4 rounded-full bg-surface-container hover:bg-surface-container-high text-on-surface font-label-md text-xs sm:text-label-md font-semibold flex items-center justify-center gap-2 transition-colors active:scale-95"
            >
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                groups
              </span>
              <span>Share in a group</span>
            </button>
          )}

          {/* Scan Result Footer: Safety Guide Link on every scan */}
          <div className="pt-2 border-t border-outline-variant/20 flex items-center justify-center">
            <Link
              to="/safety"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                health_and_safety
              </span>
              <span>Safety Guide</span>
            </Link>
          </div>
        </section>
      )}

      {/* SHARE MODAL DIALOG */}
      {showShareModal && scanResult && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-surface rounded-3xl p-6 shadow-2xl flex flex-col gap-4 border border-outline-variant/30">
            <div className="flex items-center justify-between pb-2 border-b border-outline-variant/20">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[22px]">share</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Share Discovery
                </h3>
              </div>
              <button
                onClick={() => setShowShareModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Share Preview Card */}
            <div className="rounded-2xl bg-surface-container p-3 flex items-center gap-3 border border-outline-variant/30">
              <div className="w-14 h-14 rounded-xl overflow-hidden bg-surface-container-high shrink-0 flex items-center justify-center text-secondary">
                {(scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) || capturedImage ? (
                  <img
                    src={
                      (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) ||
                      capturedImage ||
                      ''
                    }
                    alt={scanResult.commonName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="material-symbols-outlined text-[24px]">photo_camera</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <span className="font-label-sm text-[10px] uppercase font-bold text-secondary">
                  WildDex Sighting
                </span>
                <h4 className="font-label-md font-bold text-on-surface truncate">
                  {scanResult.commonName}
                </h4>
                <p className="font-body-sm text-[11px] text-on-surface-variant italic truncate">
                  {scanResult.scientificName}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-surface-container-low text-xs text-on-surface-variant space-y-1">
              <p>Observation link and diagnosis copied to clipboard!</p>
              <p className="text-[11px] opacity-80">
                You can paste this in field chats, natural history forums, or message to peers.
              </p>
            </div>

            <button
              onClick={() => {
                setShowShareModal(false);
                showToast('Ready to share in your favorite app!');
              }}
              className="w-full h-11 rounded-full bg-primary text-on-primary font-label-md font-semibold active:scale-95 transition-transform"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* MODAL: ADD SPECIMEN TO FIRESTORE & STORAGE */}
      {showSaveModal && scanResult && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-surface rounded-3xl p-6 shadow-2xl flex flex-col gap-4 border border-outline-variant/30 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-outline-variant/20">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[22px]">bookmark_add</span>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Save to My Collection
                </h3>
              </div>
              <button
                onClick={() => setShowSaveModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Specimen Header Card */}
            <div className="rounded-2xl bg-surface-container p-3 flex items-center gap-3 border border-outline-variant/30">
              <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container-high shrink-0 relative flex items-center justify-center text-secondary">
                {capturedImage || (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) ? (
                  <img
                    src={
                      capturedImage ||
                      (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) ||
                      ''
                    }
                    alt={scanResult.commonName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="material-symbols-outlined text-[26px]">photo_camera</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-label-sm text-[10px] uppercase font-bold text-secondary capitalize">
                    {scanResult.category}
                  </span>
                  <span className="text-outline-variant">•</span>
                  <span className="font-label-sm text-[10px] text-on-surface-variant font-medium">
                    {(scanResult.confidence * 100).toFixed(0)}% sure
                  </span>
                </div>
                <h4 className="font-label-lg font-bold text-on-surface truncate">
                  {scanResult.commonName}
                </h4>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] uppercase font-bold text-outline">Science name:</span>
                  <p className="font-body-sm text-xs text-on-surface-variant italic truncate">
                    {scanResult.scientificName}
                  </p>
                </div>
              </div>
            </div>

            {/* Album Selection */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-xs font-bold text-on-surface">
                Choose Album
              </label>
              <select
                value={selectedAlbumId}
                onChange={(e) => setSelectedAlbumId(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-surface-container border border-outline-variant/40 text-on-surface font-body-sm text-sm"
              >
                <option value="default">All Saved Items</option>
                {userAlbums.map((alb) => (
                  <option key={alb.id} value={alb.id}>
                    {alb.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Location Permission Toggle */}
            <div className="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/30 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-secondary text-[20px] mt-0.5">location_on</span>
                <div>
                  <p className="font-label-md text-xs font-bold text-on-surface">
                    Save Where You Found It
                  </p>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    Saves your location with this photo only if you allow it.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={includeGps}
                onChange={(e) => setIncludeGps(e.target.checked)}
                className="w-5 h-5 rounded accent-primary mt-1 cursor-pointer"
              />
            </div>

            {/* Notes Input */}
            <div className="flex flex-col gap-1.5">
              <label className="font-label-md text-xs font-bold text-on-surface">
                Notes (Optional)
              </label>
              <textarea
                value={saveNotes}
                onChange={(e) => setSaveNotes(e.target.value)}
                placeholder="What was it doing, what did you notice..."
                rows={2}
                className="w-full p-2.5 rounded-xl bg-surface-container border border-outline-variant/40 text-on-surface font-body-sm text-xs resize-none"
              />
            </div>

            {/* Visible Error Message with Retry Button (Requirement 1: No silent failures) */}
            {saveError && (
              <div className="p-3.5 rounded-2xl bg-error-container text-on-error-container text-xs flex flex-col gap-2 border border-error/30 animate-in fade-in">
                <div className="flex items-start gap-2">
                  <span className="material-symbols-outlined text-[18px] text-error shrink-0 mt-0.5">error</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-on-error-container">Could Not Save Specimen</p>
                    <p className="opacity-90 mt-0.5 leading-relaxed">{saveError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmSaveToFirebase}
                  className="self-end px-3.5 py-1.5 rounded-full bg-error text-on-error font-bold text-[11px] shadow-sm hover:opacity-90 active:scale-95 transition-all"
                >
                  Retry Save
                </button>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="flex-1 py-3 rounded-full bg-surface-container text-on-surface font-label-md font-semibold active:scale-95 transition-transform"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingToDex}
                onClick={handleConfirmSaveToFirebase}
                className="flex-1 py-3 rounded-full bg-primary text-on-primary font-label-md font-bold flex items-center justify-center gap-2 shadow-md active:scale-95 transition-transform disabled:opacity-50"
              >
                {isSavingToDex ? (
                  <>
                    <span className="material-symbols-outlined text-[18px] animate-spin">progress_activity</span>
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[18px]">bookmark</span>
                    <span>Save</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: 5 TEST CASES & SYSTEM PROMPT INSPECTOR */}
      {showTestCasesModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="w-full max-w-xl bg-surface rounded-3xl p-6 shadow-2xl flex flex-col gap-4 max-h-[85vh] overflow-y-auto border border-outline-variant/30">
            <div className="flex items-center justify-between pb-2 border-b border-outline-variant/30">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[24px]">fact_check</span>
                <div>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    Scanner Prompt & 5 Test Cases
                  </h3>
                  <span className="font-label-sm text-[11px] text-on-surface-variant">
                    WildDex AI
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowTestCasesModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* System Instruction Overview */}
            <div className="p-3.5 rounded-2xl bg-surface-container-low border border-outline-variant/30 text-xs text-on-surface-variant space-y-1">
              <strong className="text-primary block font-semibold">Active System Instruction Directives:</strong>
              <ul className="list-disc list-inside space-y-0.5">
                <li>Identify only clearly visible traits (no hallucinations).</li>
                <li>Assign low confidence (&lt; 0.60) for blurry or partial subjects.</li>
                <li>Prefer genus-level answers over wrong species-level guesses.</li>
                <li>Never fabricate scientific names (authentic binomials only).</li>
                <li>Flag inanimate / synthetic items as notASpecies: true (0% confidence).</li>
              </ul>
            </div>

            {/* List of 5 Test Cases with Run Buttons */}
            <div className="flex flex-col gap-3">
              <span className="font-label-md text-label-md font-bold text-on-surface">
                Select Test Case to Execute:
              </span>
              {testCases.map((tc, idx) => (
                <div
                  key={tc.id}
                  className="p-3.5 rounded-2xl bg-surface-container hover:bg-surface-container-high transition-colors flex flex-col gap-2 border border-outline-variant/20"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-[10px] font-bold">
                        Case {idx + 1}
                      </span>
                      <h4 className="font-label-md text-label-md font-bold text-on-surface mt-1">
                        {tc.title}
                      </h4>
                    </div>
                    <button
                      onClick={() => handleSelectTestCase(tc)}
                      className="px-3 py-1.5 rounded-full bg-primary text-on-primary font-label-sm text-label-sm font-semibold hover:bg-primary-container active:scale-95 transition-all shrink-0"
                    >
                      Run Case
                    </button>
                  </div>

                  <p className="font-body-sm text-[12px] text-on-surface-variant">
                    {tc.scenario}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-outline-variant/20">
                    <div>
                      <span className="text-outline">Expected Taxon: </span>
                      <strong className="text-on-surface">{tc.expectedOutput.commonName}</strong> (<em>{tc.expectedOutput.scientificName}</em>)
                    </div>
                    <div>
                      <span className="text-outline">Expected Conf: </span>
                      <strong className={tc.expectedOutput.confidence < 0.6 ? 'text-tertiary font-bold' : 'text-primary font-bold'}>
                        {(tc.expectedOutput.confidence * 100).toFixed(0)}%
                      </strong> ({tc.expectedOutput.taxonomicRank})
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2">
              <button
                onClick={() => setShowTestCasesModal(false)}
                className="w-full h-11 rounded-full bg-surface-container-high text-on-surface font-label-md text-label-md font-semibold"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}

      <CareSubjectFormModal
        isOpen={careModalOpen}
        subjectToEdit={null}
        prefill={carePrefill}
        onClose={() => setCareModalOpen(false)}
        onSaved={(saved: CareSubject) => {
          setCareModalOpen(false);
          showToast(`Added ${saved.name} to My Care`);
        }}
      />

      <AskQuestionFormModal
        isOpen={askModalOpen}
        questionToEdit={null}
        prefill={askPrefill}
        onClose={() => setAskModalOpen(false)}
        onSaved={(_saved: AskQuestion) => {
          setAskModalOpen(false);
          showToast('Posted to Ask the community');
        }}
      />

      {/* MODAL: PICK JOINED GROUP TO SHARE SCAN RESULT */}
      {groupPickerOpen && scanResult && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-group-picker-title"
          onClick={() => setGroupPickerOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-surface rounded-3xl p-5 shadow-2xl border border-outline-variant/30 space-y-4 max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant/20">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-primary text-[22px] shrink-0">
                  groups
                </span>
                <h3
                  id="share-group-picker-title"
                  className="font-headline-sm text-base text-on-surface font-bold truncate"
                >
                  Share in a group
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGroupPickerOpen(false)}
                aria-label="Close group picker"
                className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="overflow-y-auto space-y-2 pr-0.5">
              {joinedGroupsLoading ? (
                <div className="space-y-2 animate-pulse" aria-label="Loading joined groups">
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="h-14 rounded-2xl bg-surface-container-high" />
                  ))}
                </div>
              ) : joinedGroupsError ? (
                <div className="p-4 rounded-2xl bg-error-container/25 border border-error/35 text-center space-y-2.5">
                  <p className="text-xs text-error font-medium">{joinedGroupsError}</p>
                  <button
                    type="button"
                    onClick={loadJoinedGroupsForShare}
                    className="px-4 py-1.5 min-h-[38px] rounded-full bg-error text-on-error text-xs font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : joinedGroupsForShare.length === 0 ? (
                <div className="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/25 text-center space-y-3">
                  <p className="text-sm text-on-surface-variant">
                    You have not joined any groups yet. Join a group first to share sightings there.
                  </p>
                  <Link
                    to="/groups"
                    onClick={() => setGroupPickerOpen(false)}
                    className="inline-flex items-center justify-center px-5 py-2.5 min-h-[42px] rounded-full bg-primary text-on-primary text-xs font-semibold"
                  >
                    Find groups
                  </Link>
                </div>
              ) : (
                joinedGroupsForShare.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => handleSelectGroupForShare(group)}
                    className="w-full p-3 rounded-2xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/25 flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-secondary-container/50 text-primary flex items-center justify-center shrink-0">
                        <GroupIcon icon={group.icon} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-label-md text-sm font-bold text-on-surface truncate">
                          {group.name}
                        </p>
                        {group.description && (
                          <p className="text-xs text-on-surface-variant truncate">
                            {group.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="material-symbols-outlined text-[18px] text-on-surface-variant shrink-0">
                      arrow_forward
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
