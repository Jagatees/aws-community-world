import { lazy, Suspense, useState, useCallback, useEffect, useMemo, useDeferredValue, useRef } from 'react';
import { CATEGORY_COLORS, CATEGORY_LABELS, COMMUNITY_TABS, EVENT_TABS, VALID_CATEGORIES, ICON_VIEW_CATEGORIES, EVENT_CATEGORIES, TIMED_EVENT_CATEGORIES, EVENT_TOOLBAR_CATEGORIES, NEW_ARRIVAL_CATEGORIES, NEW_ARRIVAL_LABELS } from './utils/categoryMeta';
import LoadingState from './components/LoadingState';
import { SparkleIcon } from '@phosphor-icons/react';
import Header from './components/Header';
import TabNav from './components/TabNav';
import MobileNavigation from './components/MobileNavigation';
import EventStatusFilter from './components/EventStatusFilter';
import BuilderEventFilters from './components/BuilderEventFilters';
import { DEFAULT_EVENT_FILTERS, readEventFilters, matchesBuilderEventFilters, sortBuilderEvents } from './utils/builderEvents';
import { DEFAULT_WORKSHOP_FILTERS, readWorkshopFilters, writeWorkshopParams } from './utils/workshops';
import GlobeViewControls from './components/GlobeViewControls';
import { getEventStatus, matchesEventStatus } from './utils/upcomingEvents';
import { calendarDateKey, validCalendarMonth } from './utils/eventCalendarView';
import { bookPositionFromSearch } from './utils/scrapbookBook';
import GlobeErrorBoundary from './components/GlobeErrorBoundary';
import LoadErrorBoundary, { DelayedLoadNotice, LoadablePanel } from './components/LoadErrorBoundary';
import { useCategory, prefetchCategory } from './hooks/useCategory';
import { useNews } from './hooks/useNews';
import communityBuilderMeta from './data/community-builders-meta.json';
import { getRegionForCountry, REGIONS } from './utils/countryRegions';
import { getMemberSearchText, getSearchFocusTarget } from './utils/memberSearch';
import { useNearMe } from './hooks/useNearMe';
import { getLocationCenter, hasMappedLocation } from './utils/mapCoordinates';
import { COUNTRY_SPOTLIGHTS, getCountrySpotlightFromParams } from './config/countrySpotlights';

const SplashScreen = lazy(() => import('./components/SplashScreen'));
const InsightsDashboard = lazy(() => import('./components/TrendsDashboard'));
const NewsPanel = lazy(() => import('./components/NewsPanel'));
const ProfileCard = lazy(() => import('./components/ProfileCard'));
const SummaryProfileCard = lazy(() => import('./components/SummaryProfileCard'));
const KiroAvatarOverlay = lazy(() => import('./components/KiroAvatarOverlay'));
const ListScene = lazy(() => import('./components/ListScene'));
const EventCalendarScene = lazy(() => import('./components/EventCalendarScene'));
const NewArrivalsPanel = lazy(() => import('./components/NewArrivalsPanel'));
const Country3DControl = lazy(() => import('./components/Country3DControl'));
const IconArchiveScene = lazy(() => import('./components/ExperimentalHeroDex'));
const BuilderLoftsScene = lazy(() => import('./components/BuilderLoftsScene'));
const WorkshopsPage = lazy(() => import('./components/WorkshopsPage'));
const ScrapbookScene = lazy(() => import('./components/ScrapbookScene'));

const DEFAULT_ROUTE_STATE = {
  activeCategory: 'heroes',
  selectedTag: null,
  selectedRegions: [],
  selectedCountries: [],
  globeDesign: 'orbit',
  darkMode: true,
  countrySpotlight: null,
  newOnly: false,
  eventStatus: 'all',
  searchQuery: '',
};

const GLOBE_DESIGNS = ['orbit', 'classic', 'sleek', 'flat', 'geolibre', 'icons', 'list', 'calendar', 'experimental'];
const VALID_GLOBE_DESIGNS = new Set([...GLOBE_DESIGNS, 'insights', 'workshops', 'scrapbook']);
const MOBILE_GLOBE_DESIGNS = ['sleek', 'flat', 'icons', 'list', 'calendar'];
const DESKTOP_GLOBE_DESIGNS = ['orbit', 'sleek', 'flat', 'icons', 'list', 'calendar'];
const COMPACT_VIEWPORT_QUERY = '(max-width: 767px), (max-height: 480px) and (max-width: 900px)';
const NEWS_FULL_WIDTH_QUERY = '(max-width: 460px)';

function isCompactViewport() {
  return typeof window !== 'undefined' && window.matchMedia(COMPACT_VIEWPORT_QUERY).matches;
}

function getPublicGlobeDesigns() {
  return isCompactViewport() ? MOBILE_GLOBE_DESIGNS : DESKTOP_GLOBE_DESIGNS;
}

function getAvailableGlobeDesigns(compactViewport, category) {
  const supportedDesigns = compactViewport ? MOBILE_GLOBE_DESIGNS : DESKTOP_GLOBE_DESIGNS;
  return supportedDesigns.filter(
    (design) => (design !== 'icons' || ICON_VIEW_CATEGORIES.has(category)) && (design !== 'calendar' || TIMED_EVENT_CATEGORIES.has(category))
  );
}

function getResponsiveDefaultGlobeDesign() {
  if (typeof window === 'undefined') return DEFAULT_ROUTE_STATE.globeDesign;
  return isCompactViewport() || window.matchMedia('(pointer: coarse), (prefers-reduced-motion: reduce)').matches
    ? 'sleek'
    : DEFAULT_ROUTE_STATE.globeDesign;
}

function getMemberCountry(member) {
  if (member?.category === 'builder-events') return member.country || '';
  if (member?.country) return member.country;
  const parts = member?.location?.split(',') ?? [];
  return parts[parts.length - 1]?.trim() || null;
}

function getRouteSelections(params, key) {
  return [...new Set(params.getAll(key).map((value) => value.trim()).filter(Boolean))];
}

function getRouteStateFromUrl() {
  if (typeof window === 'undefined') return DEFAULT_ROUTE_STATE;

  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  const view = params.get('view');
  const theme = params.get('theme');
  const spotlight = getCountrySpotlightFromParams(params);
  const newOnly = params.get('new') === '1';
  const searchQuery = params.get('q')?.trim() ?? '';
  const experimental = view === 'experimental';
  const insights = view === 'insights' || view === 'trends';
  const workshops = view === 'workshops';
  const scrapbook = view === 'scrapbook';
  const standaloneView = experimental || insights || workshops || scrapbook;
  const defaultGlobeDesign = getResponsiveDefaultGlobeDesign();
  const resolvedCategory = standaloneView
    ? 'heroes'
    : spotlight
      ? 'cloud-clubs'
      : VALID_CATEGORIES.has(tab)
        ? tab
        : DEFAULT_ROUTE_STATE.activeCategory;
  const publicGlobeDesigns = getPublicGlobeDesigns();
  const supportedPublicView = publicGlobeDesigns.includes(view)
    && (view !== 'icons' || ICON_VIEW_CATEGORIES.has(resolvedCategory))
    && (view !== 'calendar' || TIMED_EVENT_CATEGORIES.has(resolvedCategory));
  const spotlightKeys = Object.values(COUNTRY_SPOTLIGHTS).map(({ queryKey }) => queryKey);
  const hasShareState = ['tab', 'tag', 'region', 'country', 'view', 'theme', 'new', 'eventStatus', 'q', ...spotlightKeys]
    .some((key) => params.has(key));

  return {
    activeCategory: resolvedCategory,
    selectedTag: standaloneView ? null : params.get('tag') || DEFAULT_ROUTE_STATE.selectedTag,
    selectedRegions: standaloneView ? [] : spotlight ? [getRegionForCountry(spotlight.country)] : getRouteSelections(params, 'region'),
    selectedCountries: standaloneView ? [] : spotlight ? [spotlight.country] : getRouteSelections(params, 'country'),
    globeDesign: experimental
      ? 'experimental'
      : insights
      ? 'insights'
      : workshops
      ? 'workshops'
      : scrapbook
      ? 'scrapbook'
      : spotlight
      ? 'classic'
      : VALID_GLOBE_DESIGNS.has(view) && supportedPublicView
        ? view
        : defaultGlobeDesign,
    darkMode: theme === 'light' ? false : DEFAULT_ROUTE_STATE.darkMode,
    countrySpotlight: standaloneView ? null : spotlight?.country ?? null,
    newOnly: !standaloneView && NEW_ARRIVAL_CATEGORIES.has(resolvedCategory) && newOnly,
    eventStatus: TIMED_EVENT_CATEGORIES.has(resolvedCategory) && ['all', 'today', 'upcoming', 'ended'].includes(params.get('eventStatus'))
      ? params.get('eventStatus') : 'all',
    eventFilters: resolvedCategory === 'builder-events' ? readEventFilters(params)
      : resolvedCategory === 'kiro-events' ? { ...DEFAULT_EVENT_FILTERS, sort: readEventFilters(params).sort } : DEFAULT_EVENT_FILTERS,
    calendarMonth: validCalendarMonth(params.get('month')) ? params.get('month') : calendarDateKey(new Date()).slice(0, 7),
    workshopFilters: readWorkshopFilters(params),
    searchQuery: experimental || insights || scrapbook || resolvedCategory === 'news' ? '' : searchQuery,
    hasShareState,
  };
}

function writeRouteStateToUrl({ activeCategory, selectedTag, selectedRegions, selectedCountries, globeDesign, darkMode, countrySpotlight, newOnly, eventStatus, eventFilters, calendarMonth, searchQuery, workshopFilters }) {
  if (typeof window === 'undefined') return;

  const params = new URLSearchParams();
  if (activeCategory !== DEFAULT_ROUTE_STATE.activeCategory) params.set('tab', activeCategory);
  if (selectedTag) params.set('tag', selectedTag);
  selectedRegions.forEach((region) => params.append('region', region));
  selectedCountries.forEach((country) => params.append('country', country));
  // An empty URL opens the splash. Keep the chosen view on refresh, even
  // when it is Earth and the device's responsive default would be Minimal.
  params.set('view', globeDesign);
  if (globeDesign === 'calendar' && validCalendarMonth(calendarMonth)) params.set('month', calendarMonth);
  if (!darkMode) params.set('theme', 'light');
  const spotlightQueryKey = COUNTRY_SPOTLIGHTS[countrySpotlight]?.queryKey;
  if (spotlightQueryKey) params.set(spotlightQueryKey, '1');
  if (newOnly) params.set('new', '1');
  if (TIMED_EVENT_CATEGORIES.has(activeCategory) && (eventStatus !== 'all' || activeCategory === 'builder-events')) params.set('eventStatus', eventStatus);
  if (activeCategory === 'builder-events') {
    if (eventFilters.format !== 'all') params.set('format', eventFilters.format);
    if (eventFilters.city) params.set('city', eventFilters.city);
  }
  if (EVENT_TOOLBAR_CATEGORIES.has(activeCategory) && eventFilters.sort !== 'soonest') params.set('sort', eventFilters.sort);
  if (searchQuery.trim() && activeCategory !== 'news') params.set('q', searchQuery.trim());
  if (globeDesign === 'workshops') writeWorkshopParams(params, workshopFilters);
  if (globeDesign === 'scrapbook') {
    // The scrapbook owns and validates its spread; retain it when shared filters change.
    params.set('spread', String(bookPositionFromSearch(window.location.search)));
  }

  const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) window.history.replaceState(null, '', nextUrl);
}

function getWebGlVersion() {
  if (typeof document === 'undefined') return 0;

  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    const gl = gl2 || canvas.getContext('webgl');
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
    return gl2 ? 2 : gl ? 1 : 0;
  } catch {
    return 0;
  }
}

const Recap2026 = lazy(() => import('./components/Recap2026'));
const recapHash = '#recap-2026';
function getRecapRoute() {
  const hash = window.location.hash;
  return hash === recapHash || /^#recap-2026\/[A-Z]{2}$/.test(hash) ? hash : '';
}
const loadCobeGlobeScene = () => import('./components/GlobeScene');
const CobeGlobeScene = lazy(loadCobeGlobeScene);
const ClassicGlobeScene = lazy(() => import('./components/ClassicGlobeScene'));
const MapboxGlobeScene = lazy(() => import('./components/MapboxGlobeScene'));
function MapboxFlatScene(props) {
  return <MapboxGlobeScene {...props} variant="flat" />;
}
const SvgFlatMapScene = lazy(() => import('./components/FlatMapScene'));
const CommunityDaysScene = lazy(() => import('./components/CommunityDaysScene'));
const ExperimentalGlobeScene = lazy(() => import('./components/ExperimentalGlobeScene'));
const GeoLibreScene = lazy(() => import('./components/GeoLibreScene'));

export default function App() {
  const [routeState] = useState(() => getRouteStateFromUrl());
  const [showRecap, setShowRecap] = useState(getRecapRoute);
  useEffect(() => {
    const sync = () => setShowRecap(getRecapRoute());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  function openRecap() {
    setShowRecap(recapHash);
  }
  function closeRecap() {
    setShowRecap('');
    if (getRecapRoute()) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }
  const [showSplash, setShowSplash] = useState(!routeState.hasShareState);
  const [homePose, setHomePose] = useState(null);
  const [splashExiting, setSplashExiting] = useState(false);
  const [activeCategory, setActiveCategory] = useState(routeState.activeCategory);
  const [tabSlideDirection, setTabSlideDirection] = useState(0);
  const [selectedMember, setSelectedMember] = useState(null);
  const [selectedNewsItems, setSelectedNewsItems] = useState([]);
  const [selectedTag, setSelectedTag] = useState(routeState.selectedTag);
  const [selectedRegions, setSelectedRegions] = useState(routeState.selectedRegions);
  const [selectedCountries, setSelectedCountries] = useState(routeState.selectedCountries);
  const [darkMode, setDarkMode] = useState(routeState.darkMode);
  const [globeDesign, setGlobeDesign] = useState(routeState.globeDesign);
  const [zoomCommand, setZoomCommand] = useState({ direction: null, nonce: 0 });
  const [newsPanelOpen, setNewsPanelOpen] = useState(routeState.activeCategory === 'news');
  const [fullWidthNews, setFullWidthNews] = useState(() => typeof window !== 'undefined' && window.matchMedia(NEWS_FULL_WIDTH_QUERY).matches);
  const newsGlobe = useRef(null);
  const newsToggle = useRef(null);
  const [nearMeTarget, setNearMeTarget] = useState(
    routeState.countrySpotlight
      ? { ...COUNTRY_SPOTLIGHTS[routeState.countrySpotlight].center, nonce: 1 }
      : null
  );
  const { loading: nearMeLoading, error: nearMeError, locate: handleNearMe, cancel: cancelLocationRequest } = useNearMe(setNearMeTarget);
  const [nearMeHover, setNearMeHover] = useState(false);
  const [newOnly, setNewOnly] = useState(routeState.newOnly);
  const [newArrivalsOpen, setNewArrivalsOpen] = useState(routeState.newOnly);
  const [eventStatus, setEventStatus] = useState(routeState.eventStatus);
  const [eventFilters, setEventFilters] = useState(routeState.eventFilters || DEFAULT_EVENT_FILTERS);
  const [workshopFilters, setWorkshopFilters] = useState(routeState.workshopFilters || DEFAULT_WORKSHOP_FILTERS);
  const [calendarMonth, setCalendarMonth] = useState(routeState.calendarMonth);
  const [searchQuery, setSearchQuery] = useState(routeState.searchQuery);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [eventNow, setEventNow] = useState(() => new Date());
  const isTimedEventView = TIMED_EVENT_CATEGORIES.has(activeCategory);
  const isEventToolbarView = EVENT_TOOLBAR_CATEGORIES.has(activeCategory);
  useEffect(() => {
    if (!isTimedEventView || showSplash) return undefined;
    const refresh = () => setEventNow(new Date());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [isTimedEventView, showSplash]);
  const [countrySpotlight, setCountrySpotlight] = useState(
    routeState.countrySpotlight ? { country: routeState.countrySpotlight, nonce: 1 } : null
  );
  const [compactViewport, setCompactViewport] = useState(isCompactViewport);
  const lightweightMap = compactViewport || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  const [webGlVersion] = useState(getWebGlVersion);
  const isCommunityDaysView = activeCategory === 'community-days';
  const isBuilderLoftsView = activeCategory === 'builder-lofts';
  const isNewsView = activeCategory === 'news';
  const activeSection = globeDesign === 'experimental'
    ? 'experimental'
    : globeDesign === 'insights'
      ? 'insights'
      : globeDesign === 'workshops'
        ? 'workshops'
      : globeDesign === 'scrapbook'
        ? 'scrapbook'
      : EVENT_CATEGORIES.has(activeCategory) ? 'events' : 'community';
  const globeReady = !showSplash || !!homePose;

  const isCommunityBuilderView = activeCategory === 'community-builders';
  const isListView = globeDesign === 'list';
  const isCalendarView = globeDesign === 'calendar';
  const isIconView = globeDesign === 'icons';
  const isGeoLibreView = globeDesign === 'geolibre';
  const isExperimentalView = globeDesign === 'experimental';
  const isInsightsView = globeDesign === 'insights';
  const isWorkshopsView = globeDesign === 'workshops';
  const isScrapbookView = globeDesign === 'scrapbook';
  const newsPanelVisible = isNewsView && newsPanelOpen && !isListView;
  const availableGlobeDesigns = useMemo(
    () => getAvailableGlobeDesigns(compactViewport, activeCategory),
    [activeCategory, compactViewport]
  );
  const loadFullCommunityBuilders = isCommunityBuilderView && (
    isListView || isIconView || newOnly || Boolean(searchQuery || selectedTag || selectedRegions.length || selectedCountries.length)
  );
  const loadFullStudentGroups = activeCategory === 'cloud-clubs' && (isListView || isIconView || newOnly || Boolean(searchQuery));
  const { error, members, loading, requiresReload, retry: retryCategory } = useCategory(!globeReady || isInsightsView || isWorkshopsView || isScrapbookView ? null : activeCategory, loadFullCommunityBuilders || loadFullStudentGroups);
  const isKiroView = activeCategory === 'kiro-ambassadors' && members.length === 0 && !loading && !error && !isListView;
  const isAwsAmbassadorView = activeCategory === 'aws-ambassadors' && members.length === 0 && !loading && !error && !isListView;
  const { news, loading: newsLoading, error: newsError } = useNews(isNewsView);
  const needsMapbox = globeDesign === 'classic' || globeDesign === 'flat';
  const ActiveGlobeScene = isExperimentalView
    ? ExperimentalGlobeScene
    : !webGlVersion || (webGlVersion < 2 && globeDesign !== 'sleek') || (needsMapbox && !import.meta.env.VITE_MAP_BOX)
      ? SvgFlatMapScene
      : isGeoLibreView
      ? GeoLibreScene
      : globeDesign === 'classic'
      ? MapboxGlobeScene
      : globeDesign === 'flat'
        ? lightweightMap ? SvgFlatMapScene : MapboxFlatScene
        : globeDesign === 'sleek'
          ? CobeGlobeScene
          : ClassicGlobeScene;

  useEffect(() => {
    if (!showSplash || globeDesign !== 'sleek') return undefined;

    // Prepare the lightweight mobile renderer behind the splash so the user's
    // first Explore tap does not pay an extra network and compilation pause.
    const preloadTimer = window.setTimeout(() => loadCobeGlobeScene().catch(() => {
      // A failed preload should not prevent entering another view.
    }), 150);
    return () => window.clearTimeout(preloadTimer);
  }, [globeDesign, showSplash]);

  useEffect(() => {
    const media = window.matchMedia(NEWS_FULL_WIDTH_QUERY);
    const update = event => setFullWidthNews(event.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia(COMPACT_VIEWPORT_QUERY);
    const updateViewport = (event) => {
      const nextCompactViewport = event.matches;
      setCompactViewport(nextCompactViewport);
      setGlobeDesign((currentDesign) => {
        if (currentDesign === 'experimental' || currentDesign === 'insights' || currentDesign === 'workshops' || currentDesign === 'scrapbook' || currentDesign === 'classic') {
          return currentDesign;
        }
        const nextDesigns = getAvailableGlobeDesigns(nextCompactViewport, activeCategory);
        return nextDesigns.includes(currentDesign)
          ? currentDesign
          : nextCompactViewport ? 'sleek' : 'orbit';
      });
    };
    mediaQuery.addEventListener?.('change', updateViewport);
    return () => mediaQuery.removeEventListener?.('change', updateViewport);
  }, [activeCategory]);

  function renderInteractiveScene(Scene, props, resetKey) {
    const flatMap = <SvgFlatMapScene {...props} lightweight />;
    return (
      <LoadErrorBoundary label="the map" resetKey={resetKey}>
        {Scene === SvgFlatMapScene ? flatMap : (
          <GlobeErrorBoundary watchContext={Scene !== ExperimentalGlobeScene} resetKey={resetKey} fallback={flatMap}>
            {onRendererError => <Scene {...props} homePose={homePose} webGlVersion={webGlVersion} lightweight={lightweightMap} onRendererError={onRendererError} />}
          </GlobeErrorBoundary>
        )}
      </LoadErrorBoundary>
    );
  }

  const tags = useMemo(() => {
    if (isCommunityBuilderView) return communityBuilderMeta.tags ?? [];

    const set = new Set(members.map((member) => member.tag).filter(Boolean));
    return [...set].sort();
  }, [isCommunityBuilderView, members]);
  const hasTagFilters = tags.length > 0;

  const countries = useMemo(() => {
    if (isCommunityBuilderView) return communityBuilderMeta.countries ?? [];

    const set = new Set(
      members
        .map(getMemberCountry)
        .filter(Boolean)
    );
    return [...set].sort();
  }, [isCommunityBuilderView, members]);

  const countryCounts = useMemo(() => {
    if (isCommunityBuilderView) return communityBuilderMeta.countryCounts ?? {};

    const counts = {};
    members.forEach((member) => {
      if (!member.location) return;
      const country = getMemberCountry(member);
      if (!country) return;
      counts[country] = (counts[country] ?? 0) + 1;
    });
    return counts;
  }, [isCommunityBuilderView, members]);

  const regionCounts = useMemo(() => {
    const counts = {};
    Object.entries(countryCounts).forEach(([country, count]) => {
      const region = getRegionForCountry(country);
      if (region) counts[region] = (counts[region] ?? 0) + count;
    });
    return counts;
  }, [countryCounts]);

  const regions = useMemo(
    () => REGIONS.filter((region) => (regionCounts[region.id] ?? 0) > 0),
    [regionCounts]
  );

  const regionCountries = useMemo(
    () => selectedRegions.length
      ? countries.filter((country) => selectedRegions.includes(getRegionForCountry(country)))
      : countries,
    [countries, selectedRegions]
  );
  const country3dCountries = useMemo(
    () => countries.filter((country) => Boolean(getRegionForCountry(country))),
    [countries]
  );

  const locationFilteredMembers = useMemo(() => {
    const normalizedQuery = deferredSearchQuery.trim().toLocaleLowerCase();
    return members.filter((member) => {
      if (newOnly && !member.isNew) return false;
      if (selectedTag && member.tag !== selectedTag && !member.tags?.includes(selectedTag)) return false;
      if (activeCategory === 'builder-events' && !matchesBuilderEventFilters(member, eventFilters)) return false;
      const country = getMemberCountry(member);
      if (selectedRegions.length && !selectedRegions.includes(getRegionForCountry(country))) return false;
      if (selectedCountries.length && !selectedCountries.includes(country)) return false;
      if (normalizedQuery && !getMemberSearchText(member).includes(normalizedQuery)) return false;
      return true;
    });
  }, [members, newOnly, deferredSearchQuery, selectedTag, selectedRegions, selectedCountries, activeCategory, eventFilters]);

  const directoryMembers = useMemo(() => {
    const events = isTimedEventView ? locationFilteredMembers.filter(member => matchesEventStatus(member, eventStatus, eventNow)) : locationFilteredMembers;
    return EVENT_TOOLBAR_CATEGORIES.has(activeCategory) ? sortBuilderEvents(events, eventFilters.sort) : events;
  }, [locationFilteredMembers, isTimedEventView, eventStatus, eventNow, activeCategory, eventFilters.sort]);
  const eventStatusCounts = useMemo(() => {
    const counts = { all: locationFilteredMembers.length, today: 0, upcoming: 0, ended: 0 };
    if (isTimedEventView) {
      for (const event of locationFilteredMembers) {
        const status = getEventStatus(event, eventNow);
        if (status) counts[status] += 1;
      }
    }
    return counts;
  }, [locationFilteredMembers, eventNow, isTimedEventView]);

  const filteredMembers = useMemo(
    () => directoryMembers.filter(hasMappedLocation),
    [directoryMembers]
  );

  const countrySpotlightMembers = useMemo(() => {
    if (activeCategory !== 'cloud-clubs' || !countrySpotlight?.country) return [];

    const spotlight = COUNTRY_SPOTLIGHTS[countrySpotlight.country];
    if (!spotlight) return [];

    return directoryMembers
      .filter((member) => getMemberCountry(member) === spotlight.country)
      .map((member, index) => ({
        ...member,
        ...(spotlight.memberCoordinates?.[member.id] ?? {}),
        spotlightIndex: index,
      })).filter(hasMappedLocation);
  }, [activeCategory, countrySpotlight, directoryMembers]);

  const flyToTarget = useMemo(() => {
    if (deferredSearchQuery.trim() || selectedTag || eventFilters.city || newOnly) {
      const searchTarget = getSearchFocusTarget(filteredMembers);
      if (searchTarget) return searchTarget;
    }
    return selectedCountries.length || selectedRegions.length === 1 ? getLocationCenter(filteredMembers) : null;
  }, [selectedCountries, selectedRegions, deferredSearchQuery, selectedTag, eventFilters.city, newOnly, filteredMembers]);
  const resolvedFlyToTarget = nearMeTarget ?? flyToTarget;

  const displayedMembers = isListView || isCalendarView || isIconView ? directoryMembers : filteredMembers;
  const showMappedCount = activeCategory === 'aws-ambassadors' || activeCategory === 'golden-jackets'
    || (activeCategory === 'kiro-ambassadors' && directoryMembers.length !== filteredMembers.length);
  const newMemberCount = isCommunityBuilderView && !loadFullCommunityBuilders
    ? (communityBuilderMeta.newTotal ?? 0)
    : members.filter((member) => member.isNew).length;
  const newArrivals = useMemo(
    () => directoryMembers
      .filter((member) => member.isNew)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [directoryMembers]
  );
  const isEmpty = !loading && !error && displayedMembers.length === 0;
  const builderLocationCount = useMemo(() => isCommunityBuilderView && !loadFullCommunityBuilders
    ? new Set(filteredMembers.map(member => `${member.lat}:${member.lng}`)).size
    : 0, [filteredMembers, isCommunityBuilderView, loadFullCommunityBuilders]);
  const hudCount = isCommunityBuilderView && !loadFullCommunityBuilders
    ? (communityBuilderMeta.total ?? filteredMembers.length)
    : filteredMembers.length;
  const hudSubLabel = isTimedEventView
    ? `${eventStatus === 'all' ? 'All events' : eventStatus === 'today' ? 'Today’s events' : eventStatus === 'ended' ? 'Ended events' : 'Upcoming events'}${searchQuery || selectedRegions.length || selectedCountries.length || selectedTag ? ' · filtered' : ' worldwide'}`
    : newOnly
    ? 'new this month'
    : isCommunityBuilderView && !loadFullCommunityBuilders
    ? `${(communityBuilderMeta.mappedTotal ?? filteredMembers.length).toLocaleString()} mapped across ${builderLocationCount.toLocaleString()} locations`
    : searchQuery || selectedTag || selectedRegions.length || selectedCountries.length
      ? `filtered / ${members.length.toLocaleString()} total`
      : 'members worldwide';
  const activeError = isNewsView ? newsError : error;
  const newsItems = useMemo(() => {
    const seen = new Set();
    return [...(news?.latest ?? []), ...(news?.trending ?? [])].filter((item) => {
      if (!item?.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [news]);
  const newsMarkers = useMemo(() => {
    return newsItems
      .filter(hasMappedLocation)
      .map((item) => ({
        id: `news-${item.id}`,
        name: item.title,
        avatarUrl: item.authorAvatarUrl,
        profileUrl: item.url,
        location: item.location,
        lat: item.lat,
        lng: item.lng,
        category: 'news',
        tag: item.tags?.[0] ?? 'Builder Center',
        newsItem: item,
      }));
  }, [newsItems]);
  const styleControlBg = darkMode ? 'rgba(8, 16, 24, 0.78)' : 'rgba(255, 255, 255, 0.86)';
  const styleControlBorder = darkMode ? 'rgba(76, 109, 138, 0.45)' : 'rgba(160, 187, 212, 0.85)';
  const styleControlText = darkMode ? '#DCE7F0' : '#17324B';
  const viewControlBg = 'rgba(12, 25, 36, 0.9)';
  const viewControlBorder = 'rgba(104, 148, 180, 0.38)';
  const viewControlText = '#B7C6D2';
  const viewControlShadow = '0 14px 34px rgba(3, 12, 21, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.04)';
  const globeLoadingBg = darkMode ? 'rgba(7, 16, 25, 0.76)' : 'rgba(255, 255, 255, 0.8)';
  const globeLoadingBorder = darkMode ? 'rgba(62, 95, 123, 0.4)' : 'rgba(160, 187, 212, 0.72)';
  const globeLoadingText = darkMode ? '#A7BDCF' : '#537190';

  function designButtonStyles(design) {
    const active = globeDesign === design;
    return {
      position: 'relative',
      zIndex: 1,
      backgroundColor: 'transparent',
      color: active ? '#FFD54A' : viewControlText,
      cursor: 'pointer',
      minWidth: '64px',
      minHeight: '40px',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      touchAction: 'manipulation',
      transition: 'color 220ms ease, transform 160ms ease',
    };
  }

  function designButtonLabel(design) {
    if (design === 'classic') return 'Atlas';
    if (design === 'orbit') return 'Earth';
    if (design === 'sleek') return 'Minimal';
    if (design === 'flat') return 'Map';
    if (design === 'geolibre') return 'GeoLibre';
    if (design === 'icons') return 'Gallery';
    if (design === 'list') return 'Directory';
    return design.charAt(0).toUpperCase() + design.slice(1);
  }

  function renderLoadingSpinner(size = 20) {
    return (
      <span
        aria-hidden="true"
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '999px',
          border: '2px solid rgba(255, 153, 0, 0.24)',
          borderTopColor: '#FF9900',
          animation: 'aws-spinner 0.75s linear infinite',
        }}
      />
    );
  }

  function renderGlobeLoading(message = 'Loading globe...') {
    return (
      <DelayedLoadNotice key={viewRecovery.resetKey} {...viewRecovery}>
        <div
          className={`relative flex h-full w-full items-center justify-center overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}
        >
          <div className="aws-globe-pattern" />
          <div
            className="relative z-10 flex items-center gap-3 rounded-full px-4 py-2 text-sm font-semibold"
            style={{
              color: globeLoadingText,
              background: globeLoadingBg,
              border: `1px solid ${globeLoadingBorder}`,
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
            }}
          >
            {renderLoadingSpinner(18)}
            {message}
          </div>
        </div>
      </DelayedLoadNotice>
    );
  }

  const handleSplashStart = useCallback(pose => {
    const handoff = Number.isFinite(pose?.phi);
    if (handoff) setHomePose(pose);
    setSplashExiting(true);
    setTimeout(() => {
      setShowSplash(false);
      setHomePose(null);
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : handoff ? 550 : 180);
  }, []);

  const clearLocation = useCallback(() => {
    cancelLocationRequest();
    setNearMeTarget(null);
  }, [cancelLocationRequest]);

  const handleCountryChange = useCallback((countries) => {
    clearLocation();
    setSelectedCountries(countries);
    if (countrySpotlight) {
      setCountrySpotlight(null);
      setGlobeDesign(getResponsiveDefaultGlobeDesign());
    }
  }, [clearLocation, countrySpotlight]);

  const handleTagChange = useCallback((tag) => {
    clearLocation();
    setSelectedTag(tag);
  }, [clearLocation]);

  const handleEventStatusChange = useCallback((status) => {
    clearLocation();
    setEventStatus(status);
    setEventNow(new Date());
    setSelectedMember(null);
  }, [clearLocation]);

  const handleDesignChange = useCallback((design) => {
    if (countrySpotlight && design !== 'classic') {
      setCountrySpotlight(null);
      clearLocation();
    }
    setGlobeDesign(design);
  }, [clearLocation, countrySpotlight]);

  const handleMarkerClick = useCallback((member) => {
    const entries = Array.isArray(member) ? member : [member];
    if (activeCategory === 'community-builders' && entries[0]?.clusterOnly) {
      const countries = [...new Set(entries.map(getMemberCountry))];
      // A shared coordinate can contain summaries from unrelated countries.
      // Resolve those exact rows instead of selecting entire countries.
      if (countries.length === 1 && communityBuilderMeta.countries.includes(countries[0])) {
        handleCountryChange(countries);
        return;
      }
    }
    cancelLocationRequest();
    setSelectedMember(member);
  }, [activeCategory, handleCountryChange, cancelLocationRequest]);

  const handleNewsMarkerClick = useCallback((payload) => {
    cancelLocationRequest();
    const items = (Array.isArray(payload) ? payload : [payload])
      .map((entry) => entry.newsItem ?? entry)
      .filter(Boolean);
    setSelectedNewsItems(items);
    if (items.length > 0) setNewsPanelOpen(true);
  }, [cancelLocationRequest]);

  const closeNewsPanel = useCallback(() => {
    setNewsPanelOpen(false);
    window.requestAnimationFrame(() => newsToggle.current?.focus({ preventScroll: true }));
  }, []);

  const handleClose = useCallback(() => {
    setSelectedMember(null);
  }, []);

  const handleCategoryPrefetch = useCallback((category) => {
    const needsFull = (category === 'community-builders' || category === 'cloud-clubs')
      && (isListView || isIconView);
    prefetchCategory(category, needsFull);
  }, [isIconView, isListView]);

  const handleCategoryChange = useCallback((category) => {
    clearLocation();
    setSelectedMember(null);
    setSelectedNewsItems([]);
    setSelectedTag(null);
    setSelectedRegions([]);
    setSelectedCountries([]);
    setCountrySpotlight(null);
    setNewOnly(false);
    setNewArrivalsOpen(false);
    setEventStatus('all');
    setEventFilters(DEFAULT_EVENT_FILTERS);
    setSearchQuery('');
    setEventNow(new Date());
    setActiveCategory((previousCategory) => {
      const list = EVENT_CATEGORIES.has(category) ? EVENT_TABS : COMMUNITY_TABS;
      const prevIndex = list.findIndex((item) => item.key === previousCategory);
      const nextIndex = list.findIndex((item) => item.key === category);
      setTabSlideDirection(prevIndex !== -1 && nextIndex !== -1 && prevIndex !== nextIndex
        ? Math.sign(nextIndex - prevIndex)
        : 0);
      return category;
    });
    if (EVENT_CATEGORIES.has(category) || category === 'kiro-ambassadors') {
      setGlobeDesign(getResponsiveDefaultGlobeDesign());
    } else {
      setGlobeDesign((currentDesign) => {
        const nextDesigns = getAvailableGlobeDesigns(compactViewport, category);
        return nextDesigns.includes(currentDesign)
          ? currentDesign
          : compactViewport ? 'sleek' : 'orbit';
      });
    }
    if (category === 'news') setNewsPanelOpen(true);
  }, [clearLocation, compactViewport]);

  const handleSectionChange = useCallback((section) => {
    if (section === 'scrapbook') {
      handleCategoryChange('heroes');
      setGlobeDesign('scrapbook');
      return;
    }

    if (section === 'workshops') {
      handleCategoryChange('heroes');
      setWorkshopFilters(DEFAULT_WORKSHOP_FILTERS);
      setGlobeDesign('workshops');
      return;
    }
    if (section === 'experimental') {
      handleCategoryChange('heroes');
      setGlobeDesign('experimental');
      return;
    }

    if (section === 'insights') {
      handleCategoryChange('heroes');
      setGlobeDesign('insights');
      return;
    }

    handleCategoryChange(section === 'events' ? 'builder-events' : 'heroes');
    setGlobeDesign(getResponsiveDefaultGlobeDesign());
  }, [handleCategoryChange]);

  const viewRecovery = {
    label: 'this view',
    resetKey: `${activeCategory}-${globeDesign}`,
    closeLabel: 'Back to globe',
    onClose: isCommunityDaysView || isBuilderLoftsView || isScrapbookView || isWorkshopsView || isInsightsView || isExperimentalView
      ? () => handleSectionChange('community')
      : isListView || isIconView || isCalendarView
        ? () => handleDesignChange(getResponsiveDefaultGlobeDesign())
        : undefined,
  };

  const handleSearchChange = useCallback((query) => {
    clearLocation();
    setSearchQuery(query);
  }, [clearLocation]);

  const handleRegionChange = useCallback((regions) => {
    clearLocation();
    setSelectedRegions(regions);
    if (countrySpotlight) {
      setCountrySpotlight(null);
      setGlobeDesign(getResponsiveDefaultGlobeDesign());
    }
    if (regions.length) {
      setSelectedCountries((current) => (
        current.filter((country) => regions.includes(getRegionForCountry(country)))
      ));
    }
  }, [clearLocation, countrySpotlight]);

  const triggerZoom = useCallback((direction) => {
    setZoomCommand((current) => ({ direction, nonce: current.nonce + 1 }));
  }, []);

  const handleNewOnlyToggle = useCallback(() => {
    const next = !newOnly;
    setSelectedMember(null);
    clearLocation();

    if (next) {
      setSelectedTag(null);
      setSelectedRegions([]);
      setSelectedCountries([]);
      setCountrySpotlight(null);
    }

    setNewOnly(next);
    setNewArrivalsOpen(next);
  }, [clearLocation, newOnly]);

  const handleLocateNewArrival = useCallback((member) => {
    if (!hasMappedLocation(member)) return;
    clearLocation();
    setNearMeTarget({ lat: member.lat, lng: member.lng, nonce: Date.now() });
  }, [clearLocation]);

  const handleCountrySpotlight = useCallback((country) => {
    clearLocation();
    setNewOnly(false);
    setNewArrivalsOpen(false);

    if (countrySpotlight) {
      setSelectedTag(null);
      setSelectedRegions([]);
      setSelectedCountries([]);
      setNearMeTarget(null);
      setCountrySpotlight(null);
      setGlobeDesign(getResponsiveDefaultGlobeDesign());
      return;
    }

    const spotlight = COUNTRY_SPOTLIGHTS[country];
    if (!spotlight) return;

    setSelectedTag(null);
    setSelectedRegions([getRegionForCountry(country)]);
    setSelectedCountries([country]);
    setNearMeTarget({ ...spotlight.center, nonce: Date.now() });
    setGlobeDesign('classic');
    setCountrySpotlight({ country, nonce: Date.now() });
  }, [clearLocation, countrySpotlight]);

  // Highlight only — no globe fly (used when clicking title/image in panel)
  const handleSelectNewsItem = useCallback((item) => {
    setSelectedNewsItems(item ? [item] : []);
    if (!item) clearLocation();
  }, [clearLocation]);

  // Locate = highlight + fly globe to location (used when pressing Locate button)
  const handleLocateNewsItem = useCallback((item) => {
    clearLocation();
    setSelectedNewsItems(item ? [item] : []);
    if (hasMappedLocation(item)) {
      setNearMeTarget({ lat: item.lat, lng: item.lng, nonce: Date.now() });
      // A 460px feed hides the centered pin on phones and small tablets.
      if (window.matchMedia('(max-width: 1023px)').matches) {
        setNewsPanelOpen(false);
        window.requestAnimationFrame(() => newsGlobe.current?.querySelector('[data-map-surface]')?.focus({ preventScroll: true }));
      }
    }
  }, [clearLocation]);

  useEffect(() => {
    if (showSplash) return;

    writeRouteStateToUrl({
      activeCategory,
      selectedTag,
      selectedRegions,
      selectedCountries,
      globeDesign,
      darkMode,
      countrySpotlight: countrySpotlight?.country ?? null,
      newOnly,
      eventStatus,
      eventFilters,
      calendarMonth,
      searchQuery,
      workshopFilters,
    });
  }, [activeCategory, countrySpotlight?.country, darkMode, globeDesign, newOnly, eventStatus, eventFilters, calendarMonth, searchQuery, workshopFilters, selectedCountries, selectedRegions, selectedTag, showSplash]);

  useEffect(() => {
    const handlePopState = () => {
      const nextRouteState = getRouteStateFromUrl();
      clearLocation();
      setSelectedMember(null);
      setSelectedNewsItems([]);
      setActiveCategory(nextRouteState.activeCategory);
      setSelectedTag(nextRouteState.selectedTag);
      setSelectedRegions(nextRouteState.selectedRegions);
      setSelectedCountries(nextRouteState.selectedCountries);
      setGlobeDesign(nextRouteState.globeDesign);
      setDarkMode(nextRouteState.darkMode);
      setNewsPanelOpen(nextRouteState.activeCategory === 'news');
      setNewOnly(nextRouteState.newOnly);
      setNewArrivalsOpen(nextRouteState.newOnly);
      setEventStatus(nextRouteState.eventStatus);
      setEventFilters(nextRouteState.eventFilters || DEFAULT_EVENT_FILTERS);
      setWorkshopFilters(nextRouteState.workshopFilters || DEFAULT_WORKSHOP_FILTERS);
      setCalendarMonth(nextRouteState.calendarMonth);
      setSearchQuery(nextRouteState.searchQuery);
      setEventNow(new Date());
      const spotlight = COUNTRY_SPOTLIGHTS[nextRouteState.countrySpotlight];
      setNearMeTarget(spotlight ? { ...spotlight.center, nonce: Date.now() } : null);
      setCountrySpotlight(
        nextRouteState.countrySpotlight
          ? { country: nextRouteState.countrySpotlight, nonce: Date.now() }
          : null
      );
      setSplashExiting(false);
      setShowSplash(!nextRouteState.hasShareState);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [clearLocation]);

  const globeControls = <GlobeViewControls
    globeDesign={globeDesign}
    availableGlobeDesigns={availableGlobeDesigns}
    onDesignChange={handleDesignChange}
    designButtonLabel={designButtonLabel}
    onZoom={triggerZoom}
    onNearMe={handleNearMe}
    nearMeLoading={nearMeLoading}
  />;

  return (
    <div style={{ height: '100dvh', overflow: 'hidden', position: 'relative' }}>
    {(!showSplash || splashExiting || homePose) && <div
      inert={showSplash}
      className={`relative flex flex-col ${darkMode || isScrapbookView ? 'aws-shell-bg-dark' : 'aws-shell-bg-light'}`}
      style={{ height: '100dvh', overflow: 'hidden' }}
    >
      <div className="aws-shell-pattern" />
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: darkMode || isScrapbookView
            ? 'linear-gradient(180deg, rgba(9, 17, 26, 0.08) 0%, rgba(9, 17, 26, 0.36) 100%)'
            : 'linear-gradient(180deg, rgba(255, 255, 255, 0.1) 0%, rgba(214, 229, 241, 0.22) 100%)',
        }}
      />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <Header
          onRecap={showSplash ? undefined : openRecap}
          darkMode={isScrapbookView ? true : darkMode}
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
        />
        {!isExperimentalView && !isInsightsView && !isWorkshopsView && !isScrapbookView && (
          <TabNav
            activeCategory={activeCategory}
            onChange={handleCategoryChange}
            onPrefetch={handleCategoryPrefetch}
            darkMode={darkMode}
            loading={loading}
            countries={isKiroView || isAwsAmbassadorView ? [] : regionCountries}
            countryCounts={isKiroView || isAwsAmbassadorView ? {} : countryCounts}
            regions={isKiroView || isAwsAmbassadorView ? [] : regions}
            regionCounts={isKiroView || isAwsAmbassadorView ? {} : regionCounts}
            selectedRegions={selectedRegions}
            onRegionChange={handleRegionChange}
            selectedCountries={selectedCountries}
            onCountryChange={handleCountryChange}
            tags={!isCommunityDaysView && !isBuilderLoftsView && !isNewsView && !isEventToolbarView && activeCategory !== 'kiro-ambassadors' && !isKiroView && !isAwsAmbassadorView && hasTagFilters ? tags : []}
            selectedTag={selectedTag}
            onTagChange={handleTagChange}
            section={activeSection}
            isEventToolbarView={isEventToolbarView}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
          />
        )}

        {!showSplash && !isExperimentalView && !isInsightsView && !isWorkshopsView && !isScrapbookView && (
          <MobileNavigation
            darkMode={darkMode}
            section={activeSection}
            activeCategory={activeCategory}
            onCategoryChange={handleCategoryChange}
            regions={isKiroView || isAwsAmbassadorView ? [] : regions}
            regionCounts={isKiroView || isAwsAmbassadorView ? {} : regionCounts}
            selectedRegions={selectedRegions}
            onRegionChange={handleRegionChange}
            countries={isKiroView || isAwsAmbassadorView ? [] : regionCountries}
            countryCounts={isKiroView || isAwsAmbassadorView ? {} : countryCounts}
            selectedCountries={selectedCountries}
            onCountryChange={handleCountryChange}
            tags={!isCommunityDaysView && !isNewsView && !isKiroView && !isAwsAmbassadorView && hasTagFilters ? tags : []}
            selectedTag={selectedTag}
            onTagChange={handleTagChange}
            globeDesign={globeDesign}
            globeDesigns={availableGlobeDesigns}
            onGlobeDesignChange={handleDesignChange}
            globeDesignLabel={designButtonLabel}
            onNearMe={handleNearMe}
            nearMeLoading={nearMeLoading}
            canUseNearMe={!isListView && !isCalendarView && !isIconView && !isGeoLibreView}
            onThemeChange={setDarkMode}
            newOnly={newOnly}
            newMemberCount={newMemberCount}
            canShowNewArrivals={NEW_ARRIVAL_CATEGORIES.has(activeCategory) && (newMemberCount > 0 || newOnly)}
            onNewOnlyToggle={handleNewOnlyToggle}
            eventStatus={isTimedEventView ? eventStatus : 'all'}
            extraFilterCount={activeCategory === 'builder-events' ? Number(eventFilters.format !== 'all') + Number(Boolean(eventFilters.city)) : 0}
            onClearExtraFilters={() => { clearLocation(); setEventFilters(DEFAULT_EVENT_FILTERS); }}
            onEventStatusChange={handleEventStatusChange}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
          />
        )}

        {!showSplash && isTimedEventView && !isEventToolbarView && !isExperimentalView && !isInsightsView && (
          <EventStatusFilter
            value={eventStatus}
            counts={eventStatusCounts}
            darkMode={darkMode}
            onChange={handleEventStatusChange}
          />
        )}

        {!showSplash && isEventToolbarView && (
          <BuilderEventFilters
            key={activeCategory} category={activeCategory}
            members={members.filter(event => !selectedCountries.length || selectedCountries.includes(getMemberCountry(event)))}
            results={directoryMembers}
            filters={eventFilters}
            onChange={(filters) => { clearLocation(); setEventFilters(filters); setSelectedMember(null); }}
            searchQuery={searchQuery} onSearchChange={handleSearchChange}
            selectedTag={selectedTag} onTagChange={handleTagChange}
            eventStatus={eventStatus} eventStatusCounts={eventStatusCounts}
            onEventStatusChange={handleEventStatusChange}
            darkMode={darkMode} isListView={isListView} onOpenDirectory={() => handleDesignChange('list')}
            isCalendarView={isCalendarView} onOpenCalendar={() => setGlobeDesign('calendar')}
          />
        )}

        {activeError && !isInsightsView && !isWorkshopsView && !isScrapbookView && (
          <div
            role="alert"
            className="px-4 py-2 text-center text-sm"
            style={{ backgroundColor: '#BF0816', color: '#FFFFFF' }}
          >
            <span>{activeError}</span>
            <div className="mt-2 flex flex-wrap justify-center gap-3">
              {!isNewsView && !requiresReload && <button type="button" className="min-h-11 rounded-lg border border-white/60 px-4 font-semibold" onClick={retryCategory}>Try again</button>}
              <button type="button" className="min-h-11 rounded-lg border border-white/60 px-4 font-semibold" onClick={() => window.location.reload()}>Reload page</button>
            </div>
          </div>
        )}

        <div className="relative flex-1" style={{ minHeight: 0 }}>
          <LoadErrorBoundary {...viewRecovery}>
          {isScrapbookView ? (
            <Suspense fallback={renderGlobeLoading('Opening the community scrapbook...')}>
              <ScrapbookScene />
            </Suspense>
          ) : isWorkshopsView ? (
            <Suspense fallback={renderGlobeLoading('Loading AWS workshops...')}>
              <WorkshopsPage darkMode={darkMode} onThemeChange={setDarkMode} filters={workshopFilters} searchQuery={searchQuery}
                onChange={(filters, { search = searchQuery, navigate = false } = {}) => {
                  if (navigate) {
                    const params = new URLSearchParams({ view: 'workshops' });
                    if (!darkMode) params.set('theme', 'light');
                    if (search.trim()) params.set('q', search.trim());
                    writeWorkshopParams(params, filters);
                    const nextUrl = `${window.location.pathname}?${params}${window.location.hash}`;
                    if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.pushState(null, '', nextUrl);
                  }
                  setWorkshopFilters(filters);
                  setSearchQuery(search);
                }}
              />
            </Suspense>
          ) : isInsightsView ? (
            <Suspense fallback={renderGlobeLoading('Loading community insights...')}>
              <InsightsDashboard darkMode={darkMode} />
            </Suspense>
          ) : isCalendarView ? (
            <div className="relative h-full min-h-0 overflow-hidden">
              <Suspense fallback={renderGlobeLoading('Loading event calendar...')}>
                <EventCalendarScene
                  events={directoryMembers} loading={loading} darkMode={darkMode}
                  title={CATEGORY_LABELS[activeCategory]} month={calendarMonth}
                  onMonthChange={setCalendarMonth} onSelect={handleMarkerClick}
                />
              </Suspense>
              {globeControls}
            </div>
          ) : isBuilderLoftsView ? (
            <Suspense fallback={renderGlobeLoading('Loading AWS Builder Lofts...')}>
              <BuilderLoftsScene
                controls={globeControls}
                selectedTag={selectedTag}
                onTagChange={handleTagChange}
                members={filteredMembers}
                loading={loading}
                darkMode={darkMode}
                Scene={ActiveGlobeScene}
                renderScene={renderInteractiveScene}
                globeDesign={globeDesign}
                globeDesigns={availableGlobeDesigns}
                globeDesignLabel={designButtonLabel}
                onDesignChange={handleDesignChange}
                zoomCommand={zoomCommand}
                onZoom={triggerZoom}
                flyToTarget={resolvedFlyToTarget}
              />
            </Suspense>
          ) : isCommunityDaysView ? (
            <Suspense fallback={renderGlobeLoading('Loading Community Days...')}>
              <CommunityDaysScene
                allEvents={members}
                visibleEvents={directoryMembers}
                onSelect={handleMarkerClick}
                cardOpen={Boolean(selectedMember)}
                renderScene={renderInteractiveScene}
                eventStatus={eventStatus}
                now={eventNow}
                darkMode={darkMode}
                lightweight={lightweightMap}
                Scene={ActiveGlobeScene}
                globeDesign={globeDesign}
                globeDesigns={availableGlobeDesigns}
                globeDesignLabel={designButtonLabel}
                onDesignChange={handleDesignChange}
                zoomCommand={zoomCommand}
                onZoom={triggerZoom}
                onNearMe={handleNearMe}
                nearMeLoading={nearMeLoading}
                flyToTarget={resolvedFlyToTarget}
                selectedRegions={selectedRegions}
                selectedCountries={selectedCountries}
              />
            </Suspense>
          ) : isKiroView || isAwsAmbassadorView ? (
            <div className="relative h-full min-h-0 overflow-hidden">
              <div className="absolute inset-0">
                {globeReady ? (
                  <Suspense fallback={renderGlobeLoading()}>
                    <div key={globeDesign} style={{ width: '100%', height: '100%', animation: 'globe-scene-in 0.4s ease both' }}>
                      {renderInteractiveScene(
                        webGlVersion ? CobeGlobeScene : SvgFlatMapScene,
                        {
                          category: isAwsAmbassadorView ? 'aws-ambassadors' : 'kiro-ambassadors',
                          members: [],
                          onMarkerClick: handleMarkerClick,
                          cardOpen: false,
                          darkMode,
                          flyToTarget: resolvedFlyToTarget,
                          zoomCommand,
                        },
                        `${isAwsAmbassadorView ? 'aws-ambassadors' : 'kiro-ambassadors'}-${globeDesign}-${darkMode}`
                      )}
                    </div>
                  </Suspense>
                ) : (
                  <div className={`relative h-full w-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}>
                    <div className="aws-globe-pattern" />
                  </div>
                )}
              </div>
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{
                  background: isAwsAmbassadorView
                    ? darkMode
                      ? 'radial-gradient(circle at center, rgba(7, 17, 26, 0.02) 0%, rgba(7, 17, 26, 0.44) 78%)'
                      : 'radial-gradient(circle at center, rgba(245, 250, 255, 0.02) 0%, rgba(230, 241, 250, 0.46) 78%)'
                    : darkMode
                      ? 'radial-gradient(circle at center, rgba(7, 17, 26, 0.22) 0%, rgba(7, 17, 26, 0.72) 72%)'
                      : 'radial-gradient(circle at center, rgba(245, 250, 255, 0.08) 0%, rgba(230, 241, 250, 0.74) 72%)',
                }}
              />
              <div
                className={`pointer-events-none relative z-20 mx-auto flex h-full max-w-md flex-col items-center px-6 text-center ${isAwsAmbassadorView ? 'justify-end pb-24' : 'justify-center'}`}
                style={{
                  color: darkMode ? '#DCE7F0' : '#17324B',
                }}
              >
                {!isAwsAmbassadorView && (
                  <div className="kiro-buddy-sprite mb-4" role="img" aria-label="Kiro Ambassador working" />
                )}
                <h1 className="text-2xl font-bold" style={{ color: darkMode ? '#FFFFFF' : '#0F1923' }}>
                  {isAwsAmbassadorView ? 'AWS Ambassador' : 'Kiro'}
                </h1>
                <p className="mt-3 text-sm font-semibold" style={{ color: darkMode ? '#DCE7F0' : '#17324B' }}>
                  {isAwsAmbassadorView ? 'Collecting data coming soon.' : 'Ambassador coming soon.'}
                </p>
                <p className="mt-2 max-w-sm text-sm leading-6" style={{ color: darkMode ? '#8B9BAA' : '#5a7a99' }}>
                  {isAwsAmbassadorView
                    ? 'Working on finding AWS Ambassadors to add to the globe.'
                    : 'Working on finding all ambassadors to add to the globe.'}
                </p>
              </div>
            </div>
          ) : isNewsView ? (
            <div className="relative h-full min-h-0">
              {/* Globe — always fills the full area */}
              <div className="absolute inset-0" ref={newsGlobe} inert={newsPanelVisible && fullWidthNews}>
                {isListView ? (
                  <Suspense fallback={renderGlobeLoading()}>
                    <ListScene
                      key="news-list"
                      category="news"
                      newsItems={newsItems}
                      loading={newsLoading}
                      darkMode={darkMode}
                    />
                  </Suspense>
                ) : globeReady ? (
                  <Suspense
                    fallback={renderGlobeLoading()}
                  >
                    <div key={globeDesign} style={{ width: '100%', height: '100%', animation: 'globe-scene-in 0.4s ease both' }}>
                      {renderInteractiveScene(
                        ActiveGlobeScene,
                        {
                          category: 'news',
                          members: newsMarkers,
                          onMarkerClick: handleNewsMarkerClick,
                          cardOpen: selectedNewsItems.length > 0,
                          darkMode,
                          flyToTarget: resolvedFlyToTarget,
                          zoomCommand,
                        },
                        `news-${globeDesign}-${darkMode}`
                      )}
                    </div>
                  </Suspense>
                ) : (
                  <div className={`relative h-full w-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}>
                    <div className="aws-globe-pattern" />
                  </div>
                )}

                {!isListView && globeReady && newsLoading && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                    <div
                      className="flex items-center gap-3 rounded-full px-4 py-2 text-sm font-semibold"
                      style={{
                        color: globeLoadingText,
                        background: globeLoadingBg,
                        border: `1px solid ${globeLoadingBorder}`,
                        backdropFilter: 'blur(14px)',
                        WebkitBackdropFilter: 'blur(14px)',
                      }}
                    >
                      {renderLoadingSpinner(18)}
                      Loading news...
                    </div>
                  </div>
                )}

                {globeControls}

                {!isListView && !newsLoading && newsMarkers.length === 0 && (
                  <div
                    className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
                    style={{ color: '#8B9BAA' }}
                  >
                    <span style={{ fontSize: '2.5rem' }}>🌍</span>
                    <p className="mt-3 text-sm">No mapped news locations available yet.</p>
                  </div>
                )}
              </div>

              <button
                ref={newsToggle}
                type="button"
                onClick={() => setNewsPanelOpen((v) => !v)}
                className={`${isListView ? 'hidden' : newsPanelOpen ? 'hidden lg:flex' : 'flex'} absolute z-30 min-h-11 items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold shadow-lg transition-all`}
                style={{
                  top: '1rem',
                  right: newsPanelOpen ? 'calc(min(460px, 100vw) + 0.75rem)' : '1rem',
                  background: styleControlBg,
                  border: `1px solid ${newsPanelOpen ? '#FF9900' : styleControlBorder}`,
                  color: newsPanelOpen ? '#FF9900' : styleControlText,
                  backdropFilter: 'blur(14px)',
                  WebkitBackdropFilter: 'blur(14px)',
                  transition: 'right 0.3s ease',
                  cursor: 'pointer',
                }}
                aria-label={newsPanelOpen ? 'Hide news feed' : 'Open news panel'}
                aria-expanded={newsPanelVisible}
                aria-controls="news-panel"
              >
                {newsPanelOpen ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M9 2L4 7l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Hide News
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M5 2l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    News Feed
                  </>
                )}
              </button>

              {/* News panel — slides in from right, overlays the globe */}
              <div
                id="news-panel"
                className={`${isListView ? 'hidden' : 'flex'} absolute inset-y-0 right-0 z-20 flex-col`}
                inert={!newsPanelVisible}
                onKeyDown={event => {
                  if (event.key === 'Escape' && !event.defaultPrevented) closeNewsPanel();
                }}
                style={{
                  width: 'min(460px, 100vw)',
                  bottom: compactViewport ? 'calc(4.25rem + env(safe-area-inset-bottom))' : 0,
                  transform: newsPanelOpen ? 'translateX(0)' : 'translateX(100%)',
                  transition: 'transform 0.3s ease',
                  borderLeft: `1px solid ${darkMode ? 'rgba(74, 108, 136, 0.36)' : 'rgba(150, 179, 205, 0.64)'}`,
                  pointerEvents: newsPanelOpen ? 'auto' : 'none',
                }}
              >
                <LoadablePanel label="the news feed" onClose={closeNewsPanel} fallback={newsPanelVisible ? undefined : null}>
                  <NewsPanel
                    visible={newsPanelVisible}
                    darkMode={darkMode}
                    news={news}
                    loading={newsLoading}
                    selectedItems={selectedNewsItems}
                    onSelectItem={handleSelectNewsItem}
                    onLocate={handleLocateNewsItem}
                    onClose={closeNewsPanel}
                  />
                </LoadablePanel>
              </div>
            </div>
          ) : (
            <>
              {isIconView ? (
                <Suspense fallback={renderGlobeLoading()}>
                  <div
                    key={`${activeCategory}-icons-stage`}
                    className="tab-view-enter h-full w-full"
                    style={{ '--tab-slide-x': `${tabSlideDirection * 14}px` }}
                  >
                    <IconArchiveScene
                      key={`${activeCategory}-${selectedTag ?? 'all'}-${selectedRegions.join('|') || 'all-regions'}-${selectedCountries.join('|') || 'all'}-icons`}
                      category={activeCategory}
                      members={directoryMembers}
                      loading={loading}
                      darkMode={darkMode}
                    />
                  </div>
                </Suspense>
              ) : isListView ? (
                <Suspense fallback={renderGlobeLoading()}>
                  <div
                    key={`${activeCategory}-list-stage`}
                    className="tab-view-enter h-full w-full"
                    style={{ '--tab-slide-x': `${tabSlideDirection * 14}px` }}
                  >
                    <ListScene
                      key={`${activeCategory}-${selectedTag ?? 'all'}-${selectedRegions.join('|') || 'all-regions'}-${selectedCountries.join('|') || 'all'}-list`}
                      category={activeCategory}
                      members={directoryMembers}
                      loading={loading}
                      darkMode={darkMode}
                      onItemClick={handleMarkerClick}
                      emptyMessage={searchQuery ? `No entries match “${searchQuery}”.` : isTimedEventView ? 'No events match these filters.' : undefined}
                      preserveOrder={isEventToolbarView}
                      emptyHint={searchQuery ? 'Try a different name, location or specialty.' : undefined}
                      hideSearch
                    />
                  </div>
                </Suspense>
              ) : globeReady ? (
                <Suspense
                  fallback={renderGlobeLoading()}
                >
                  <div key={`${globeDesign}-${countrySpotlight?.country ?? 'global'}-${countrySpotlight?.nonce ?? 0}`} style={{ width: '100%', height: '100%', animation: 'globe-scene-in 0.4s ease both' }}>
                    {renderInteractiveScene(
                      ActiveGlobeScene,
                      {
                        category: activeCategory,
                        members: filteredMembers,
                        onMarkerClick: handleMarkerClick,
                        cardOpen: !!selectedMember,
                        darkMode,
                        flyToTarget: resolvedFlyToTarget,
                        zoomCommand,
                        countrySpotlight: activeCategory === 'cloud-clubs' && countrySpotlight ? {
                          ...COUNTRY_SPOTLIGHTS[countrySpotlight.country],
                          ...countrySpotlight,
                          members: countrySpotlightMembers,
                        } : null,
                      },
                      `${activeCategory}-${globeDesign}-${selectedTag ?? 'all'}-${selectedRegions.join('|') || 'all-regions'}-${selectedCountries.join('|') || 'all'}-${darkMode}-${countrySpotlight?.country ?? 'global'}-${countrySpotlight?.nonce ?? 0}`
                    )}
                    {activeCategory === 'kiro-ambassadors' && !loading && (
                      <LoadablePanel fallback={null}><KiroAvatarOverlay /></LoadablePanel>
                    )}
                  </div>
                </Suspense>
              ) : (
                <div className={`relative h-full w-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}>
                  <div className="aws-globe-pattern" />
                </div>
              )}

              {showMappedCount && !isListView && !isIconView && !loading && (
                <div className="absolute left-4 top-4 z-10 max-w-[min(280px,calc(100%-2rem))] rounded-xl border p-3 text-xs leading-5" style={{ background: viewControlBg, borderColor: viewControlBorder, color: styleControlText }}>
                  <strong>{CATEGORY_LABELS[activeCategory]} · {filteredMembers.length} mapped / {directoryMembers.length} profiles</strong>
                  <p>{activeCategory === 'golden-jackets' ? 'A growing directory of documented recipients. Pins show approximate locations; all profiles are in the directory.' : 'Pins show approximate locations. Profiles without confirmed locations are in the directory.'}</p>
                  <button type="button" className="mt-1 font-semibold underline underline-offset-2" onClick={() => handleDesignChange('list')}>Open directory</button>
                </div>
              )}

              {!isListView && !isIconView && globeReady && loading && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
                  <div
                    className="flex items-center gap-3 rounded-full px-4 py-2 text-sm font-semibold"
                    style={{
                      color: globeLoadingText,
                      background: globeLoadingBg,
                      border: `1px solid ${globeLoadingBorder}`,
                      backdropFilter: 'blur(14px)',
                      WebkitBackdropFilter: 'blur(14px)',
                    }}
                  >
                    {renderLoadingSpinner(18)}
                    Loading people...
                  </div>
                </div>
              )}

              {!isExperimentalView && !showMappedCount && <div
                className={`${isListView || isIconView ? 'hidden' : ''} absolute top-4 left-4 z-20 pointer-events-none`}
                style={{
                  background: darkMode ? 'rgba(8, 16, 24, 0.78)' : 'rgba(255, 255, 255, 0.86)',
                  border: `1px solid ${darkMode ? 'rgba(62, 95, 123, 0.4)' : 'rgba(160, 187, 212, 0.72)'}`,
                  borderRadius: '12px',
                  padding: '10px 14px',
                  backdropFilter: 'blur(14px)',
                  WebkitBackdropFilter: 'blur(14px)',
                  minWidth: '110px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginBottom: '6px' }}>
                  <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '10px', height: '10px', flexShrink: 0 }}>
                    <span style={{
                      position: 'absolute',
                      width: '10px', height: '10px',
                      borderRadius: '50%',
                      backgroundColor: CATEGORY_COLORS[activeCategory] ?? '#FF9900',
                      animation: 'live-ring 2s ease-out infinite',
                      transition: 'background-color 280ms ease',
                    }} />
                    <span style={{
                      width: '8px', height: '8px',
                      borderRadius: '50%',
                      backgroundColor: CATEGORY_COLORS[activeCategory] ?? '#FF9900',
                      display: 'block',
                      position: 'relative',
                      transition: 'background-color 280ms ease',
                    }} />
                  </span>
                  <span style={{ color: darkMode ? '#A7BDCF' : '#537190', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                    {CATEGORY_LABELS[activeCategory] ?? activeCategory}
                  </span>
                </div>

                {loading ? (
                  <div style={{ width: '3.5rem', height: '1.8rem', borderRadius: '4px', background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)' }} />
                ) : (
                  <div
                    key={hudCount}
                    style={{
                      color: darkMode ? '#FFFFFF' : '#0F1923',
                      fontSize: '1.55rem',
                      fontWeight: 900,
                      letterSpacing: '-0.02em',
                      lineHeight: 1,
                      animation: 'count-pop 0.35s ease both',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {error ? '—' : hudCount.toLocaleString()}
                  </div>
                )}

                <div style={{ color: darkMode ? '#536475' : '#7a9ab8', fontSize: '0.68rem', marginTop: '3px', fontWeight: 500 }}>
                  {error ? 'Count unavailable' : hudSubLabel}
                </div>
              </div>}

              <div className="mobile-globe-controls absolute bottom-5 left-1/2 z-20 -translate-x-1/2">
                <div className="flex items-stretch gap-3">
                  {!countrySpotlight && !isExperimentalView && (
                    <>
                      <div
                        className="grid items-center rounded-full p-1"
                        style={{
                          position: 'relative',
                          '--design-count': availableGlobeDesigns.length,
                          gridTemplateColumns: `repeat(${availableGlobeDesigns.length}, minmax(64px, 1fr))`,
                          background: viewControlBg,
                          border: `1px solid ${viewControlBorder}`,
                          boxShadow: viewControlShadow,
                          backdropFilter: 'blur(14px)',
                          WebkitBackdropFilter: 'blur(14px)',
                        }}
                        aria-label="Globe design switcher"
                        role="group"
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            left: '4px',
                            top: '4px',
                            bottom: '4px',
                            width: `calc((100% - 8px) / ${availableGlobeDesigns.length})`,
                            borderRadius: '999px',
                            background: '#0B111B',
                            boxShadow: 'inset 0 0 0 1px #FF9900, 0 5px 16px rgba(3, 12, 21, 0.38)',
                            transform: `translate3d(${Math.max(0, availableGlobeDesigns.indexOf(globeDesign)) * 100}%, 0, 0)`,
                            transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                            willChange: 'transform',
                            pointerEvents: 'none',
                          }}
                        />
                        {availableGlobeDesigns.map((design) => (
                          <button
                            key={design}
                            type="button"
                            onClick={() => handleDesignChange(design)}
                            className="rounded-full px-3 py-1 text-xs font-semibold active:scale-[0.97]"
                            style={designButtonStyles(design)}
                            aria-pressed={globeDesign === design}
                          >
                            {designButtonLabel(design)}
                          </button>
                        ))}
                      </div>

                      <div
                            className={`${isListView || isIconView || isGeoLibreView ? 'hidden' : 'flex'} items-center rounded-full p-1`}
                        style={{
                          background: viewControlBg,
                          border: `1px solid ${viewControlBorder}`,
                          boxShadow: viewControlShadow,
                          backdropFilter: 'blur(14px)',
                          WebkitBackdropFilter: 'blur(14px)',
                        }}
                        aria-label="Zoom controls"
                      >
                        <button
                          type="button"
                          onClick={() => triggerZoom('out')}
                          className="map-zoom-button rounded-full px-3 py-1 text-sm font-semibold"
                          style={{
                            color: viewControlText,
                            minWidth: '44px',
                            minHeight: '44px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            touchAction: 'manipulation',
                          }}
                          aria-label="Zoom out"
                          title="Zoom out"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerZoom('in')}
                          className="map-zoom-button rounded-full px-3 py-1 text-sm font-semibold"
                          style={{
                            color: viewControlText,
                            minWidth: '44px',
                            minHeight: '44px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            touchAction: 'manipulation',
                          }}
                          aria-label="Zoom in"
                          title="Zoom in"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleNearMe}
                        onMouseEnter={() => setNearMeHover(true)}
                        onMouseLeave={() => setNearMeHover(false)}
                      className={`${isListView || isIconView || isGeoLibreView ? 'hidden' : ''} rounded-full px-4 py-1 text-xs font-semibold`}
                        style={{
                          backgroundColor: nearMeLoading ? '#182735' : nearMeHover ? '#182B3A' : viewControlBg,
                          color: nearMeLoading ? '#6F8291' : nearMeHover ? '#FFD54A' : viewControlText,
                          minHeight: '44px',
                          border: `1px solid ${nearMeHover && !nearMeLoading ? '#FF9900' : viewControlBorder}`,
                          boxShadow: viewControlShadow,
                          transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
                          cursor: nearMeLoading ? 'wait' : 'pointer',
                          touchAction: 'manipulation',
                          whiteSpace: 'nowrap',
                        }}
                        aria-label="Near me"
                        title="Find AWS community near your location"
                      >
                        {nearMeLoading ? 'Locating...' : 'Near Me'}
                      </button>

                      {NEW_ARRIVAL_CATEGORIES.has(activeCategory) && (newMemberCount > 0 || newOnly) ? (
                        <button
                          type="button"
                          onClick={handleNewOnlyToggle}
                          className="new-arrivals-toggle rounded-full px-4 py-1 text-xs font-semibold"
                          style={{
                            backgroundColor: newOnly ? '#FF9900' : viewControlBg,
                            color: newOnly ? '#0F1923' : viewControlText,
                            minHeight: '44px',
                            border: `1px solid ${newOnly ? '#FF9900' : viewControlBorder}`,
                            boxShadow: viewControlShadow,
                            transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.15s ease',
                            cursor: 'pointer',
                            touchAction: 'manipulation',
                            whiteSpace: 'nowrap',
                          }}
                          aria-label={`${newOnly ? 'Show all' : 'Show new'} ${NEW_ARRIVAL_LABELS[activeCategory]}`}
                          aria-pressed={newOnly}
                        >
                          <SparkleIcon size={14} weight="fill" aria-hidden="true" />
                          <span>{newOnly ? 'Show All' : `New ${newMemberCount}`}</span>
                        </button>
                      ) : null}
                    </>
                  )}

                  {activeCategory === 'cloud-clubs' && (
                    <LoadablePanel fallback={
                      <button type="button" className="min-h-11 px-2 text-xs underline" style={{ color: viewControlText }}
                        onClick={() => window.location.reload()}>Reload for 3D countries</button>
                    }>
                      <Country3DControl
                        activeCountry={countrySpotlight?.country ?? null}
                        countries={country3dCountries}
                        countryCounts={countryCounts}
                        darkMode={darkMode}
                        onExit={() => handleCountrySpotlight(countrySpotlight?.country)}
                        onOpenCountry={handleCountrySpotlight}
                      />
                    </LoadablePanel>
                  )}
                </div>
              </div>

              {!isListView && isEmpty && (
                <div
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
                  style={{ color: '#8B9BAA' }}
                >
                  <span style={{ fontSize: '2.5rem' }}>🌐</span>
                  <p className="mt-3 max-w-sm px-5 text-center text-sm">{directoryMembers.length
                    ? activeCategory === 'builder-events' ? 'These events have no physical map location.' : 'These results have no mapped location.'
                    : searchQuery ? `No results for “${searchQuery}”.` : newOnly ? 'No new arrivals in this category.' : 'No results for the selected filters.'}</p>
                  {directoryMembers.length > 0 && (
                    <button type="button" className="pointer-events-auto mt-2 text-sm font-semibold underline" onClick={() => handleDesignChange('list')}>Open directory</button>
                  )}
                </div>
              )}

              {newOnly && !isListView && !isIconView ? (
                newArrivalsOpen ? (
                  <LoadablePanel label="new arrivals" onClose={() => setNewArrivalsOpen(false)}>
                    <NewArrivalsPanel
                      category={activeCategory}
                      members={newArrivals}
                      loading={loading}
                      darkMode={darkMode}
                      onClose={() => setNewArrivalsOpen(false)}
                      onLocate={handleLocateNewArrival}
                      onSelect={handleMarkerClick}
                    />
                  </LoadablePanel>
                ) : (
                  <button
                    type="button"
                    className="new-arrivals-reopen new-arrivals-toggle"
                    onClick={() => setNewArrivalsOpen(true)}
                    aria-label="Show new arrivals list"
                    style={{ background: viewControlBg, color: viewControlText, borderColor: viewControlBorder, boxShadow: viewControlShadow }}
                  >
                    <SparkleIcon size={16} weight="fill" aria-hidden="true" />
                    Show new arrivals list
                  </button>
                )
              ) : null}
            </>
          )}

          </LoadErrorBoundary>
        </div>

        {!isInsightsView && !isWorkshopsView && !isScrapbookView && !isNewsView && !isKiroView && !isAwsAmbassadorView && selectedMember && (
          <LoadablePanel label="profile details" onClose={handleClose}>
            {activeCategory === 'cloud-clubs' || (isCommunityBuilderView && (Array.isArray(selectedMember) ? selectedMember[0] : selectedMember)?.clusterOnly) ? (
              <SummaryProfileCard category={activeCategory} member={selectedMember} onClose={handleClose} darkMode={darkMode} />
            ) : <ProfileCard member={selectedMember} onClose={handleClose} darkMode={darkMode} />}
          </LoadablePanel>
        )}

        {nearMeError && !isScrapbookView && (
          <div
            className="absolute bottom-24 left-1/2 z-30 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-2xl px-4 py-2 text-xs font-semibold"
            style={{
              background: 'rgba(191, 8, 22, 0.92)',
              color: '#FFFFFF',
              boxShadow: '0 10px 22px rgba(0, 0, 0, 0.28)',
            }}
          >
            <span role="status">{nearMeError}</span>
            <button type="button" aria-label="Dismiss location error" className="px-2 text-lg" onClick={cancelLocationRequest}>×</button>
          </div>
        )}
      </div>
    </div>}

    {showRecap && (
      <LoadablePanel label="the 2026 recap" onClose={closeRecap} closeLabel="Close recap"
        pending={<LoadingState message="Opening the 2026 recap..." />}>
        <Recap2026 key={showRecap} initialCountry={showRecap.split('/')[1]} onClose={closeRecap} />
      </LoadablePanel>
    )}
    {showSplash && (
      <LoadablePanel label="the introduction" onClose={handleSplashStart} closeLabel="Enter the globe"
        pending={<LoadingState message="Opening AWS Community World..." />}>
        <SplashScreen
          onRecap={openRecap}
          onStart={handleSplashStart}
          exiting={splashExiting}
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
        />
      </LoadablePanel>
    )}
    </div>
  );
}
