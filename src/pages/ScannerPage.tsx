import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  scanSpecimenImage,
  compressImage,
  getAllScannerTestCases,
  EnrichedSpecimenScanResult,
  submitScanFeedback,
  ScanFeedbackOutcome,
} from '../services/scannerService';
import { ScannerTestCase } from '../config/scannerPrompt';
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
import { getConservationMeaning } from '../utils/formatters';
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
  const [compressedPhotoPayload, setCompressedPhotoPayload] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [retryImagePayload, setRetryImagePayload] = useState<string | null>(null);

  // Honest-uncertainty result & second-look states
  const [selectedCandidateIndex, setSelectedCandidateIndex] = useState<number>(0);
  const [candidatePhotos, setCandidatePhotos] = useState<
    Record<string, { url: string | null; loading: boolean }>
  >({});
  const [candidatePhotoErrors, setCandidatePhotoErrors] = useState<Record<string, boolean>>({});
  const [lookAlikesOpen, setLookAlikesOpen] = useState<boolean>(false);
  const [userConfirmedSelf, setUserConfirmedSelf] = useState<boolean>(false);
  const [secondLookConfirmOpen, setSecondLookConfirmOpen] = useState<boolean>(false);
  const [isSecondLookLoading, setIsSecondLookLoading] = useState<boolean>(false);
  const [secondLookResult, setSecondLookResult] = useState<EnrichedSpecimenScanResult | null>(null);
  const [secondLookError, setSecondLookError] = useState<string | null>(null);
  const [hasUsedSecondLook, setHasUsedSecondLook] = useState<boolean>(false);

  // Scan accuracy feedback ("Was this right?")
  const [feedbackVisible, setFeedbackVisible] = useState<boolean>(false);
  const [feedbackNoOpen, setFeedbackNoOpen] = useState<boolean>(false);
  const [feedbackCorrectName, setFeedbackCorrectName] = useState<string>('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState<boolean>(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState<boolean>(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [pendingFeedback, setPendingFeedback] = useState<{
    outcome: ScanFeedbackOutcome;
    correctName?: string;
  } | null>(null);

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

  const testCases = getAllScannerTestCases();

  // Active scan result state (shows result only after a real scan response)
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

  // Build selectable candidate list (main match + up to 3 alternates)
  const candidateChoices = React.useMemo(() => {
    if (!scanResult) return [];
    const mainName = (scanResult.commonName || '').trim();
    const mainSci = (scanResult.scientificName || '').trim();
    const list: Array<{
      commonName: string;
      scientificName: string;
      confidence?: number;
      category: string;
      isMain: boolean;
    }> = [];

    if (mainName && mainName.toLowerCase() !== 'unknown' && scanResult.confidence !== 0) {
      list.push({
        commonName: mainName,
        scientificName: mainSci,
        confidence: scanResult.hasConfidence === false ? undefined : scanResult.confidence,
        category: scanResult.category || 'other',
        isMain: true,
      });
    }

    const alts = Array.isArray(scanResult.alternateMatches)
      ? scanResult.alternateMatches
      : Array.isArray(scanResult.top3AlternateMatches)
      ? scanResult.top3AlternateMatches
      : [];

    for (const alt of alts.slice(0, 3)) {
      const altName = (alt.commonName || '').trim();
      const altSci = (alt.scientificName || '').trim();
      if (!altName && !altSci) continue;
      list.push({
        commonName: altName || altSci,
        scientificName: altSci,
        confidence: typeof alt.confidence === 'number' ? alt.confidence : undefined,
        category: scanResult.category || 'other',
        isMain: false,
      });
    }

    return list;
  }, [scanResult]);

  const selectedCandidate = candidateChoices[selectedCandidateIndex] || candidateChoices[0] || null;

  // Lazy-load iNaturalist autocomplete thumbnails for main match + up to 3 alternates
  useEffect(() => {
    if (!scanResult || candidateChoices.length === 0) {
      setCandidatePhotos({});
      return;
    }

    const controller = new AbortController();

    const initialMap: Record<string, { url: string | null; loading: boolean }> = {};
    candidateChoices.forEach((cand, idx) => {
      const q = cand.scientificName && cand.scientificName !== 'N/A'
        ? cand.scientificName
        : cand.commonName;
      const key = `${idx}:${q}`;
      initialMap[key] = { url: null, loading: Boolean(q) };
    });
    setCandidatePhotos(initialMap);

    candidateChoices.forEach(async (cand, idx) => {
      const q = cand.scientificName && cand.scientificName !== 'N/A'
        ? cand.scientificName
        : cand.commonName;
      const key = `${idx}:${q}`;
      if (!q) return;

      try {
        const res = await fetch(
          `https://api.inaturalist.org/v1/taxa/autocomplete?q=${encodeURIComponent(q)}&per_page=1`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`iNaturalist HTTP ${res.status}`);
        const json = await res.json();
        const first = Array.isArray(json?.results) ? json.results[0] : null;
        const photoUrl =
          first?.default_photo?.medium_url ||
          first?.default_photo?.square_url ||
          first?.default_photo?.url ||
          null;
        if (!controller.signal.aborted) {
          setCandidatePhotos((prev) => ({
            ...prev,
            [key]: { url: photoUrl, loading: false },
          }));
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setCandidatePhotos((prev) => ({
            ...prev,
            [key]: { url: null, loading: false },
          }));
        }
      }
    });

    return () => {
      controller.abort();
    };
  }, [scanResult, candidateChoices]);

  // Sync collection status directly with Supabase collection_items table
  useEffect(() => {
    let isSubscribed = true;
    const targetSci = selectedCandidate?.scientificName || scanResult?.scientificName;
    const checkCollectionStatus = async () => {
      if (!targetSci || targetSci === 'N/A') {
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
          .ilike('scientific_name', targetSci)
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
  }, [scanResult, selectedCandidate]);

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

  // Reveal "Was this right?" after viewing result for a few seconds or scrolling down
  useEffect(() => {
    if (!showResult || isScanning || !scanResult) {
      setFeedbackVisible(false);
      return;
    }

    const common = (scanResult.commonName || '').trim();
    const conf =
      typeof scanResult.confidence === 'number' && Number.isFinite(scanResult.confidence)
        ? scanResult.confidence
        : 0;
    const isUnknown =
      !common ||
      common.toLowerCase() === 'unknown' ||
      conf === 0 ||
      Boolean(scanResult.notASpecies);

    if (isUnknown) {
      setFeedbackVisible(false);
      return;
    }

    if (feedbackVisible) return;

    const initialScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const timer = window.setTimeout(() => {
      setFeedbackVisible(true);
    }, 3500);

    const handleScroll = () => {
      if (typeof window !== 'undefined' && Math.abs(window.scrollY - initialScrollY) >= 20) {
        setFeedbackVisible(true);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [showResult, isScanning, scanResult, feedbackVisible]);

  // Core specimen identification runner
  const performIdentification = async (imageDataUrl: string, testCaseIdToRun?: string) => {
    if (isScanning || cooldownSeconds > 0) return;

    setIsScanning(true);
    setScanError(null);
    setRetryImagePayload(imageDataUrl);
    setShowResult(false);
    setSelectedCandidateIndex(0);
    setCandidatePhotoErrors({});
    setLookAlikesOpen(false);
    setUserConfirmedSelf(false);
    setSecondLookConfirmOpen(false);
    setSecondLookResult(null);
    setSecondLookError(null);
    setHasUsedSecondLook(false);
    setFeedbackVisible(false);
    setFeedbackNoOpen(false);
    setFeedbackCorrectName('');
    setFeedbackSubmitting(false);
    setFeedbackSubmitted(false);
    setFeedbackError(null);
    setPendingFeedback(null);
    setIsSavedInDex(false);
    setSaveError(null);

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
      const compressedDataUrl = await compressImage(imageDataUrl, 768, 0.7);
      setCompressedPhotoPayload(compressedDataUrl);

      setScanStep('WildDex AI is analyzing this photo...');
      const enrichedResult = await scanSpecimenImage(compressedDataUrl, mode.toLowerCase(), testCaseIdToRun);

      setScanStep('Checking field details...');
      await new Promise((r) => setTimeout(r, 200));

      setScanResult(enrichedResult);
      setShowResult(true);

      const isUnknown =
        !enrichedResult.commonName ||
        enrichedResult.commonName.trim().toLowerCase() === 'unknown' ||
        enrichedResult.confidence === 0 ||
        Boolean(enrichedResult.notASpecies);

      if (isUnknown) {
        showToast('Could not find an animal or plant in this photo');
      } else if (enrichedResult.confidence < 0.8) {
        showToast('WildDex AI is not completely sure — please double-check');
      } else {
        showToast(`Likely match: ${enrichedResult.commonName}`);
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

  // Run Second Look using the compressed photo already in memory
  const handleRunSecondLook = async () => {
    if (
      isSecondLookLoading ||
      isScanning ||
      cooldownSeconds > 0 ||
      hasUsedSecondLook ||
      !scanResult
    ) {
      return;
    }

    const payloadPhoto = compressedPhotoPayload || retryImagePayload || capturedImage;
    if (!payloadPhoto) {
      setSecondLookError('No photo in memory for a second look. Please retake the photo.');
      return;
    }

    setSecondLookConfirmOpen(false);
    setIsSecondLookLoading(true);
    setSecondLookError(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setSecondLookError('Please sign in to get a second look.');
        showToast('Please sign in to scan');
        setAuthModalOpen(true);
        return;
      }

      const secondResult = await scanSpecimenImage(
        payloadPhoto,
        mode.toLowerCase(),
        undefined,
        { secondLook: true }
      );
      setSecondLookResult(secondResult);
      setHasUsedSecondLook(true);
    } catch (err: any) {
      console.error('Second look error:', err);
      setSecondLookError(
        err?.message || 'Could not get a second look right now. Please try again.'
      );
    } finally {
      setIsSecondLookLoading(false);
      setCooldownSeconds(15);
    }
  };

  // Retake photo handler: resets result and returns to live camera
  const handleRetakePhoto = () => {
    setShowResult(false);
    setScanResult(null);
    setSecondLookResult(null);
    setSecondLookError(null);
    setSecondLookConfirmOpen(false);
    setHasUsedSecondLook(false);
    setCapturedImage(null);
    setCompressedPhotoPayload(null);
    setRetryImagePayload(null);
    setScanError(null);
    setSaveError(null);
    setIsSavedInDex(false);
    setSelectedCandidateIndex(0);
    setUserConfirmedSelf(false);
    setLookAlikesOpen(false);
    setSelectedTestCaseId(null);
    setFeedbackVisible(false);
    setFeedbackNoOpen(false);
    setFeedbackCorrectName('');
    setFeedbackSubmitting(false);
    setFeedbackSubmitted(false);
    setFeedbackError(null);
    setPendingFeedback(null);
    if (!hasCamera) {
      initCamera();
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Submit scan accuracy feedback (one answer per result, never sends photo)
  const handleSubmitScanFeedback = async (
    outcome: ScanFeedbackOutcome,
    correctNameOverride?: string
  ) => {
    if (!scanResult || feedbackSubmitting || feedbackSubmitted) return;

    const trimmedCorrect =
      outcome === 'wrong'
        ? (correctNameOverride ?? feedbackCorrectName).trim().slice(0, 100)
        : undefined;

    setPendingFeedback({ outcome, correctName: trimmedCorrect });
    setFeedbackSubmitting(true);
    setFeedbackError(null);

    try {
      const predictedName = (selectedCandidate?.commonName || scanResult.commonName || '').trim();
      const predictedScientific =
        (selectedCandidate?.scientificName || scanResult.scientificName || '').trim() || null;
      const originalConfidence =
        typeof scanResult.confidence === 'number' && Number.isFinite(scanResult.confidence)
          ? scanResult.confidence
          : null;
      const category = (selectedCandidate?.category || scanResult.category || '').trim() || null;
      const isSecondLook = Boolean(
        secondLookResult || hasUsedSecondLook || scanResult.secondLook
      );

      await submitScanFeedback({
        predictedName,
        predictedScientific,
        confidence: originalConfidence,
        category,
        outcome,
        correctName: trimmedCorrect,
        secondLook: isSecondLook,
      });

      setFeedbackSubmitted(true);
      setFeedbackNoOpen(false);
      setPendingFeedback(null);
    } catch (err: any) {
      setFeedbackError(err?.message || 'Could not send feedback. Please try again.');
    } finally {
      setFeedbackSubmitting(false);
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
    if (scanResult.notASpecies || scanResult.confidence === 0) {
      showToast('No species match to open in encyclopedia.');
      return;
    }

    const chosenSci = selectedCandidate?.scientificName || scanResult.scientificName;
    const routeTarget =
      (selectedCandidateIndex === 0 && scanResult.matchedSpeciesId) ||
      (chosenSci || scanResult.commonName || 'species').toLowerCase().replace(/[^a-z0-9]+/g, '-');

    navigate(`/species/${encodeURIComponent(routeTarget)}`);
  };

  // ACTION 2: Add to Collection (Direct Supabase Storage + Database workflow)
  const handleAddToCollection = async () => {
    if (!scanResult) {
      console.warn('[Save Warning] No specimen scan result to save.');
      return;
    }

    const chosenCommon = (selectedCandidate?.commonName || scanResult.commonName || '').trim();
    const chosenSci = (selectedCandidate?.scientificName || scanResult.scientificName || '').trim();
    const chosenCategory = selectedCandidate?.category || scanResult.category || 'other';
    const effectiveConfidence =
      typeof selectedCandidate?.confidence === 'number'
        ? selectedCandidate.confidence
        : scanResult.confidence ?? 0;

    if (
      !chosenCommon ||
      chosenCommon.toLowerCase() === 'unknown' ||
      scanResult.confidence === 0 ||
      scanResult.notASpecies
    ) {
      showToast('Only identified animals and plants can be saved to your collection.');
      return;
    }

    if (isSavingToDex) return;

    // Requirement: Before saving, call supabase.auth.getUser(). If there is no real user, show "Please sign in to save" and stop.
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
          compressedPhotoPayload ||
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

      // (c) determine id_status and insert into collection_items with owner_id = user.id
      const idStatus: 'ai_guess' | 'unsure' | 'user_confirmed' =
        effectiveConfidence < 0.8 && userConfirmedSelf
          ? 'user_confirmed'
          : effectiveConfidence >= 0.8
          ? 'ai_guess'
          : 'unsure';

      try {
        const rarity = deriveRarityTier(scanResult.conservationStatusCode);
        const dbRow = {
          owner_id: user.id,
          album_id:
            selectedAlbumId && selectedAlbumId !== 'default' && selectedAlbumId !== 'all'
              ? selectedAlbumId
              : null,
          species_name: chosenCommon,
          scientific_name: chosenSci,
          category: chosenCategory,
          confidence: effectiveConfidence,
          rarity: rarity,
          photo_path: photoPath,
          lat: null,
          lng: null,
          id_status: idStatus,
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

      setIsSavedInDex(true);
      setSaveError(null);
      setShowSaveModal(false);
      showToast(idStatus === 'unsure' ? 'Saved as unconfirmed to My Collection' : 'Saved to My Collection');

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

  const openAskFromScan = () => {
    if (!scanResult) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      showToast('Please sign in to ask the community');
      return;
    }

    const photoSourceUrl =
      capturedImage ||
      compressedPhotoPayload ||
      (scanResult.enrichedPhotos && scanResult.enrichedPhotos[0]) ||
      '';
    const activeCat = selectedCandidate?.category || scanResult.category;
    const category = mapScanCategoryToAskCategory(activeCat);

    const activeName = (selectedCandidate?.commonName || scanResult.commonName || '').trim();
    const isValidName =
      Boolean(activeName) &&
      activeName.toLowerCase() !== 'unknown' &&
      activeName.toLowerCase() !== 'not a living species';

    const title = isValidName ? `Is this a ${activeName}?`.slice(0, 120) : 'What is this?';

    const suggestedNames: string[] = [];
    const pushUniqueName = (name?: string) => {
      const clean = (name || '').trim();
      if (
        clean &&
        clean.toLowerCase() !== 'unknown' &&
        clean.toLowerCase() !== 'not a living species' &&
        !suggestedNames.some((n) => n.toLowerCase() === clean.toLowerCase())
      ) {
        suggestedNames.push(clean);
      }
    };
    pushUniqueName(scanResult.commonName);
    for (const alt of scanResult.alternateMatches || scanResult.top3AlternateMatches || []) {
      if (suggestedNames.length >= 3) break;
      pushUniqueName(alt.commonName);
    }

    const description =
      suggestedNames.length > 0
        ? `WildDex AI suggested: ${suggestedNames.slice(0, 3).join(', ')}. I am not sure.`
        : 'I am not sure what this is. Can anyone help identify it?';

    setAskPrefill({
      photoSourceUrl,
      category,
      title,
      description,
    });
    setAskModalOpen(true);
  };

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
      {showResult && !isScanning && scanResult && (() => {
        const primaryCommon = (scanResult.commonName || '').trim();
        const primaryConfidence =
          typeof scanResult.confidence === 'number' && Number.isFinite(scanResult.confidence)
            ? scanResult.confidence
            : 0;
        const isUnknownOrZero =
          !primaryCommon ||
          primaryCommon.toLowerCase() === 'unknown' ||
          primaryConfidence === 0 ||
          Boolean(scanResult.notASpecies);

        const latestScansLeft =
          typeof secondLookResult?.scansLeft === 'number'
            ? secondLookResult.scansLeft
            : typeof scanResult.scansLeft === 'number'
            ? scanResult.scansLeft
            : undefined;

        const effectiveConfidence =
          typeof selectedCandidate?.confidence === 'number'
            ? selectedCandidate.confidence
            : primaryConfidence;

        // Safety flags parsing (supports string[] or boolean map)
        const rawFlags: any = scanResult.safetyFlags;
        const flagSet = new Set<string>(
          Array.isArray(scanResult.safetyFlagList)
            ? scanResult.safetyFlagList
            : Array.isArray(rawFlags)
            ? rawFlags.map((f: any) => String(f || '').trim().toLowerCase()).filter(Boolean)
            : []
        );
        const isVenomous = Boolean(rawFlags?.venomous || flagSet.has('venomous'));
        const isToxic = Boolean(
          rawFlags?.toxic || flagSet.has('toxic') || flagSet.has('poisonous')
        );
        const isEndangered = Boolean(rawFlags?.endangered || flagSet.has('endangered'));
        const isInvasive = Boolean(rawFlags?.invasive || flagSet.has('invasive'));
        const needsExpert = Boolean(scanResult.needsExpert);
        const hasRedSafetyAlert = isVenomous || isToxic || needsExpert;

        const cat = (selectedCandidate?.category || scanResult.category || '').trim().toLowerCase();
        const isFungi =
          cat === 'fungi' || cat === 'fungus' || cat === 'mushroom' || cat === 'mushrooms';
        const combinedName = `${selectedCandidate?.commonName || scanResult.commonName || ''} ${
          selectedCandidate?.scientificName || scanResult.scientificName || ''
        }`.toLowerCase();
        const suggestsSnake =
          /\b(snake|viper|cobra|python|boa|rattlesnake|mamba|adder|krait|taipan|copperhead|cottonmouth|moccasin|asp|anaconda|crotalus|vipera|naja)\b/i.test(
            combinedName
          );

        const venomousSafetyRoute =
          cat === 'reptiles' || cat === 'reptile' || suggestsSnake
            ? '/safety/snakebite'
            : cat === 'insects' ||
              cat === 'insect' ||
              cat === 'arachnid' ||
              cat === 'arachnids'
            ? '/safety/scorpion-spider'
            : '/safety';

        const toxicSafetyRoute =
          cat === 'plants' || cat === 'plant'
            ? '/safety/poisonous-plant'
            : isFungi
            ? '/safety/wild-mushroom'
            : '/safety';

        // Verdict banner tier
        const verdictTier =
          primaryConfidence >= 0.8
            ? {
                label: 'Likely match',
                icon: 'check_circle',
                boxClass: 'bg-emerald-50 border-emerald-300 text-emerald-950',
                iconClass: 'text-emerald-700',
              }
            : primaryConfidence >= 0.5
            ? {
                label: 'Possible match',
                icon: 'help',
                boxClass: 'bg-amber-50 border-amber-300 text-amber-950',
                iconClass: 'text-amber-700',
              }
            : {
                label: 'Not sure',
                icon: 'warning',
                boxClass: 'bg-orange-50 border-orange-300 text-orange-950',
                iconClass: 'text-orange-700',
              };

        // Uncertainty reasons & poor photo tip
        const uncertaintyList = Array.isArray(scanResult.uncertaintyReasons)
          ? scanResult.uncertaintyReasons.filter(Boolean)
          : [];
        const hasPhotoQualityIssue =
          scanResult.photoQuality === 'poor' || scanResult.photoQuality === 'fair';
        const showUncertaintySection =
          (primaryConfidence < 0.8 || hasPhotoQualityIssue) &&
          (uncertaintyList.length > 0 || hasPhotoQualityIssue);

        // Look-alikes
        const lookAlikes = Array.isArray(scanResult.lookAlikes)
          ? scanResult.lookAlikes.filter((l) => l && (l.commonName || l.scientificName))
          : [];

        // Optional quick facts (supports string[] or object)
        const quickFactsList = Array.isArray(scanResult.quickFactsList)
          ? scanResult.quickFactsList.filter(Boolean)
          : [];
        const quickFactsEntries =
          !Array.isArray(scanResult.quickFacts) && scanResult.quickFacts
            ? ([
                { label: 'Where It Lives', icon: 'forest', value: scanResult.quickFacts.habitat },
                { label: 'What It Eats', icon: 'restaurant', value: scanResult.quickFacts.diet },
                {
                  label: 'How Long It Lives',
                  icon: 'hourglass_bottom',
                  value: scanResult.quickFacts.lifespan,
                },
                { label: 'How Big It Gets', icon: 'straighten', value: scanResult.quickFacts.size },
              ].filter((entry) => Boolean(entry.value && entry.value.trim())))
            : [];

        // Second look comparison
        const firstSci = (scanResult.scientificName || '').trim().toLowerCase();
        const secondSci = (secondLookResult?.scientificName || '').trim().toLowerCase();
        const looksAgree = Boolean(firstSci && secondSci && firstSci === secondSci);

        // Unknown or 0% confidence screen (Requirement 2)
        if (isUnknownOrZero) {
          return (
            <section className="mt-2 mx-margin bg-surface-container-low rounded-3xl p-4 sm:p-space-md shadow-xl flex flex-col gap-4 border border-outline-variant/30 animate-in fade-in slide-in-from-bottom-8">
              <div className="p-4 rounded-2xl bg-orange-50 border border-orange-300 text-orange-950 space-y-2">
                <div className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-[24px] text-orange-700 shrink-0 mt-0.5">
                    search_off
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="font-headline-sm text-base sm:text-lg font-bold leading-snug">
                      WildDex AI could not find an animal or plant in this photo
                    </h2>
                    {scanResult.hasConfidence !== false && (
                      <p className="text-xs text-neutral-600 font-medium">
                        AI confidence {Math.round(primaryConfidence * 100)}%
                      </p>
                    )}
                    <p className="text-xs text-orange-900/90 leading-relaxed">
                      WildDex AI can be wrong. Check before you rely on this.
                    </p>
                  </div>
                </div>
                {typeof latestScansLeft === 'number' && (
                  <p className="text-xs text-neutral-600 font-medium pt-1 border-t border-orange-200/80">
                    {latestScansLeft} scans left today
                  </p>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-surface-container border border-outline-variant/25 space-y-2">
                <p className="font-label-md text-xs font-bold text-on-surface">
                  Tips for a clearer photo:
                </p>
                <ul className="space-y-1.5 text-xs text-on-surface-variant">
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">
                      center_focus_strong
                    </span>
                    <span>Keep the animal or plant centered in the frame</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">
                      wb_sunny
                    </span>
                    <span>Take the photo in good light</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">
                      blur_off
                    </span>
                    <span>Hold steady so there is no blur</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5">
                      local_florist
                    </span>
                    <span>For plants, include leaves, flowers or fruit</span>
                  </li>
                </ul>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={handleRetakePhoto}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-primary text-on-primary font-label-md text-sm font-bold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                >
                  <span className="material-symbols-outlined text-[18px]">photo_camera</span>
                  <span>Retake photo</span>
                </button>
              </div>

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
          );
        }

        return (
          <section className="mt-2 mx-margin bg-surface-container-low rounded-3xl p-4 sm:p-space-md shadow-xl flex flex-col gap-4 relative overflow-hidden animate-in fade-in slide-in-from-bottom-8 border border-outline-variant/30">
            {/* 1. VERDICT BANNER */}
            <div className={`p-3.5 rounded-2xl border ${verdictTier.boxClass} space-y-1.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`material-symbols-outlined text-[22px] shrink-0 ${verdictTier.iconClass}`}
                    aria-hidden="true"
                  >
                    {verdictTier.icon}
                  </span>
                  <h2 className="font-headline-sm text-base sm:text-lg font-bold leading-tight">
                    {verdictTier.label}
                  </h2>
                </div>
                {typeof latestScansLeft === 'number' && (
                  <span className="text-[11px] text-neutral-600 font-medium shrink-0">
                    {latestScansLeft} scans left today
                  </span>
                )}
              </div>

              {scanResult.hasConfidence !== false && (
                <p className="text-xs text-neutral-600 font-medium">
                  AI confidence {Math.round(primaryConfidence * 100)}%
                </p>
              )}

              <p className="text-xs opacity-90 leading-relaxed">
                WildDex AI can be wrong. Check before you rely on this.
              </p>
            </div>

            {/* 6. SAFETY WARNINGS & CHIPS */}
            {(hasRedSafetyAlert || isFungi || isEndangered || isInvasive) && (
              <div className="flex flex-col gap-2.5">
                {hasRedSafetyAlert && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-2xl bg-error-container text-on-error-container border border-error/45 flex items-start gap-2.5"
                  >
                    <span
                      className="material-symbols-outlined text-[22px] text-error shrink-0 mt-0.5"
                      aria-hidden="true"
                    >
                      gpp_maybe
                    </span>
                    <div className="space-y-1">
                      <p className="font-label-md text-xs sm:text-sm font-bold leading-snug">
                        Do not touch, eat or handle this because of an app. Ask an expert.
                      </p>
                      {primaryConfidence < 0.8 && (
                        <p className="font-body-sm text-xs font-bold leading-snug">
                          Treat this as dangerous until an expert checks.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {isFungi && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5">
                    <span
                      className="material-symbols-outlined text-[20px] text-amber-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    >
                      warning
                    </span>
                    <p className="font-body-sm text-xs sm:text-sm font-semibold leading-snug">
                      Never eat a wild mushroom because of an app.
                    </p>
                  </div>
                )}

                {(isEndangered || isInvasive || isVenomous || isToxic) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isVenomous && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-error-container text-on-error-container border border-error/35 font-label-sm text-[11px] font-bold">
                        <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                          warning
                        </span>
                        <span>Venomous</span>
                      </span>
                    )}
                    {isToxic && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-error-container text-on-error-container border border-error/35 font-label-sm text-[11px] font-bold">
                        <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                          science
                        </span>
                        <span>Toxic</span>
                      </span>
                    )}
                    {isEndangered && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-label-sm text-[11px] font-semibold">
                        <span>Endangered: protect</span>
                        <InfoTooltip text={getConservationMeaning('EN')} />
                      </span>
                    )}
                    {isInvasive && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-label-sm text-[11px] font-semibold">
                        <span>Invasive species</span>
                      </span>
                    )}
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
              </div>
            )}

            {/* 8. SECOND LOOK COMPARISON CARD (When triggered) */}
            {(isSecondLookLoading || secondLookError || secondLookResult) && (
              <div className="p-3.5 rounded-2xl bg-surface-container border border-outline-variant/30 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label-sm text-xs font-bold uppercase tracking-wider text-primary">
                    Second look comparison
                  </span>
                  {typeof latestScansLeft === 'number' && (
                    <span className="text-[11px] text-on-surface-variant font-medium">
                      {latestScansLeft} scans left today
                    </span>
                  )}
                </div>

                {isSecondLookLoading ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-pulse">
                    <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-1.5">
                      <span className="text-[10px] font-bold uppercase text-on-surface-variant">
                        First look
                      </span>
                      <p className="font-label-md text-sm font-bold text-on-surface truncate">
                        {scanResult.commonName}
                      </p>
                      {scanResult.scientificName && (
                        <p className="text-xs italic text-on-surface-variant truncate">
                          {scanResult.scientificName}
                        </p>
                      )}
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-high space-y-2">
                      <div className="h-3 w-20 rounded bg-surface-container-highest" />
                      <div className="h-4 w-32 rounded bg-surface-container-highest" />
                      <div className="h-3 w-24 rounded bg-surface-container-highest" />
                    </div>
                  </div>
                ) : secondLookError ? (
                  <div className="p-3 rounded-xl bg-error-container text-on-error-container space-y-2.5 border border-error/30">
                    <p className="text-xs font-medium">{secondLookError}</p>
                    <button
                      type="button"
                      disabled={cooldownSeconds > 0}
                      onClick={handleRunSecondLook}
                      className="w-full min-h-[44px] px-4 rounded-full bg-error text-on-error font-label-md text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-[16px]">refresh</span>
                      <span>{cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Retry'}</span>
                    </button>
                  </div>
                ) : secondLookResult ? (
                  <div className="space-y-2.5">
                    <div
                      className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                        looksAgree
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-orange-50 border-orange-300 text-orange-950'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[18px] shrink-0">
                        {looksAgree ? 'check_circle' : 'compare_arrows'}
                      </span>
                      <span>
                        {looksAgree
                          ? 'Both looks agree'
                          : 'The two looks disagree. Treat this as unknown, or ask the community.'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/25 space-y-1 min-w-0">
                        <span className="text-[10px] font-bold uppercase text-on-surface-variant block">
                          First look
                        </span>
                        <p className="font-label-md text-sm font-bold text-on-surface truncate">
                          {scanResult.commonName}
                        </p>
                        {scanResult.scientificName && (
                          <p className="text-xs italic text-on-surface-variant truncate">
                            {scanResult.scientificName}
                          </p>
                        )}
                        {scanResult.hasConfidence !== false && (
                          <p className="text-[11px] text-neutral-500">
                            AI confidence {Math.round(primaryConfidence * 100)}%
                          </p>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-surface-container-lowest border border-primary/30 space-y-1 min-w-0">
                        <span className="text-[10px] font-bold uppercase text-primary block">
                          Second look
                        </span>
                        <p className="font-label-md text-sm font-bold text-on-surface truncate">
                          {secondLookResult.commonName || 'Unknown'}
                        </p>
                        {secondLookResult.scientificName && (
                          <p className="text-xs italic text-on-surface-variant truncate">
                            {secondLookResult.scientificName}
                          </p>
                        )}
                        {secondLookResult.hasConfidence !== false && (
                          <p className="text-[11px] text-neutral-500">
                            AI confidence {Math.round((secondLookResult.confidence ?? 0) * 100)}%
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* 3. WHAT COULD IT BE? (Selectable Cards with iNaturalist Autocomplete Photo) */}
            {candidateChoices.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-label-md text-sm font-bold text-on-surface">
                    What could it be?
                  </h3>
                  <span className="text-[11px] text-on-surface-variant">
                    Tap the one you think is right
                  </span>
                </div>

                <div className="flex flex-col gap-2">
                  {candidateChoices.map((cand, idx) => {
                    const q =
                      cand.scientificName && cand.scientificName !== 'N/A'
                        ? cand.scientificName
                        : cand.commonName;
                    const key = `${idx}:${q}`;
                    const photoEntry = candidatePhotos[key];
                    const photoFailed = Boolean(candidatePhotoErrors[key]);
                    const photoUrl = !photoFailed ? photoEntry?.url : null;
                    const isSelected = selectedCandidateIndex === idx;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedCandidateIndex(idx)}
                        aria-pressed={isSelected}
                        className={`w-full text-left p-3 rounded-2xl border flex items-center gap-3 transition-all min-w-0 ${
                          isSelected
                            ? 'bg-primary-container/15 border-primary ring-2 ring-primary/25 shadow-sm'
                            : 'bg-surface-container-lowest border-outline-variant/25 hover:bg-surface-container'
                        }`}
                      >
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-surface-container shrink-0 flex items-center justify-center">
                          {photoEntry?.loading ? (
                            <div className="w-full h-full bg-surface-container-high animate-pulse" />
                          ) : photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={cand.commonName}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setCandidatePhotoErrors((prev) => ({
                                  ...prev,
                                  [key]: true,
                                }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span
                              className="material-symbols-outlined text-[24px] text-secondary"
                              aria-hidden="true"
                            >
                              nature
                            </span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-label-md text-sm font-bold text-on-surface truncate">
                              {cand.commonName}
                            </span>
                          </div>
                          {cand.scientificName && (
                            <p className="font-body-sm text-xs text-on-surface-variant italic truncate">
                              {cand.scientificName}
                            </p>
                          )}
                          {typeof cand.confidence === 'number' && (
                            <p className="text-[11px] text-neutral-500">
                              AI confidence {Math.round(cand.confidence * 100)}%
                            </p>
                          )}
                        </div>

                        <span
                          className={`px-2.5 py-1.5 rounded-full font-label-sm text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 ${
                            isSelected
                              ? 'bg-primary text-on-primary'
                              : 'bg-surface-container text-on-surface-variant border border-outline-variant/30'
                          }`}
                        >
                          {isSelected && (
                            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                              check
                            </span>
                          )}
                          <span>This is it</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 4. WHY WE ARE NOT SURE */}
            {showUncertaintySection && (
              <div className="p-3.5 rounded-2xl bg-surface-container border border-outline-variant/25 space-y-2">
                <h3 className="font-label-md text-xs font-bold uppercase tracking-wider text-on-surface">
                  Why we are not sure
                </h3>

                {uncertaintyList.length > 0 && (
                  <ul className="space-y-1.5 text-xs text-on-surface-variant list-disc list-inside">
                    {uncertaintyList.map((reason, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {reason}
                      </li>
                    ))}
                  </ul>
                )}

                {scanResult.photoQuality === 'poor' && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">
                    Tip: This photo looks blurry or dark. Move closer in good light and hold steady.
                  </p>
                )}

                {scanResult.photoQuality === 'fair' && (
                  <p className="text-xs text-on-surface-variant leading-relaxed">
                    Tip: A closer, brighter photo can make the match clearer.
                  </p>
                )}
              </div>
            )}

            {/* 5. EASY TO MIX UP WITH (Collapsible Look-alikes) */}
            {lookAlikes.length > 0 && (
              <div className="rounded-2xl bg-surface-container border border-outline-variant/25 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setLookAlikesOpen((prev) => !prev)}
                  aria-expanded={lookAlikesOpen}
                  className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-container-high transition-colors"
                >
                  <span className="font-label-md text-xs font-bold text-on-surface">
                    Easy to mix up with ({lookAlikes.length})
                  </span>
                  <span className="material-symbols-outlined text-[20px] text-on-surface-variant">
                    {lookAlikesOpen ? 'expand_less' : 'expand_more'}
                  </span>
                </button>

                {lookAlikesOpen && (
                  <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 border-t border-outline-variant/20">
                    {lookAlikes.map((la, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/20 space-y-1"
                      >
                        <p className="font-label-md text-xs font-bold text-on-surface">
                          {la.commonName || la.scientificName}
                        </p>
                        {la.scientificName && (
                          <p className="text-[11px] italic text-on-surface-variant">
                            {la.scientificName}
                          </p>
                        )}
                        {la.howToTellApart && (
                          <p className="text-xs text-on-surface-variant leading-relaxed pt-0.5">
                            {la.howToTellApart}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* OPTIONAL QUICK FACTS (hidden when missing) */}
            {(quickFactsList.length > 0 || quickFactsEntries.length > 0) && (
              <div className="p-3.5 rounded-2xl bg-surface-container border border-outline-variant/20 space-y-2">
                <h3 className="font-label-md text-xs font-bold uppercase tracking-wider text-on-surface-variant">
                  Quick facts
                </h3>
                {quickFactsList.length > 0 ? (
                  <ul className="space-y-1.5 text-xs text-on-surface list-disc list-inside">
                    {quickFactsList.map((fact, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {fact}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {quickFactsEntries.map((item) => (
                      <div
                        key={item.label}
                        className="p-2.5 rounded-xl bg-surface-container-lowest flex flex-col gap-0.5"
                      >
                        <div className="flex items-center gap-1.5 text-on-surface-variant">
                          <span className="material-symbols-outlined text-[15px] text-primary">
                            {item.icon}
                          </span>
                          <span className="font-label-sm text-[11px] font-medium">
                            {item.label}
                          </span>
                        </div>
                        <p className="font-label-md text-xs text-on-surface font-semibold">
                          {item.value}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Save Error with Retry */}
            {saveError && (
              <div className="p-3.5 rounded-2xl bg-error-container text-on-error-container text-xs flex flex-col gap-2 border border-error/30 animate-in fade-in">
                <div className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-[20px] text-error shrink-0 mt-0.5">
                    error
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-on-error-container">Could Not Save Item</p>
                    <p className="opacity-90 mt-0.5 leading-relaxed break-words">{saveError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddToCollection}
                  disabled={isSavingToDex}
                  className="self-end px-4 min-h-[44px] rounded-full bg-error text-on-error font-bold text-xs shadow-sm hover:opacity-90 active:scale-95 transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px]">refresh</span>
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* 9. SELF-CHECK TICK (only shown when confidence < 0.8) */}
            {effectiveConfidence < 0.8 && !isSavedInDex && (
              <label className="flex items-center gap-3 p-3 rounded-2xl bg-surface-container border border-outline-variant/30 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={userConfirmedSelf}
                  onChange={(e) => setUserConfirmedSelf(e.target.checked)}
                  className="w-5 h-5 accent-primary rounded cursor-pointer shrink-0"
                />
                <span className="font-label-md text-xs sm:text-sm font-semibold text-on-surface">
                  I checked this myself
                </span>
              </label>
            )}

            {/* Second Look Pre-send Confirmation Note (Requirement 8) */}
            {secondLookConfirmOpen && !hasUsedSecondLook && (
              <div className="p-3.5 rounded-2xl bg-surface-container-high border border-primary/35 space-y-2.5">
                <p className="font-body-sm text-xs sm:text-sm text-on-surface font-medium leading-relaxed">
                  This uses one of your scans for today.
                  {typeof latestScansLeft === 'number' ? ` (${latestScansLeft} scans left today)` : ''}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={isSecondLookLoading || cooldownSeconds > 0}
                    onClick={handleRunSecondLook}
                    className="flex-1 min-h-[44px] px-4 rounded-full bg-primary text-on-primary font-label-md text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <span>
                      {cooldownSeconds > 0 ? `Wait ${cooldownSeconds}s` : 'Continue'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSecondLookConfirmOpen(false)}
                    className="flex-1 min-h-[44px] px-4 rounded-full bg-surface-container text-on-surface font-label-md text-xs sm:text-sm font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* 7. ACTION BUTTONS IN EXACT ORDER (stacked, min 44px tall at 360px) */}
            <div className="flex flex-col gap-2.5 pt-1">
              {/* Button 1: Ask the community */}
              <button
                type="button"
                onClick={openAskFromScan}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-secondary-container text-on-secondary-container font-label-md text-sm font-bold flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  help
                </span>
                <span>Ask the community</span>
              </button>

              {/* Button 2: Get a second look */}
              <button
                type="button"
                disabled={hasUsedSecondLook || isSecondLookLoading}
                onClick={() => {
                  if (hasUsedSecondLook || isSecondLookLoading) return;
                  setSecondLookConfirmOpen(true);
                }}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-full font-label-md text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                  hasUsedSecondLook || isSecondLookLoading
                    ? 'bg-surface-container-high text-on-surface-variant opacity-65 cursor-not-allowed'
                    : 'bg-surface-container-highest text-on-surface border border-outline-variant/40 hover:bg-surface-container active:scale-[0.98]'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    isSecondLookLoading ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {isSecondLookLoading ? 'progress_activity' : 'manage_search'}
                </span>
                <span>
                  {isSecondLookLoading
                    ? 'Checking second look...'
                    : hasUsedSecondLook
                    ? 'Second look used'
                    : 'Get a second look'}
                </span>
              </button>

              {/* Button 3: Add to Collection / Save as unconfirmed */}
              <button
                type="button"
                disabled={isSavingToDex || isSavedInDex}
                onClick={handleAddToCollection}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-full font-label-md text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98] ${
                  isSavedInDex
                    ? 'bg-secondary text-on-secondary'
                    : 'bg-primary text-on-primary hover:opacity-95'
                } disabled:opacity-75`}
              >
                {isSavingToDex ? (
                  <>
                    <span className="material-symbols-outlined text-[18px] animate-spin">
                      progress_activity
                    </span>
                    <span>Saving...</span>
                  </>
                ) : isSavedInDex ? (
                  <>
                    <span className="material-symbols-outlined text-[18px]">check</span>
                    <span>Saved to My Collection</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[18px]">bookmark_add</span>
                    <span>
                      {effectiveConfidence < 0.5 && !userConfirmedSelf
                        ? 'Save as unconfirmed'
                        : 'Add to Collection'}
                    </span>
                  </>
                )}
              </button>

              {/* Button 4: Retake photo */}
              <button
                type="button"
                onClick={handleRetakePhoto}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-full bg-surface-container text-on-surface font-label-md text-sm font-semibold border border-outline-variant/30 hover:bg-surface-container-high active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  photo_camera
                </span>
                <span>Retake photo</span>
              </button>
            </div>

            {/* Optional Secondary Actions Row */}
            <div className="pt-2 border-t border-outline-variant/20 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={handleViewDetails}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-primary hover:bg-surface-container transition-colors"
              >
                <span>View Details</span>
                <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
              </button>

              {inferCareKindFromCategory(cat) !== null && (
                <button
                  type="button"
                  onClick={() => {
                    const kind = inferCareKindFromCategory(cat);
                    if (!kind) return;
                    if (!currentUser) {
                      setAuthModalOpen(true);
                      showToast('Please sign in to add to My Care');
                      return;
                    }
                    setCarePrefill({
                      kind,
                      speciesCommon: selectedCandidate?.commonName || scanResult.commonName || '',
                      speciesScientific:
                        selectedCandidate?.scientificName || scanResult.scientificName || '',
                    });
                    setCareModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]">favorite</span>
                  <span>Add to My Care</span>
                </button>
              )}

              {isPlantOrAnimalCategory(cat) && (
                <button
                  type="button"
                  onClick={handleOpenGroupSharePicker}
                  className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]">groups</span>
                  <span>Share in a group</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[15px]">share</span>
                <span>Share</span>
              </button>

              <Link
                to="/safety"
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  health_and_safety
                </span>
                <span>Safety Guide</span>
              </Link>
            </div>

            {/* 10. SCAN ACCURACY FEEDBACK ("Was this right?") */}
            {feedbackVisible && (
              <div className="pt-3 border-t border-outline-variant/25 space-y-2.5 animate-in fade-in">
                {feedbackSubmitted ? (
                  <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 text-xs font-semibold">
                    <span
                      className="material-symbols-outlined text-[18px] text-emerald-700 shrink-0"
                      aria-hidden="true"
                    >
                      check_circle
                    </span>
                    <span>Thanks, this helps us improve.</span>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col gap-2">
                      <p className="font-label-md text-xs font-bold text-on-surface">
                        Was this right?
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => {
                            setFeedbackNoOpen(false);
                            handleSubmitScanFeedback('correct');
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-full bg-surface-container text-on-surface border border-outline-variant/35 font-label-md text-xs font-semibold hover:bg-surface-container-high active:scale-[0.98] transition-all disabled:opacity-60"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => {
                            setFeedbackNoOpen(true);
                            setFeedbackError(null);
                          }}
                          className={`min-h-[44px] px-3 py-2 rounded-full border font-label-md text-xs font-semibold active:scale-[0.98] transition-all disabled:opacity-60 ${
                            feedbackNoOpen
                              ? 'bg-primary-container text-on-primary-container border-primary/50'
                              : 'bg-surface-container text-on-surface border-outline-variant/35 hover:bg-surface-container-high'
                          }`}
                        >
                          No
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => {
                            setFeedbackNoOpen(false);
                            handleSubmitScanFeedback('not_sure');
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-full bg-surface-container text-on-surface border border-outline-variant/35 font-label-md text-xs font-semibold hover:bg-surface-container-high active:scale-[0.98] transition-all disabled:opacity-60"
                        >
                          Not sure
                        </button>
                      </div>
                    </div>

                    {feedbackNoOpen && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <input
                          type="text"
                          maxLength={100}
                          disabled={feedbackSubmitting}
                          value={feedbackCorrectName}
                          onChange={(e) => setFeedbackCorrectName(e.target.value.slice(0, 100))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSubmitScanFeedback('wrong', feedbackCorrectName);
                            }
                          }}
                          placeholder="What was it? (optional, up to 100 characters)"
                          aria-label="What was it? (optional, up to 100 characters)"
                          className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-surface text-on-surface border border-outline-variant/40 text-xs placeholder:text-on-surface-variant/70 focus:outline-none focus:border-primary disabled:opacity-60"
                        />
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => handleSubmitScanFeedback('wrong', feedbackCorrectName)}
                          className="min-h-[44px] px-5 py-2 rounded-full bg-primary text-on-primary font-label-md text-xs font-bold shadow-sm hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60 shrink-0"
                        >
                          {feedbackSubmitting ? 'Sending...' : 'Send'}
                        </button>
                      </div>
                    )}

                    {feedbackError && (
                      <div className="p-3 rounded-2xl bg-error-container text-on-error-container border border-error/30 flex items-center justify-between gap-3">
                        <p className="text-xs font-medium leading-snug">{feedbackError}</p>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => {
                            const retryOutcome =
                              pendingFeedback?.outcome || (feedbackNoOpen ? 'wrong' : 'correct');
                            const retryCorrect =
                              pendingFeedback?.correctName ??
                              (retryOutcome === 'wrong' ? feedbackCorrectName : undefined);
                            handleSubmitScanFeedback(retryOutcome, retryCorrect);
                          }}
                          className="min-h-[44px] px-4 rounded-full bg-error text-on-error font-label-md text-xs font-bold shrink-0 hover:opacity-95 active:scale-[0.98] transition-all disabled:opacity-60"
                        >
                          {feedbackSubmitting ? 'Retrying...' : 'Retry'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        );
      })()}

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
