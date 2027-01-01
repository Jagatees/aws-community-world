import { useEffect, useMemo, useRef, useState } from 'react';
import { MapboxBorders, MapLayerCanvas, MapLayerControls } from './MapLayers';
import { getMemberCountry } from '../utils/memberMarkers';
import { getMapboxPortraitSeparation, getPortraitGroupCount, PORTRAIT_GROUP_CATEGORIES } from '../utils/portraitGroupMarker';
import { useGlobeFocus, useGlobeZoom } from '../hooks/useGlobeControls';
import { clusterMembersByCoordinates } from '../utils/mapCoordinates';
import { zoomToMapCluster } from '../utils/mapClusters';
import { useScreenMapClusters } from '../hooks/useScreenMapClusters';
import { markerInViewport } from '../utils/screenMapClusters';
import { markerClickSelection } from '../utils/markerSelection';
import { LOAD_TIMEOUT_MS } from '../utils/loadErrors';
import { getMapMarkerPosition, hasMapMarkerTransitions, reconcileMapMarkers } from '../utils/mapMarkerTransitions';
import { CATEGORY_COLORS } from '../utils/categoryMeta';
import { createClusterMarkerElement, createCountrySpotlightElement, formatLiveCountdown, getHeatColor } from '../utils/clusterMarkerDom';

const TOKEN = import.meta.env.VITE_MAP_BOX ?? '';
const MAPBOX_STYLE_URL = 'mapbox://styles/mapbox/satellite-streets-v12';
const MAPBOX_3D_STYLE_URL = 'mapbox://styles/mapbox/streets-v12';
const GEOLIBRE_STYLE_URLS = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
};
const GEOLIBRE_SATELLITE_SOURCE_ID = 'aws-geolibre-satellite-source';
const GEOLIBRE_SATELLITE_LAYER_ID = 'aws-geolibre-satellite-layer';
const GEOLIBRE_SATELLITE_TILES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg';
const HORIZON_CUTOFF = Math.cos((96 * Math.PI) / 180);

function toVector(lat, lng) {
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return { x: cosLat * Math.cos(lngRad), y: Math.sin(latRad), z: cosLat * Math.sin(lngRad) };
}

async function loadMapEngine(geoLibreMode) {
  if (geoLibreMode) {
    const [engine] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]);
    return engine;
  }
  const [{ default: mapboxgl }] = await Promise.all([import('mapbox-gl'), import('mapbox-gl/dist/mapbox-gl.css')]);
  mapboxgl.accessToken = TOKEN;
  return mapboxgl;
}

function applyMapbox3dTreatment(map) {
  try {
    map.setFog({
      color: 'rgb(186, 210, 235)', 'high-color': 'rgb(120, 168, 214)',
      'horizon-blend': 0.08, 'space-color': 'rgb(7, 16, 25)', 'star-intensity': 0.18,
    });
  } catch { /* Fog is optional */ }
  try {
    if (!map.getLayer('aws-community-3d-buildings') && map.getSource('composite')) {
      map.addLayer({
        id: 'aws-community-3d-buildings', source: 'composite', 'source-layer': 'building',
        filter: ['==', ['get', 'extrude'], 'true'], type: 'fill-extrusion', minzoom: 10,
        paint: {
          'fill-extrusion-color': '#B7C7D8',
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 10, 0, 14, ['get', 'height']],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 10, 0, 14, ['get', 'min_height']],
          'fill-extrusion-opacity': 0.58,
        },
      });
    }
  } catch { /* Building extrusions optional */ }
}

function applyGeoLibreTreatment(map, darkMode) {
  try { map.setProjection({ type: 'globe' }); } catch { /* noop */ }
  try {
    map.setSky({
      'sky-color': darkMode ? '#071019' : '#DCEEFF',
      'horizon-color': darkMode ? '#4F7897' : '#FFFFFF',
      'fog-color': darkMode ? '#183148' : '#DCEEFF',
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.72, 5, 0.72, 7, 0],
    });
    map.setLight({ anchor: 'map', color: '#FFFFFF', intensity: darkMode ? 0.9 : 0.72, position: [1.5, 90, 80] });
  } catch { /* noop */ }

  try {
    if (!map.getSource(GEOLIBRE_SATELLITE_SOURCE_ID)) {
      map.addSource(GEOLIBRE_SATELLITE_SOURCE_ID, {
        type: 'raster', tiles: [GEOLIBRE_SATELLITE_TILES], tileSize: 256, minzoom: 0, maxzoom: 14,
        attribution: 'Sentinel-2 cloudless imagery © EOX IT Services GmbH · modified Copernicus Sentinel data 2020',
      });
    }
    if (!map.getLayer(GEOLIBRE_SATELLITE_LAYER_ID)) {
      const firstLabel = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
      const before = map.getLayer('boundary_country_outline') ? 'boundary_country_outline' : firstLabel;
      map.addLayer({
        id: GEOLIBRE_SATELLITE_LAYER_ID, type: 'raster', source: GEOLIBRE_SATELLITE_SOURCE_ID,
        paint: {
          'raster-opacity': darkMode ? 0.88 : 0.98, 'raster-brightness-min': darkMode ? 0.02 : 0.08,
          'raster-brightness-max': darkMode ? 0.78 : 1, 'raster-contrast': darkMode ? 0.14 : 0.06,
          'raster-saturation': darkMode ? -0.08 : 0.04, 'raster-fade-duration': 0, 'raster-resampling': 'linear',
        },
      }, before);
    }
  } catch { /* fallback to vector */ }

  if (!darkMode) return;
  ['landcover', 'park_national_park', 'park_nature_reserve', 'landuse'].forEach((id) => {
    if (map.getLayer(id)) map.setPaintProperty(id, 'fill-color', '#253746');
  });
  if (map.getLayer('background')) map.setPaintProperty('background', 'background-color', '#253746');
  if (map.getLayer('water')) map.setPaintProperty('water', 'fill-color', '#071B2A');
  if (map.getLayer('boundary_country_outline')) {
    map.setPaintProperty('boundary_country_outline', 'line-color', 'rgba(170, 203, 226, 0.78)');
    map.setPaintProperty('boundary_country_outline', 'line-width', 1.15);
  }
  if (map.getLayer('boundary_country_inner')) {
    map.setPaintProperty('boundary_country_inner', 'line-color', 'rgba(128, 167, 196, 0.68)');
  }
}

export default function MapboxGlobeScene({
  category,
  members,
  onMarkerClick,
  onRendererError,
  darkMode,
  flyToTarget,
  zoomCommand,
  heatmapEnabled = false,
  countrySpotlight = null,
  variant = 'mapbox',
}) {
  const containerRef = useRef(null);
  const overlayRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const onMarkerClickRef = useRef(onMarkerClick);
  const countrySpotlightRef = useRef([]);
  const [mapInstance, setMapInstance] = useState(null);

  const [layer, setLayer] = useState(null);
  const flatMode = variant === 'flat';
  const geoLibreMode = variant === 'geolibre';
  const globeMode = !flatMode;
  const countrySpotlightActive = !geoLibreMode && !flatMode && category === 'cloud-clubs' && Boolean(countrySpotlight?.nonce);
  const mapEnabled = geoLibreMode || Boolean(TOKEN);

  const spotlightLng = countrySpotlight?.center?.lng;
  const spotlightLat = countrySpotlight?.center?.lat;
  const spotlightZoom = countrySpotlight?.zoom;
  const spotlightPitch = countrySpotlight?.pitch;
  const spotlightBearing = countrySpotlight?.bearing;

  const mapOptions = useMemo(() => (
    flatMode
      ? { style: MAPBOX_STYLE_URL, projection: 'equirectangular', renderWorldCopies: true, center: [0, 20], zoom: 1.05, pitch: 0, bearing: 0 }
      : {
          style: geoLibreMode ? GEOLIBRE_STYLE_URLS[darkMode ? 'dark' : 'light'] : countrySpotlightActive ? MAPBOX_3D_STYLE_URL : MAPBOX_STYLE_URL,
          ...(!geoLibreMode ? { projection: countrySpotlightActive ? 'mercator' : 'globe' } : {}),
          center: countrySpotlightActive ? [spotlightLng, spotlightLat] : [0, 18],
          zoom: countrySpotlightActive ? spotlightZoom : 0.98,
          pitch: countrySpotlightActive ? spotlightPitch : 0,
          bearing: countrySpotlightActive ? spotlightBearing : 0,
        }
  ), [flatMode, geoLibreMode, darkMode, countrySpotlightActive, spotlightLng, spotlightLat, spotlightZoom, spotlightPitch, spotlightBearing]);

  useEffect(() => { onMarkerClickRef.current = onMarkerClick; }, [onMarkerClick]);

  const sourceLocations = useMemo(() => clusterMembersByCoordinates(members), [members]);

  useEffect(() => {
    if (!containerRef.current || !mapEnabled) return undefined;
    let cancelled = false;
    let map = null;
    let resizeObserver = null;
    let raf1 = 0;
    let raf2 = 0;
    let timer = 0;
    let styleReady = false;

    const fail = error => {
      if (cancelled) return;
      cancelled = true;
      window.clearTimeout(styleTimeout);
      onRendererError?.(error);
    };
    const styleTimeout = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    const onStyleLoad = () => {
      if (cancelled) return;
      window.clearTimeout(styleTimeout);
      styleReady = true;
      if (flatMode) return;
      if (geoLibreMode) applyGeoLibreTreatment(map, darkMode);
      else applyMapbox3dTreatment(map);
    };
    const onMapError = event => {
      if (!styleReady && !event?.sourceId && !event?.tile) fail();
    };
    loadMapEngine(geoLibreMode).then((MapEngine) => {
      if (cancelled || !containerRef.current) return;
      map = new MapEngine.Map({ container: containerRef.current, ...mapOptions, attributionControl: false });
      mapRef.current = map;
      setMapInstance(map);

      // A rejected style/token leaves the canvas empty. Individual tile or
      // icon errors after initialization are recoverable by the map engine.
      map.on('style.load', onStyleLoad);
      map.on('error', onMapError);

      if (countrySpotlightActive) {
        map.dragRotate.enable();
        map.touchZoomRotate.enableRotation();
      } else {
        map.dragRotate.disable();
        map.touchZoomRotate.disableRotation();
      }
      const runResize = () => { map?.resize(); map?.triggerRepaint(); };
      raf1 = window.requestAnimationFrame(() => { runResize(); raf2 = window.requestAnimationFrame(runResize); });
      timer = window.setTimeout(runResize, 120);
      resizeObserver = new ResizeObserver(runResize);
      resizeObserver.observe(containerRef.current);
    }).catch(fail);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
      window.clearTimeout(styleTimeout);
      resizeObserver?.disconnect();
      markersRef.current.forEach(({ element }) => element?.remove());
      countrySpotlightRef.current.forEach(({ element }) => element?.remove());
      markersRef.current = [];
      countrySpotlightRef.current = [];
      map?.off('style.load', onStyleLoad);
      map?.off('error', onMapError);
      map?.remove();
      mapRef.current = null;
      setMapInstance(null);
    };
  }, [mapOptions, countrySpotlightActive, darkMode, flatMode, geoLibreMode, mapEnabled, onRendererError]);

  const clusters = useScreenMapClusters(mapRef, mapInstance, sourceLocations, category, globeMode && !countrySpotlightActive);
  const markerStyle = useMemo(
    () => ({ category, darkMode, heatmapEnabled, mapInstance, countrySpotlightActive, spotlightCountry: countrySpotlight?.country }),
    [category, darkMode, heatmapEnabled, mapInstance, countrySpotlightActive, countrySpotlight?.country]
  );

  useEffect(() => {
    if (!mapInstance) return undefined;
    let raf2 = 0;
    const resize = () => { mapInstance.resize(); mapInstance.triggerRepaint(); };
    const raf1 = window.requestAnimationFrame(() => { resize(); raf2 = window.requestAnimationFrame(resize); });
    return () => { window.cancelAnimationFrame(raf1); window.cancelAnimationFrame(raf2); };
  }, [category, members.length, darkMode, heatmapEnabled, mapInstance]);

  useEffect(() => {
    if (!overlayRef.current) return;
    const animate = markersRef.current[0]?.styleKey === markerStyle
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nextMarkers = clusters.map((cluster) => {
      const isPast = category === 'community-days' && cluster.members.every((m) => m.eventStatus === 'past');
      const color = isPast ? '#D22C2C' : heatmapEnabled ? getHeatColor(cluster.members.length) : CATEGORY_COLORS[category] ?? '#FF9900';
      const createElement = () => createClusterMarkerElement(cluster, {
        category, color, darkMode, mode: 'map',
        portraitCluster: !flatMode && PORTRAIT_GROUP_CATEGORIES.has(category),
        separation: getMapboxPortraitSeparation(mapRef.current?.getZoom() ?? 1),
        onClick: event => {
          const map = mapRef.current;
          if (!map) return;
          if (cluster.isApproximate) { zoomToMapCluster(map, cluster, event); return; }
          const groupZoomLimit = flatMode ? 2.4 : 2.8;
          const groupCount = getPortraitGroupCount(cluster);
          if (groupCount > 1 && map.getZoom() < groupZoomLimit) {
            const camera = { center: [cluster.lng, cluster.lat], zoom: Math.min(map.getZoom() + (flatMode ? 0.9 : 1.1), 4.2) };
            if (flatMode) map.flyTo({ ...camera, duration: 1150, curve: 1.5 });
            else map.easeTo({ ...camera, duration: 650 });
            return;
          }
          map.flyTo({ center: [cluster.lng, cluster.lat], zoom: Math.max(map.getZoom(), flatMode ? 3.8 : 3.2), duration: flatMode ? 1350 : 850 });
          onMarkerClickRef.current(markerClickSelection(cluster, event));
        },
      });
      return {
        cluster,
        vector: globeMode ? toVector(cluster.lat, cluster.lng) : null,
        hiddenBySpotlight: countrySpotlightActive && cluster.members.some((m) => getMemberCountry(m) === countrySpotlight?.country),
        createElement, element: null, styleKey: markerStyle,
      };
    });
    markersRef.current = reconcileMapMarkers(markersRef.current, nextMarkers, { animate });
    mapRef.current?.triggerRepaint();
  }, [clusters, category, darkMode, heatmapEnabled, flatMode, globeMode, countrySpotlightActive, countrySpotlight?.country, markerStyle]);

  useEffect(() => {
    if (category !== 'community-days') return undefined;
    const updateCountdowns = () => {
      if (document.hidden) return;
      markersRef.current.forEach(({ element, countdown }) => {
        if (!element?.isConnected || !countdown) return;
        countdown.textContent = formatLiveCountdown(countdown.dataset.countdownAt, countdown.dataset.countdownPrefix, flatMode);
      });
    };
    updateCountdowns();
    const interval = window.setInterval(updateCountdowns, 1000);
    return () => window.clearInterval(interval);
  }, [category, flatMode]);

  const spotlightLocations = useMemo(() => clusterMembersByCoordinates(countrySpotlight?.members ?? []), [countrySpotlight?.members]);
  const spotlightClusters = useScreenMapClusters(mapRef, mapInstance, spotlightLocations, 'cloud-clubs');

  useEffect(() => {
    if (!mapInstance || !countrySpotlightActive) return;
    applyMapbox3dTreatment(mapInstance);
    const { center, zoom, pitch, bearing } = mapOptions;
    mapInstance.flyTo({ center, zoom, pitch, bearing, duration: 1500 });
  }, [countrySpotlightActive, countrySpotlight?.nonce, mapOptions, mapInstance]);

  useEffect(() => {
    const animate = countrySpotlightRef.current[0]?.styleKey === markerStyle
      && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nextMarkers = countrySpotlightActive
      ? spotlightClusters.map((cluster, index) => ({
          cluster, index, element: null, styleKey: markerStyle,
          heightOffset: cluster.members.length === 1 ? 120 + (index % 3) * 24 : 0,
          createElement: () => {
            const single = cluster.members.length === 1;
            const onClick = event => {
              const map = mapRef.current;
              if (!map) return;
              if (cluster.isApproximate) { zoomToMapCluster(map, cluster, event); return; }
              onMarkerClickRef.current(markerClickSelection(cluster, event));
            };
            const el = single
              ? createCountrySpotlightElement(cluster.members[0], index, darkMode)
              : createClusterMarkerElement(cluster, { category: 'cloud-clubs', color: '#BF0816', darkMode, onClick });
            if (single) el.onclick = (e) => { e.stopPropagation(); onClick(e); };
            return el;
          },
        }))
      : [];
    countrySpotlightRef.current = reconcileMapMarkers(countrySpotlightRef.current, nextMarkers, { animate });
    mapRef.current?.triggerRepaint();
  }, [countrySpotlightActive, spotlightClusters, darkMode, markerStyle]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!mapInstance || !overlay) return undefined;

    let previousCamera = '';
    let previousMarkers = null;
    let previousSpotlights = null;
    let animationFrame = 0;
    const invalidate = () => { previousCamera = ''; };
    const resume = () => { if (!document.hidden) { invalidate(); mapInstance.triggerRepaint(); } };

    const updateTabOrder = (marker, project, width, height) => {
      const onScreen = markerInViewport(project.x, project.y, width, height);
      if (marker.onScreen === onScreen) return;
      marker.onScreen = onScreen;
      marker.element.tabIndex = onScreen ? 0 : -1;
    };

    const updateOverlay = () => {
      if (document.hidden) return;
      const center = mapInstance.getCenter();
      const width = mapInstance.getCanvas().clientWidth;
      const height = mapInstance.getCanvas().clientHeight;
      const zoom = mapInstance.getZoom();
      const camera = `${center.lat}:${center.lng}:${zoom}:${mapInstance.getPitch()}:${mapInstance.getBearing()}:${width}:${height}`;
      if (camera === previousCamera && previousMarkers === markersRef.current && previousSpotlights === countrySpotlightRef.current
        && !hasMapMarkerTransitions(markersRef.current) && !hasMapMarkerTransitions(countrySpotlightRef.current)) return;
      previousCamera = camera;
      previousMarkers = markersRef.current;
      previousSpotlights = countrySpotlightRef.current;
      const centerVec = globeMode ? toVector(center.lat, center.lng) : null;
      const separation = getMapboxPortraitSeparation(zoom).toFixed(3);

      markersRef.current.forEach((marker) => {
        const { cluster, vector: vec } = marker;
        const onFront = flatMode || countrySpotlightActive || (vec.x * centerVec.x) + (vec.y * centerVec.y) + (vec.z * centerVec.z) >= HORIZON_CUTOFF;
        if (marker.hiddenBySpotlight || !onFront) {
          if (marker.transition) getMapMarkerPosition(marker, mapInstance, { x: 0, y: 0 });
          if (marker.element?.isConnected) marker.element.remove();
          return;
        }
        const project = getMapMarkerPosition(marker, mapInstance, mapInstance.project([cluster.lng, cluster.lat]));
        if (marker.disposed) return;
        if (!markerInViewport(project.x, project.y, width, height, 80)) {
          if (marker.element?.isConnected) marker.element.remove();
          return;
        }
        if (!marker.element) {
          marker.element = marker.createElement();
          marker.portrait = marker.element.querySelector('[data-portrait-cluster-marker]');
          marker.countdown = marker.element.querySelector('.community-day-countdown[data-countdown-at]');
        }
        if (marker.portrait && marker.separation !== separation) {
          marker.portrait.style.setProperty('--portrait-separation', separation);
          marker.separation = separation;
        }
        const x = project.x.toFixed(1);
        const y = project.y.toFixed(1);
        updateTabOrder(marker, project, width, height);
        if (marker.x !== x || marker.y !== y) {
          marker.element.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
          marker.element.style.zIndex = String(Math.round(project.y * 1000));
          marker.x = x;
          marker.y = y;
        }
        if (!marker.element.isConnected) overlay.appendChild(marker.element);
      });

      countrySpotlightRef.current.forEach((marker) => {
        const { cluster, heightOffset } = marker;
        const dest = mapInstance.project([cluster.lng, cluster.lat]);
        const project = getMapMarkerPosition(marker, mapInstance, { x: dest.x, y: dest.y - heightOffset });
        if (marker.disposed) return;
        if (!markerInViewport(project.x, project.y, width, height, 120, 180)) {
          marker.element?.remove();
          return;
        }
        if (!marker.element) marker.element = marker.createElement();
        const x = project.x.toFixed(1);
        const y = project.y.toFixed(1);
        updateTabOrder(marker, project, width, height);
        if (marker.x !== x || marker.y !== y) {
          marker.element.style.transform = `translate(-50%, ${cluster.members.length === 1 ? '-100%' : '-50%'}) translate(${x}px, ${y}px)`;
          marker.element.style.zIndex = String(100000 + Math.round(project.y * 1000));
          marker.x = x;
          marker.y = y;
        }
        if (!marker.element.isConnected) overlay.appendChild(marker.element);
      });

      if (markersRef.current.some((m) => m.disposed)) markersRef.current = markersRef.current.filter((m) => !m.disposed);
      if (countrySpotlightRef.current.some((m) => m.disposed)) countrySpotlightRef.current = countrySpotlightRef.current.filter((m) => !m.disposed);
      previousMarkers = markersRef.current;
      previousSpotlights = countrySpotlightRef.current;
      if ((hasMapMarkerTransitions(markersRef.current) || hasMapMarkerTransitions(countrySpotlightRef.current)) && !animationFrame) {
        animationFrame = window.requestAnimationFrame(() => { animationFrame = 0; mapInstance.triggerRepaint(); });
      }
    };

    mapInstance.on('render', updateOverlay);
    mapInstance.on('style.load', invalidate);
    document.addEventListener('visibilitychange', resume);
    updateOverlay();
    return () => {
      window.cancelAnimationFrame(animationFrame);
      mapInstance.off('render', updateOverlay);
      mapInstance.off('style.load', invalidate);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [mapInstance, countrySpotlightActive, flatMode, globeMode]);

  useGlobeFocus(category, flyToTarget, target => {
    mapInstance.flyTo({
      center: target ? [target.lng, target.lat] : mapOptions.center,
      zoom: target ? (flatMode ? 3.8 : 2.8) : mapOptions.zoom,
      duration: flatMode ? 1450 : 900,
    });
  }, mapInstance && !countrySpotlightActive);

  useGlobeZoom(zoomCommand, direction => {
    if (direction === 'in') mapInstance.zoomIn({ duration: 250 });
    else if (direction === 'out') mapInstance.zoomOut({ duration: 250 });
  }, Boolean(mapInstance));

  return (
    <div className={`relative h-full w-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}>
      <div className="aws-globe-pattern" />
      {!mapEnabled ? (
        <div className="relative z-10 flex h-full items-center justify-center p-6">
          <div className={`max-w-md rounded-[24px] px-5 py-4 text-center backdrop-blur-md ${darkMode ? 'border border-[#4c6d8a]/40 bg-[#071019]/82 text-[#DCE7F0]' : 'border border-[#a0bbd4]/72 bg-white/88 text-[#17324B]'}`}>
            Add <code>VITE_MAP_BOX</code> to your local env file to enable the Mapbox world view.
          </div>
        </div>
      ) : (
        <>
          <div ref={containerRef} className="absolute inset-0 z-10 h-full w-full" style={{ touchAction: 'none', overscrollBehavior: 'none' }} />
          {flatMode && <>
            <MapLayerCanvas map={mapInstance} layer={layer} locations={sourceLocations} />
            <MapboxBorders map={mapInstance} />
            <MapLayerControls layer={layer} onChange={setLayer} />
          </>}
          <div hidden={layer === 'Heatmap'} ref={overlayRef} className="pointer-events-none absolute inset-0 z-20" />
        </>
      )}
    </div>
  );
}
