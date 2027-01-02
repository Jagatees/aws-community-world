import { useState, useEffect, useCallback } from 'react';
import { loadDirectoryMapData } from '../utils/directoryMapData';
import { isModuleLoadError, LOAD_TIMEOUT_MS } from '../utils/loadErrors';
import { isValidCoordinate } from '../utils/mapCoordinates';
import { hasNewMember } from '../utils/memberMarkers';

const categoryCache = new Map();
const categoryRequestCache = new Map();
const EMPTY_MEMBERS = [];
const SUMMARY_LOADERS = {
  'cloud-clubs': () => import('virtual:student-group-summary'),
  'community-builders': () => import('../data/community-builders-clusters.json'),
};

const DATA_LOADERS = {
  heroes: () => import('../data/heroes.json'),
  'community-builders': () => import('../data/community-builders.json'),
  'user-groups': () => import('../data/user-groups.json'),
  'cloud-clubs': () => import('../data/cloud-clubs.json'),
  'kiro-ambassadors': () => import('../data/kiro-ambassadors.json'),
  'kiro-events': () => import('../data/kiro-events.json'),
  'builder-events': () => import('../data/builder-events.json'),
  'community-days': () => import('../data/community-days.json'),
  'builder-lofts': () => import('../data/builder-lofts.json'),
  'aws-ambassadors': () => import('../data/aws-ambassadors.json'),
  'golden-jackets': () => import('../data/golden-jackets.json'),
};

/**
 * Normalize raw JSON entries into the common Member shape.
 * @param {any[]} raw
 * @param {string} category
 * @returns {import('../types').Member[]}
 */
function normalizeMembers(raw, category) {
  return raw.map((item, i) => ({
    id: item.id ?? `${category}-${i}`,
    name: item.name ?? '',
    avatarUrl: item.avatarUrl ?? item.image_url ?? '',
    profileUrl: item.profileUrl ?? item.hero_page_url ?? item.joinUrl ?? '',
    builderProfileUrl: item.builderProfileUrl ?? '',
    location: item.location ?? '',
    lat: isValidCoordinate(item) ? item.lat : 0,
    lng: isValidCoordinate(item) ? item.lng : 0,
    category,
    tag: item.tag ?? item.hero_type ?? item.specialty ?? (category === 'kiro-ambassadors' ? 'Ambassadors' : ''),
    heroType: item.hero_type ?? '',
    builderType: item.builderType ?? item.builder_type ?? '',
    specialization: item.specialization ?? item.tag ?? '',
    ledBy: Array.isArray(item.ledBy) ? item.ledBy : [],
    isNew: hasNewMember(item),
    eventDate: item.eventDate ?? '',
    date: item.date,
    endDate: item.endDate,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    calendarAllDay: item.calendarAllDay,
    description: item.description ?? '',
    organization: item.organization ?? '',
    role: item.role ?? '',
    ctaLabel: item.ctaLabel ?? '',
    country: item.country ?? '',
    ...(category === 'builder-events' ? {
      city: item.city, countryCode: item.countryCode, eventFormat: item.eventFormat,
      timeZone: item.timeZone, tags: item.tags ?? [], access: item.access,
      coordinatePrecision: item.coordinatePrecision, coordinateSource: item.coordinateSource,
      sourceUrl: item.sourceUrl, sourceLabel: item.sourceLabel, verifiedAt: item.verifiedAt,
      registrationCount: item.registrationCount, organizerAlias: item.organizerAlias,
    } : {}),
    ...(['kiro-ambassadors', 'aws-ambassadors', 'golden-jackets'].includes(category) ? {
      sourceUrl: item.sourceUrl,
      sourceLabel: item.sourceLabel,
      recognitionStatus: item.recognitionStatus,
      locationSourceUrl: item.locationSourceUrl,
      verifiedAt: item.verifiedAt,
      coordinatePrecision: item.coordinatePrecision,
    } : {}),
    ...(category === 'builder-lofts' ? {
      city: item.city,
      status: item.status,
      address: item.address,
      accessNote: item.accessNote,
      coordinatePrecision: item.coordinatePrecision,
      offerings: item.offerings ?? [],
      announcementDate: item.announcementDate,
      sourceUrl: item.sourceUrl,
      verifiedAt: item.verifiedAt,
    } : {}),
    builderCount: item.builderCount ?? 0,
    newBuilderCount: item.newBuilderCount ?? 0,
    clusterOnly: Boolean(item.clusterOnly),
    forceSeparateMarker: Boolean(item.forceSeparateMarker),
    socialLinks: item.socialLinks && typeof item.socialLinks === 'object' ? item.socialLinks : {},
  }));
}

function requestCategory(category, loadFullMembers, cacheKey) {
  let request = categoryRequestCache.get(cacheKey);
  if (!request) {
    request = loadCategoryData(category, loadFullMembers).then((normalized) => {
      categoryCache.set(cacheKey, normalized);
      categoryRequestCache.delete(cacheKey);
      return normalized;
    });
    categoryRequestCache.set(cacheKey, request);
  }
  return request;
}

/**
 * Warm the cache for a category on tab hover/focus so switching tabs feels instant.
 *
 * @param {import('../types').CategoryKey} category
 * @param {boolean} loadFullMembers
 */
export function prefetchCategory(category, loadFullMembers = false) {
  if (!category || category === 'news' || !DATA_LOADERS[category]) return;
  const cacheKey = `${category}:${loadFullMembers ? 'full' : 'summary'}`;
  if (categoryCache.has(cacheKey) || categoryRequestCache.has(cacheKey)) return;
  requestCategory(category, loadFullMembers, cacheKey).catch(() => {
    categoryRequestCache.delete(cacheKey);
  });
}

async function loadCategoryData(category, loadFullMembers) {
  if (!loadFullMembers && SUMMARY_LOADERS[category]) {
    const raw = await loadDirectoryMapData(SUMMARY_LOADERS[category], DATA_LOADERS[category]);
    return normalizeMembers(raw, category);
  }

  const loader = DATA_LOADERS[category];
  if (!loader) return [];

  const mod = await loader();
  return normalizeMembers(mod.default, category);
}

/**
 * Loads community member data for the given category key.
 *
 * @param {import('../types').CategoryKey} category
 * @param {boolean} loadFullMembers
 * @returns {{ members: import('../types').Member[], loading: boolean, error: string|null, retry: Function, requiresReload: boolean }}
 */
export function useCategory(category, loadFullMembers = false) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setResult(null);
    setAttempt(value => value + 1);
  }, []);
  const enabled = Boolean(category && category !== 'news');
  const cacheKey = `${category}:${loadFullMembers ? 'full' : 'summary'}`;
  const members = enabled ? categoryCache.get(cacheKey) : EMPTY_MEMBERS;

  useEffect(() => {
    if (!enabled || members) return;

    let cancelled = false;

    let request = categoryRequestCache.get(cacheKey);
    // A different consumer can finish between this render and its effect.
    if (!request && categoryCache.has(cacheKey)) request = Promise.resolve(categoryCache.get(cacheKey));
    if (!request) request = requestCategory(category, loadFullMembers, cacheKey);

    // This timer belongs to the current consumer, not the shared request.
    // Leave the request alive so a slow import can still populate the pins.
    const timer = window.setTimeout(() => {
      if (!cancelled) setResult({
        cacheKey, members: EMPTY_MEMBERS, slow: true, requiresReload: true,
        error: 'Community data is taking longer than usual. You can wait or reload.',
      });
    }, LOAD_TIMEOUT_MS);
    request
      .then((normalized) => {
        if (!cancelled) {
          setResult({ cacheKey, members: normalized, error: null });
        }
      })
      .catch(error => {
        categoryRequestCache.delete(cacheKey);
        if (!cancelled) {
          setResult({ cacheKey, members: EMPTY_MEMBERS, error: 'Could not load community data.', requiresReload: isModuleLoadError(error) });
        }
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cacheKey, category, enabled, loadFullMembers, members, attempt]);

  // Never hand a new renderer the previous category's members while its data loads.
  // Cached tabs are ready on the first render, without an extra animation-frame delay.
  const currentResult = enabled && result?.cacheKey === cacheKey ? result : null;
  return {
    members: members ?? currentResult?.members ?? EMPTY_MEMBERS,
    loading: enabled && !members && (!currentResult || Boolean(currentResult.slow)),
    error: members ? null : currentResult?.error ?? null,
    requiresReload: Boolean(!members && currentResult?.requiresReload),
    retry,
  };
}
