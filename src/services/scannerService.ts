import {
  SpecimenScanResult,
  SCANNER_TEST_CASES,
  ScannerTestCase,
} from '../config/scannerPrompt';
import { supabase } from '../lib/supabase';
import { Species } from '../types/species';
import { CURATED_SPECIES, saveSpeciesToCache } from './speciesService';

export interface EnrichedSpecimenScanResult extends SpecimenScanResult {
  enrichedPhotos: string[];
  photoCredit?: string;
  wikiDescription?: string;
  iNatObservationsCount?: number;
  matchedSpeciesId?: string;
  iNatTaxonId?: number;
  conservationStatusCode?: 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'EW' | 'EX';
}

/**
 * Compresses an image file or DataURL to maximum 768px on the longest side and JPEG format at quality 0.7
 */
export async function compressImage(
  dataUrl: string,
  maxDimension = 768,
  quality = 0.7
): Promise<string> {
  if (!dataUrl) return dataUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } else {
        resolve(dataUrl);
      }
    };
    img.onerror = (e) => {
      console.warn('Image compression load failed, proceeding with original data:', e);
      resolve(dataUrl);
    };
    img.src = dataUrl;
  });
}

/**
 * Translates raw API/server error messages into simple everyday words
 */
export function formatScannerErrorMessage(errorMsg: string, status?: number): string {
  const lower = (errorMsg || '').toLowerCase();

  // 1. Quota or Rate Limit
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('429') ||
    lower.includes('too many requests')
  ) {
    return 'WildDex AI is busy, please try again in a minute';
  }

  // 2. Invalid or Missing API key
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('invalid api key') ||
    lower.includes('key is not configured') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthenticated')
  ) {
    return 'WildDex AI is not available right now. Please try again later.';
  }

  // 3. Model Not Found or Unavailable
  if (
    status === 404 ||
    lower.includes('not_found') ||
    lower.includes('model not found') ||
    lower.includes('is not found')
  ) {
    return 'WildDex AI is temporarily unavailable. Please try again later.';
  }

  // 3b. High Demand / Temporary Service Unavailable
  if (
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return 'WildDex AI is busy, please try again in a minute';
  }

  // 4. Safety filter
  if (lower.includes('safety') || lower.includes('blocked') || lower.includes('harm')) {
    return 'Photo could not be processed due to safety filters. Please try a different photo.';
  }

  // 5. Network errors
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'Network connection issue. Please check your internet connection and retry.';
  }

  // 5b. Timeout errors
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return 'The scan request timed out. Please try again.';
  }

  // 6. Generic server error / non-2xx status code
  if (
    status === 500 ||
    lower.includes('500') ||
    lower.includes('internal server error') ||
    lower.includes('non-2xx') ||
    lower.includes('edge function')
  ) {
    return 'The scan server encountered an issue. Please try again in a moment.';
  }

  return errorMsg || 'Unable to identify specimen. Please try again.';
}

/**
 * Enrich raw Gemini identification with real photos and taxonomic metadata from iNaturalist & Wikipedia
 */
export async function enrichScanResult(
  result: SpecimenScanResult,
  userPhoto?: string
): Promise<EnrichedSpecimenScanResult> {
  // If non-species, no biological enrichment
  if (result.notASpecies) {
    return {
      ...result,
      enrichedPhotos: userPhoto ? [userPhoto] : [],
      photoCredit: 'Field Camera Capture',
      wikiDescription: 'Non-biological item or synthetic object.',
      matchedSpeciesId: undefined,
    };
  }

  // Check if matches curated species first
  const cleanScientific = result.scientificName.toLowerCase().trim();
  const cleanCommon = result.commonName.toLowerCase().trim();
  const curatedMatch = CURATED_SPECIES.find(
    (c) =>
      c.scientificName.toLowerCase() === cleanScientific ||
      c.commonName.toLowerCase() === cleanCommon ||
      (c.taxonomy.genus && cleanScientific.startsWith(c.taxonomy.genus.toLowerCase()))
  );

  let enrichedPhotos: string[] = [];
  let photoCredit = 'iNaturalist Biodiversity Network';
  let wikiDescription = '';
  let iNatObservationsCount: number | undefined;
  let iNatTaxonId: number | undefined;
  let conservationStatusCode: 'LC' | 'NT' | 'VU' | 'EN' | 'CR' | 'EW' | 'EX' | undefined;

  // 1. Fetch real photos and taxonomy from iNaturalist
  try {
    const query = result.scientificName.replace(/\s+sp\.?$/i, '');
    const inatUrl = `https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(query)}&per_page=5`;
    const inatRes = await fetch(inatUrl);
    if (inatRes.ok) {
      const inatData = await inatRes.json();
      if (inatData.results && inatData.results.length > 0) {
        const topTaxon = inatData.results[0];
        iNatTaxonId = topTaxon.id;
        iNatObservationsCount = topTaxon.observations_count;

        if (topTaxon.default_photo?.medium_url) {
          enrichedPhotos.push(topTaxon.default_photo.medium_url);
        }
        if (topTaxon.default_photo?.attribution) {
          photoCredit = topTaxon.default_photo.attribution;
        }

        // Additional taxon photos
        if (Array.isArray(topTaxon.taxon_photos)) {
          for (const tp of topTaxon.taxon_photos) {
            const u = tp.photo?.medium_url || tp.photo?.url;
            if (u && !enrichedPhotos.includes(u)) {
              enrichedPhotos.push(u);
            }
          }
        }

        if (topTaxon.wikipedia_summary) {
          wikiDescription = topTaxon.wikipedia_summary.replace(/<[^>]+>/g, '').trim();
        }

        const rawStatus = topTaxon.conservation_status?.status_name?.toUpperCase();
        if (rawStatus) {
          if (rawStatus.includes('CRITICAL')) conservationStatusCode = 'CR';
          else if (rawStatus.includes('ENDANGER')) conservationStatusCode = 'EN';
          else if (rawStatus.includes('VULNERABLE')) conservationStatusCode = 'VU';
          else if (rawStatus.includes('NEAR')) conservationStatusCode = 'NT';
          else conservationStatusCode = 'LC';
        }
      }
    }
  } catch (err) {
    console.warn('iNaturalist enrichment network skip:', err);
  }

  // 2. Fetch Wikipedia if description or photos still needed
  if (enrichedPhotos.length < 2 || !wikiDescription) {
    try {
      const cleanWikiTitle = result.scientificName.replace(/\s+sp\.?$/i, '');
      const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanWikiTitle)}`;
      const wikiRes = await fetch(wikiUrl);
      if (wikiRes.ok) {
        const wikiData = await wikiRes.json();
        if (wikiData.extract && !wikiDescription) {
          wikiDescription = wikiData.extract;
        }
        const wikiImg = wikiData.originalimage?.source || wikiData.thumbnail?.source;
        if (wikiImg && !enrichedPhotos.includes(wikiImg)) {
          enrichedPhotos.push(wikiImg);
        }
      }
    } catch (err) {
      console.warn('Wikipedia enrichment network skip:', err);
    }
  }

  // Fallback photos from curated match or default
  if (curatedMatch && enrichedPhotos.length === 0) {
    enrichedPhotos = [curatedMatch.photoUrl, ...(curatedMatch.galleryUrls || [])];
    if (curatedMatch.photoCredit) {
      photoCredit = curatedMatch.photoCredit;
    }
  }

  // Determine navigable species ID
  const matchedSpeciesId =
    curatedMatch?.id ||
    (iNatTaxonId ? `inat-${iNatTaxonId}` : result.scientificName.toLowerCase().replace(/[^a-z0-9]+/g, '-'));

  const quickFactsObj =
    result.quickFacts && !Array.isArray(result.quickFacts) ? result.quickFacts : {};
  const habitatText = quickFactsObj.habitat || result.quickFactsList?.[0] || '';
  const dietText = quickFactsObj.diet || '';
  const lifespanText = quickFactsObj.lifespan || '';

  // Pre-seed species cache so View Details works seamlessly
  const synthesizedSpecies: Species = {
    id: matchedSpeciesId,
    commonName: result.commonName || 'Unknown',
    scientificName: result.scientificName || '',
    taxonomy: {
      kingdom: 'Plantae / Animalia',
      phylum: 'Vertebrata / Arthropoda',
      class: result.category || 'other',
      order: '',
      family: '',
      genus: (result.scientificName || '').split(' ')[0] || '',
      species: result.scientificName || '',
    },
    category: (result.category === 'other' ? 'mammals' : result.category) as Species['category'],
    conservationStatus: conservationStatusCode || (result.safetyFlags?.endangered ? 'EN' : 'LC'),
    statusLabel: result.safetyFlags?.endangered ? 'In Danger' : 'Common, Not in Danger',
    rarity: result.confidence > 0.9 && result.safetyFlags?.endangered ? 'Very Rare' : 'Common',
    nativeRegion: habitatText || 'Global Biome',
    habitat: habitatText || 'Natural Habitat',
    biomes: ['Field Observation Site', habitatText || 'Ecosystem'],
    description:
      wikiDescription ||
      (result.reasoning
        ? `Identified with ${(result.confidence * 100).toFixed(0)}% match score. Notes: ${result.reasoning}`
        : `Identified as ${result.commonName || 'species'}.`),
    source: (iNatTaxonId ? 'iNaturalist' : 'AI-generated') as Species['source'],
    photoUrl: enrichedPhotos[0] || userPhoto || (curatedMatch ? curatedMatch.photoUrl : ''),
    photoCredit: photoCredit || 'Verified Community Observation',
    galleryUrls: enrichedPhotos.length > 0 ? enrichedPhotos : userPhoto ? [userPhoto] : [],
    coordinates: { latitude: 37.7749, longitude: -122.4194 },
    preyGuild: {
      category:
        dietText.toLowerCase().includes('carnivore') ||
        dietText.toLowerCase().includes('rodent')
          ? 'Carnivore'
          : 'Herbivore / Generalist',
      description: dietText || 'Varies by species',
      items: [
        {
          name: dietText.split(',')[0] || dietText || 'Varied diet',
          percentage: 85,
          description: dietText || 'Varies by species',
          photoUrl: enrichedPhotos[0] || userPhoto || '',
        },
      ],
    },
    lifeStages: [
      {
        stageNumber: 1,
        name: 'Early Stage',
        subtitle: 'Juvenile Phase',
        badge: 'Developing',
        duration: 'Juvenile Period',
        description: 'Developmental phase in native habitat.',
        keyMilestones: [{ title: 'Morphogenesis', detail: 'Acquires diagnostic visual traits.' }],
        imageUrl: enrichedPhotos[0] || userPhoto || '',
        imageAlt: `${result.commonName} juvenile`,
      },
      {
        stageNumber: 2,
        name: 'Adult Specimen',
        subtitle: 'Mature Phase',
        badge: 'Adult',
        duration: lifespanText || 'Varies by species',
        description: 'Full maturity and foraging lifecycle.',
        keyMilestones: [{ title: 'Maturity', detail: 'Active breeding and ecosystem participation.' }],
        imageUrl: enrichedPhotos[0] || userPhoto || '',
        imageAlt: `${result.commonName} adult`,
      },
    ],
  };

  try {
    saveSpeciesToCache(synthesizedSpecies);
  } catch {}

  return {
    ...result,
    enrichedPhotos,
    photoCredit,
    wikiDescription,
    iNatObservationsCount,
    iNatTaxonId,
    conservationStatusCode,
    matchedSpeciesId,
  };
}

function normalizeCategory(cat?: string): SpecimenScanResult['category'] {
  const c = (cat || '').toLowerCase().trim();
  if (c.includes('mammal') || c.includes('animal')) return 'mammals';
  if (c.includes('bird')) return 'birds';
  if (c.includes('reptil')) return 'reptiles';
  if (c.includes('amphib')) return 'amphibians';
  if (c.includes('insect') || c.includes('bug') || c.includes('arthropod')) return 'insects';
  if (c.includes('marin') || c.includes('fish')) return 'marine';
  if (c.includes('plant') || c.includes('flora') || c.includes('tree') || c.includes('flower') || c.includes('botan')) return 'plants';
  if (c.includes('fung') || c.includes('mushroom') || c.includes('lichen')) return 'fungi';
  return 'other';
}

function normalizePhotoQuality(raw?: unknown): SpecimenScanResult['photoQuality'] {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim().toLowerCase();
  if (val === 'good' || val === 'fair' || val === 'poor') return val;
  return undefined;
}

/**
 * Send specimen image to Supabase Edge Function 'scan' with single request execution
 */
export async function scanSpecimenImage(
  imageDataUrl: string,
  categoryOrTestCaseId = 'all',
  testCaseId?: string,
  options?: { secondLook?: boolean }
): Promise<EnrichedSpecimenScanResult> {
  // If running predefined test case offline
  let selectedTestCase = testCaseId;
  let category = categoryOrTestCaseId || 'all';
  if (categoryOrTestCaseId?.startsWith('test-case-')) {
    selectedTestCase = categoryOrTestCaseId;
    category = 'all';
  }

  // Resize the photo to a maximum of 768px on the longest side and compress it as JPEG at quality 0.7
  const compressedDataUrl = await compressImage(imageDataUrl, 768, 0.7);

  if (selectedTestCase) {
    const match = SCANNER_TEST_CASES.find((tc) => tc.id === selectedTestCase);
    if (match) {
      return await enrichScanResult(match.expectedOutput, compressedDataUrl);
    }
  }

  // Requirement: If the user is not signed in, show "Please sign in to scan"
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      throw new Error('Please sign in to scan');
    }
  } catch (authErr: any) {
    if (authErr?.message === 'Please sign in to scan') throw authErr;
    throw new Error('Please sign in to scan');
  }

  // Extract pure base64 string
  const imageBase64 = compressedDataUrl.includes(',')
    ? compressedDataUrl.split(',')[1]
    : compressedDataUrl;

  const isSecondLookRequest = Boolean(options?.secondLook);
  const requestBody: {
    imageBase64: string;
    mimeType: string;
    category: string;
    secondLook?: boolean;
  } = {
    imageBase64,
    mimeType: 'image/jpeg',
    category,
  };
  if (isSecondLookRequest) {
    requestBody.secondLook = true;
  }

  // Send request to supabase.functions.invoke('scan') with 45-second timeout
  try {
    const abortController = new AbortController();
    const timeoutTimer = setTimeout(() => abortController.abort(), 45000);

    let invokeResult: any;
    try {
      invokeResult = await supabase.functions.invoke('scan', {
        body: requestBody,
        timeout: 45000,
        signal: abortController.signal,
      });
    } finally {
      clearTimeout(timeoutTimer);
    }

    const { data, error } = invokeResult;

    // Check for Edge Function errors or non-2xx status
    if (error || data?.error) {
      let fullResponse: any = null;
      const statusCode: number | undefined = error?.context?.status;

      // 1. Read the real message from error.context.json() (fall back to error.context.text())
      if (error?.context) {
        try {
          fullResponse = await error.context.json();
        } catch {
          try {
            fullResponse = await error.context.text();
          } catch (readErr) {
            console.warn('Could not read error.context text:', readErr);
          }
        }
      } else if (data) {
        fullResponse = data;
      }

      // 2. Log the status code and full response to the console
      console.error('Status code:', statusCode);
      console.error('Full response:', fullResponse);
      console.error('Supabase Edge Function Scanner Error:', {
        statusCode,
        fullResponse,
        error,
        data,
      });

      // Extract the "error" field from the response
      let rawMsg = '';
      if (fullResponse && typeof fullResponse === 'object') {
        rawMsg = fullResponse.error || fullResponse.message || '';
      } else if (typeof fullResponse === 'string') {
        try {
          const parsed = JSON.parse(fullResponse);
          rawMsg = parsed.error || parsed.message || fullResponse;
        } catch {
          rawMsg = fullResponse;
        }
      }

      if (!rawMsg && data?.error) {
        rawMsg = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
      }

      if (!rawMsg) {
        rawMsg = error?.message || 'Unable to identify specimen.';
      }

      if (typeof rawMsg !== 'string') {
        try {
          rawMsg = JSON.stringify(rawMsg);
        } catch {
          rawMsg = 'Unable to identify specimen.';
        }
      }

      // Show in the error box in simple everyday words
      const friendlyMsg = formatScannerErrorMessage(rawMsg, statusCode);
      const errObj = new Error(friendlyMsg);
      (errObj as any).rawServerMessage = rawMsg;
      (errObj as any).statusCode = statusCode;
      (errObj as any).fullResponse = fullResponse;
      throw errObj;
    }

    const payload = data?.data || data;
    if (!payload || typeof payload !== 'object') {
      throw new Error('No taxonomic identification returned from scan function. Please try another photo.');
    }

    const rawConfidence =
      typeof payload.confidence === 'number' && Number.isFinite(payload.confidence)
        ? Math.max(0, Math.min(1, payload.confidence))
        : undefined;
    const confidence = rawConfidence ?? 0;

    const rawSafety = payload.safetyFlags as any;
    const safetyFlagList: string[] = Array.isArray(rawSafety)
      ? rawSafety.map((s: any) => String(s || '').trim().toLowerCase()).filter(Boolean)
      : rawSafety && typeof rawSafety === 'object'
      ? Object.entries(rawSafety)
          .filter(([k, v]) => Boolean(v) && k !== 'harmless')
          .map(([k]) => k.toLowerCase())
      : [];

    const isVenomous = Array.isArray(rawSafety)
      ? safetyFlagList.includes('venomous')
      : Boolean(rawSafety?.venomous);
    const isToxic = Array.isArray(rawSafety)
      ? safetyFlagList.includes('toxic') || safetyFlagList.includes('poisonous')
      : Boolean(rawSafety?.toxic || rawSafety?.poisonous);
    const isEndangered = Array.isArray(rawSafety)
      ? safetyFlagList.includes('endangered')
      : Boolean(rawSafety?.endangered);
    const isInvasive = Array.isArray(rawSafety)
      ? safetyFlagList.includes('invasive')
      : Boolean(rawSafety?.invasive);

    const rawAlternates = Array.isArray(payload.alternateMatches)
      ? payload.alternateMatches
      : Array.isArray(payload.top3AlternateMatches)
      ? payload.top3AlternateMatches
      : [];

    const alternateMatches = rawAlternates
      .filter((m: any) => m && (m.commonName || m.name || m.scientificName))
      .slice(0, 3)
      .map((m: any) => ({
        commonName: String(m.commonName || m.name || m.scientificName || '').trim(),
        scientificName: String(m.scientificName || '').trim(),
        confidence:
          typeof m.confidence === 'number' && Number.isFinite(m.confidence)
            ? Math.max(0, Math.min(1, m.confidence))
            : undefined,
        distinctionReason: m.distinctionReason || m.reason ? String(m.distinctionReason || m.reason).trim() : undefined,
      }));

    const lookAlikes = Array.isArray(payload.lookAlikes)
      ? payload.lookAlikes
          .filter((l: any) => l && (l.commonName || l.scientificName))
          .map((l: any) => ({
            commonName: String(l.commonName || l.scientificName || '').trim(),
            scientificName: String(l.scientificName || '').trim(),
            howToTellApart: String(l.howToTellApart || '').trim(),
          }))
      : undefined;

    const uncertaintyReasons = Array.isArray(payload.uncertaintyReasons)
      ? payload.uncertaintyReasons
          .map((r: any) => String(r || '').trim())
          .filter(Boolean)
      : undefined;

    const quickFactsList = Array.isArray(payload.quickFacts)
      ? payload.quickFacts.map((f: any) => String(f || '').trim()).filter(Boolean)
      : undefined;

    const quickFactsObjPayload =
      payload.quickFacts && !Array.isArray(payload.quickFacts) && typeof payload.quickFacts === 'object'
        ? {
            habitat: payload.quickFacts.habitat ? String(payload.quickFacts.habitat).trim() : undefined,
            diet: payload.quickFacts.diet ? String(payload.quickFacts.diet).trim() : undefined,
            lifespan: payload.quickFacts.lifespan ? String(payload.quickFacts.lifespan).trim() : undefined,
            size: payload.quickFacts.size ? String(payload.quickFacts.size).trim() : undefined,
          }
        : {};

    const commonName =
      typeof payload.commonName === 'string' && payload.commonName.trim()
        ? payload.commonName.trim()
        : 'Unknown';
    const scientificName =
      typeof payload.scientificName === 'string' ? payload.scientificName.trim() : '';

    const mappedResult: SpecimenScanResult = {
      commonName,
      scientificName,
      category: normalizeCategory(payload.category),
      confidence,
      hasConfidence: rawConfidence !== undefined,
      photoQuality: normalizePhotoQuality(payload.photoQuality),
      needsExpert: typeof payload.needsExpert === 'boolean' ? payload.needsExpert : undefined,
      notASpecies: Boolean(
        payload.notASpecies ||
          confidence === 0 ||
          commonName.toLowerCase() === 'unknown' ||
          commonName.toLowerCase().includes('not a living')
      ),
      taxonomicRank: payload.taxonomicRank || (scientificName.includes(' sp.') ? 'genus' : 'species'),
      reasoning: typeof payload.reasoning === 'string' ? payload.reasoning.trim() : undefined,
      safetyFlags: {
        venomous: isVenomous,
        toxic: isToxic,
        endangered: isEndangered,
        invasive: isInvasive,
        harmless: Boolean(
          Array.isArray(rawSafety)
            ? safetyFlagList.includes('harmless') || (!isVenomous && !isToxic)
            : rawSafety?.harmless ?? (!isVenomous && !isToxic)
        ),
      },
      safetyFlagList,
      alternateMatches,
      top3AlternateMatches: alternateMatches,
      lookAlikes,
      uncertaintyReasons,
      quickFacts: quickFactsObjPayload,
      quickFactsList,
      scansLeft:
        typeof payload.scansLeft === 'number' && Number.isFinite(payload.scansLeft)
          ? payload.scansLeft
          : undefined,
      secondLook:
        typeof payload.secondLook === 'boolean'
          ? payload.secondLook
          : isSecondLookRequest || undefined,
    };

    // Enrich with real iNaturalist & Wikipedia photos (skip heavy external fetches if Unknown/0)
    if (
      mappedResult.commonName.toLowerCase() === 'unknown' ||
      mappedResult.confidence === 0 ||
      mappedResult.notASpecies
    ) {
      return {
        ...mappedResult,
        enrichedPhotos: compressedDataUrl ? [compressedDataUrl] : [],
      };
    }

    const enriched = await enrichScanResult(mappedResult, compressedDataUrl);
    return enriched;
  } catch (err: any) {
    if (err?.context && !err.fullResponse) {
      const statusCode = err.context.status;
      let fullResponse: any = null;
      try {
        fullResponse = await err.context.json();
      } catch {
        try {
          fullResponse = await err.context.text();
        } catch {}
      }
      console.error('Status code:', statusCode);
      console.error('Full response:', fullResponse);

      let rawMsg = '';
      if (fullResponse && typeof fullResponse === 'object') {
        rawMsg = fullResponse.error || fullResponse.message || '';
      } else if (typeof fullResponse === 'string') {
        try {
          const parsed = JSON.parse(fullResponse);
          rawMsg = parsed.error || parsed.message || fullResponse;
        } catch {
          rawMsg = fullResponse;
        }
      }
      if (!rawMsg) rawMsg = err.message || 'Unable to identify specimen.';
      const friendlyMsg = formatScannerErrorMessage(rawMsg, statusCode);
      const formattedErr = new Error(friendlyMsg);
      (formattedErr as any).statusCode = statusCode;
      (formattedErr as any).fullResponse = fullResponse;
      (formattedErr as any).rawServerMessage = rawMsg;
      throw formattedErr;
    }
    console.error('Specimen scan failed:', err);
    throw err;
  }
}

/**
 * Run a specific test case
 */
export function getScannerTestCase(testCaseId: string): ScannerTestCase | undefined {
  return SCANNER_TEST_CASES.find((tc) => tc.id === testCaseId);
}

/**
 * Get all 5 scanner test cases
 */
export function getAllScannerTestCases(): ScannerTestCase[] {
  return SCANNER_TEST_CASES;
}

export type ScanFeedbackOutcome = 'correct' | 'wrong' | 'not_sure';

export interface SubmitScanFeedbackParams {
  predictedName: string;
  predictedScientific?: string | null;
  confidence?: number | null;
  category?: string | null;
  outcome: ScanFeedbackOutcome;
  correctName?: string | null;
  secondLook?: boolean;
}

/**
 * Submit one accuracy feedback row for a scan result into `scan_feedback`.
 * Never sends photo data.
 */
export async function submitScanFeedback(params: SubmitScanFeedbackParams): Promise<void> {
  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      throw new Error('Please sign in to send feedback.');
    }

    const predictedName = (params.predictedName || '').trim().slice(0, 120);
    if (!predictedName) {
      throw new Error('Missing species name for feedback.');
    }

    const rawSci = (params.predictedScientific || '').trim();
    const predictedScientific =
      rawSci && rawSci.toUpperCase() !== 'N/A' ? rawSci.slice(0, 160) : null;

    const confidence =
      typeof params.confidence === 'number' && Number.isFinite(params.confidence)
        ? Math.max(0, Math.min(1, params.confidence))
        : null;

    const category = (params.category || '').trim() || null;

    const rawCorrect =
      params.outcome === 'wrong' ? (params.correctName || '').trim().slice(0, 100) : '';
    const correctName = rawCorrect.length > 0 ? rawCorrect : null;

    const { error } = await supabase.from('scan_feedback').insert([
      {
        user_id: user.id,
        predicted_name: predictedName,
        predicted_scientific: predictedScientific,
        confidence,
        category,
        outcome: params.outcome,
        correct_name: correctName,
        second_look: Boolean(params.secondLook),
      },
    ]);

    if (error) {
      throw new Error(error.message || 'Could not save feedback. Please try again.');
    }
  } catch (err: any) {
    console.error('Failed to submit scan feedback:', err);
    throw new Error(err?.message || 'Could not save feedback. Please try again.');
  }
}

