import { useEffect, useLayoutEffect, useRef, useMemo, useState } from 'react';
import { mountDaylight } from '../utils/earthDaylight';
import Globe from 'globe.gl';
import { mountEarthEffects } from '../utils/earthEffects';
import './EarthScene.css';
import { useAutoRotate } from '../hooks/useAutoRotate';
import { getPortraitGroupCount, PORTRAIT_GROUP_CATEGORIES } from '../utils/portraitGroupMarker';
import { globeKeyboardControls, handleGlobeKey, useGlobeFocus, useGlobeZoom } from '../hooks/useGlobeControls';
import { clusterMembersByCoordinates, isValidCoordinate } from '../utils/mapCoordinates';
import { markerInViewport } from '../utils/screenMapClusters';
import { markerClickSelection } from '../utils/markerSelection';
import { createEarthCamera, disposeEarthGlobe, loadEarthTexture } from '../utils/earthGlobe';
import { buildEarthClusterLevels, getEarthClusterLevel, getEarthClusterZoomAltitude } from '../utils/globeClusters';
import { hasGlobeClusterTransitions, reconcileGlobeClusters, sampleGlobeClusters } from '../utils/globeClusterTransitions';
import { CATEGORY_COLORS } from '../utils/categoryMeta';
import { createClusterMarkerElement, formatLiveCountdown } from '../utils/clusterMarkerDom';

const MARKER_ALTITUDE = 0.012;
const OVERVIEW = { lat: 20, lng: 0, altitude: 2.5 };
const MARKER_VIEWPORT_PADDING = 96;
// Keep the camera above the marker shell and the overview large enough to use.
const MIN_CAMERA_DISTANCE_FACTOR = 1.12;
const MAX_CAMERA_DISTANCE_FACTOR = 5.5;
const CLASSIC_ZOOM_SPEED = 0.65;
const CLASSIC_DAMPING_FACTOR = 0.14;
const SEPARATION_START_ALT = 2.05;
const SEPARATION_END_ALT = 1.2;

const getSeparation = (alt) => Math.min(Math.max((SEPARATION_START_ALT - alt) / (SEPARATION_START_ALT - SEPARATION_END_ALT), 0), 1);
const motionDuration = (ms) => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms);

export default function ClassicGlobeScene({ category, members, onMarkerClick, cardOpen, darkMode, flyToTarget, zoomCommand, onRendererError }) {
  const containerRef = useRef(null);
  const entranceRef = useRef(0);
  const categoryEntranceRef = useRef(0);
  const previousCategoryRef = useRef(category);
  const pendingSwapRef = useRef(false);
  const globeRef = useRef(null);
  const cameraRef = useRef(null);
  const onMarkerClickRef = useRef(onMarkerClick);
  const displayedClustersRef = useRef([]);
  const syncVisibleMarkersRef = useRef(() => {});
  const clusterScopeRef = useRef(null);
  const [clusterLevel, setClusterLevel] = useState(0);
  const { startLoop, stopLoop, onPointerEvent, onInteractionStart, onInteractionEnd, pause, resume } = useAutoRotate(globeRef);

  const clusterLevels = useMemo(() => {
    const levels = category === 'community-days' ? [clusterMembersByCoordinates(members)] : buildEarthClusterLevels(members);
    return levels.map((level, detailLevel) => level.map((cluster) => ({
      ...cluster,
      detailLevel,
      compactOverview: category !== 'community-days' && members.length > 128 && detailLevel < 4,
      ...(PORTRAIT_GROUP_CATEGORIES.has(category)
        ? { heroClusterId: `${category}-${cluster.lat.toFixed(3)}-${cluster.lng.toFixed(3)}-${getPortraitGroupCount(cluster)}` }
        : {}),
    })));
  }, [members, category]);

  const currentClusters = clusterLevels[clusterLevel] ?? clusterLevels[0];
  const clusterScope = useMemo(
    () => ({ clusterLevels, darkMode }),
    [clusterLevels, darkMode]
  );

  useEffect(() => { onMarkerClickRef.current = onMarkerClick; }, [onMarkerClick]);
  const keepStill = cardOpen || isValidCoordinate(flyToTarget);
  useEffect(() => {
    if (keepStill || containerRef.current?.contains(document.activeElement)) pause();
    else resume();
  }, [keepStill, pause, resume]);

  useLayoutEffect(() => {
    if (!containerRef.current) return undefined;
    const container = containerRef.current;
    container.style.touchAction = 'none';
    container.style.overscrollBehavior = 'none';
    container.style.setProperty('--portrait-separation', '0');

    entranceRef.current = performance.now();
    const globe = new Globe(container, { animateIn: false });
    globe
      .width(Math.max(1, container.clientWidth))
      .height(Math.max(1, container.clientHeight))
      .backgroundColor('rgba(0,0,0,0)')
      .showAtmosphere(true)
      .atmosphereColor('#369aff')
      .atmosphereAltitude(0.21)
      .showGraticules(false)
      .enablePointerInteraction(false)
      .pointOfView(OVERVIEW);
    const requestRender = () => cameraRef.current?.requestRender();
    const releaseTexture = loadEarthTexture(globe, onRendererError, requestRender);
    const releaseDaylight = mountDaylight(globe, requestRender);
    const credit = document.createElement('a');
    credit.className = 'earth-credits';
    credit.href = '/textures/credits.txt';
    credit.textContent = 'Textures ? Solar System Scope';
    credit.target = '_blank';
    credit.rel = 'noreferrer';
    container.append(credit);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, window.matchMedia('(max-width: 767px)').matches ? 1.25 : 1.5);
    globe.renderer().setPixelRatio(pixelRatio);
    globe.postProcessingComposer().setPixelRatio(pixelRatio);

    const controls = globe.controls();
    if (controls) {
      controls.minDistance = globe.getGlobeRadius() * MIN_CAMERA_DISTANCE_FACTOR;
      controls.maxDistance = globe.getGlobeRadius() * MAX_CAMERA_DISTANCE_FACTOR;
      controls.zoomSpeed = CLASSIC_ZOOM_SPEED;
      controls.enableDamping = true;
      controls.dampingFactor = CLASSIC_DAMPING_FACTOR;
      controls.zoomToCursor = false;
    }

    globeRef.current = globe;
    cameraRef.current = createEarthCamera(globe, { sleepWhenStill: true });
    controls?.addEventListener('start', onInteractionStart);
    controls?.addEventListener('end', onInteractionEnd);
    startLoop();

    const overlayFrame = requestAnimationFrame(() => {
      const canvas = container.querySelector('canvas');
      if (canvas) { canvas.style.touchAction = 'none'; canvas.style.overscrollBehavior = 'none'; }
      container.querySelectorAll('div[style*="pointer-events: none"]').forEach((layer) => { layer.style.zIndex = '1'; });
    });

    const resizeObserver = new ResizeObserver(() => {
      if (globeRef.current && containerRef.current) {
        globeRef.current.width(Math.max(1, container.clientWidth)).height(Math.max(1, container.clientHeight));
        requestRender();
        syncVisibleMarkersRef.current();
      }
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(overlayFrame);
      resizeObserver.disconnect();
      stopLoop();
      controls?.removeEventListener('start', onInteractionStart);
      controls?.removeEventListener('end', onInteractionEnd);
      cameraRef.current.destroy();
      cameraRef.current = null;
      releaseDaylight();
      releaseTexture();
      disposeEarthGlobe(globe);
      container.replaceChildren();
      globeRef.current = null;
    };
  }, [onInteractionStart, onInteractionEnd, onRendererError, startLoop, stopLoop]);

  useLayoutEffect(() => {
    const globe = globeRef.current;
    const controls = globe?.controls();
    if (!controls) return undefined;
    let previousLevel;
    let previousSeparation;
    const onControlChange = () => {
      const altitude = globe.pointOfView().altitude;
      const nextLevel = getEarthClusterLevel(altitude, previousLevel);
      if (nextLevel !== previousLevel) { previousLevel = nextLevel; setClusterLevel(nextLevel); }
      if (PORTRAIT_GROUP_CATEGORIES.has(category)) {
        const sep = getSeparation(altitude).toFixed(3);
        if (sep !== previousSeparation) {
          previousSeparation = sep;
          containerRef.current?.style.setProperty('--portrait-separation', sep);
        }
      }
    };
    controls.addEventListener('change', onControlChange);
    const frame = requestAnimationFrame(onControlChange);
    return () => { cancelAnimationFrame(frame); controls.removeEventListener('change', onControlChange); };
  }, [category]);

  useLayoutEffect(() => {
    if (previousCategoryRef.current !== category) {
      previousCategoryRef.current = category;
      if (members.length > 0) {
        categoryEntranceRef.current = performance.now();
        pendingSwapRef.current = false;
      } else {
        pendingSwapRef.current = true;
      }
    } else if (pendingSwapRef.current && members.length > 0) {
      categoryEntranceRef.current = performance.now();
      pendingSwapRef.current = false;
    }
  }, [category, members.length]);

  useLayoutEffect(() => {
    if (!globeRef.current) return undefined;
    return mountEarthEffects(globeRef.current, clusterLevels[0], entranceRef.current);
  }, [clusterLevels, onRendererError]);

  useGlobeFocus(category, flyToTarget, target => {
    cameraRef.current?.flyTo(target ? { ...target, altitude: 1.5 } : OVERVIEW, target ? 900 : 500);
    onPointerEvent();
  });

  function zoom(direction) {
    if (!globeRef.current) return;
    const controls = globeRef.current.controls();
    if (!controls) return;
    cameraRef.current?.cancel();
    if (direction === 'in') controls.dollyOut?.(1.25);
    else if (direction === 'out') controls.dollyIn?.(1.25);
    controls.update?.();
    onPointerEvent();
  }
  useGlobeZoom(zoomCommand, zoom);

  function pan(east, north) {
    const { lat, lng, altitude } = globeRef.current.pointOfView();
    const step = Math.min(15, 8 * altitude);
    cameraRef.current.flyTo({
      lat: Math.max(-89.9, Math.min(89.9, lat + north * step)),
      lng: lng + east * step,
      altitude,
    }, 0);
    onPointerEvent();
  }

  useLayoutEffect(() => {
    if (!globeRef.current || !containerRef.current) return undefined;
    const globe = globeRef.current;
    const container = containerRef.current;
    const controls = globe.controls();
    const color = CATEGORY_COLORS[category] ?? '#FF9900';
    const markerElements = new WeakMap();
    const markerPositions = new WeakMap();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visibleClusters = [];
    let highlighted = null;
    const constellation = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    constellation.classList.add('earth-constellation');
    constellation.setAttribute('aria-hidden', 'true');
    constellation.style.display = 'none';
    container.append(constellation);
    const links = Array.from({ length: 4 }, () => {
      const line = document.createElementNS(constellation.namespaceURI, 'line');
      constellation.append(line);
      return line;
    });
    const highlight = point => {
      highlighted = point;
      onPointerEvent();
      scheduleVisibleMarkers();
    };
    function drawLinks(points) {
      if (!highlighted || !points.includes(highlighted) || highlighted.exiting) {
        highlighted = null;
        constellation.style.display = 'none';
        return;
      }
      const start = markerPositions.get(highlighted);
      // All marker vectors have the same radius. A larger dot product
      // means a shorter great-circle distance.
      const nearby = points.filter(p => p !== highlighted && !p.exiting && markerPositions.get(p).onScreen)
        .map(p => markerPositions.get(p))
        .sort((a, b) => start.position.x * (b.position.x - a.position.x)
          + start.position.y * (b.position.y - a.position.y) + start.position.z * (b.position.z - a.position.z));
      constellation.style.display = 'block';
      links.forEach((link, index) => {
        const end = nearby[index];
        link.style.display = end ? 'block' : 'none';
        if (!end) return;
        link.setAttribute('x1', start.x);
        link.setAttribute('y1', start.y);
        link.setAttribute('x2', end.x);
        link.setAttribute('y2', end.y);
      });
    }
    let visibilityFrame = null;
    let accessibilityPending = false;

    const setMarkerAccessibility = (point, el, blocked) => {
      el.inert = blocked;
      el.tabIndex = markerPositions.get(point)?.onScreen ? 0 : -1;
      el.style.pointerEvents = blocked ? 'none' : 'auto';
      if (blocked) el.setAttribute('aria-hidden', 'true');
      else el.removeAttribute('aria-hidden');
      if (point.exiting) el.dataset.clusterExiting = 'true';
      else delete el.dataset.clusterExiting;
      if (point.exiting && blocked && reducedMotion.matches) el.style.opacity = '0';
    };

    const commitMarkerAccessibility = () => {
      if (!accessibilityPending) return;
      const active = visibleClusters.filter((p) => !p.exiting);
      if (active.some((p) => !markerElements.get(p)?.isConnected)) return;
      visibleClusters.forEach((p) => {
        const el = markerElements.get(p);
        if (el) setMarkerAccessibility(p, el, p.exiting);
      });
      accessibilityPending = false;
      scheduleVisibleMarkers();
    };

    const markerObserver = new MutationObserver(commitMarkerAccessibility);
    markerObserver.observe(container, { childList: true, subtree: true });

    const forwardWheel = (e) => {
      const target = container.querySelector('canvas');
      if (target) {
        target.dispatchEvent(new WheelEvent('wheel', {
          deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode,
          clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true,
        }));
      }
    };

    globe
      .pointsData([])
      .htmlElementsData([])
      .htmlLat((p) => p.lat)
      .htmlLng((p) => p.lng)
      .htmlAltitude(() => MARKER_ALTITUDE)
      .htmlTransitionDuration(0)
      .htmlElement((point) => {
        if (markerElements.has(point)) return markerElements.get(point);
        const el = createClusterMarkerElement(point.cluster, {
          category, color, darkMode, mode: 'globe',
          portraitCluster: PORTRAIT_GROUP_CATEGORIES.has(category),
          compactOverview: point.cluster.compactOverview,
          onWheel: forwardWheel,
          onClick: event => {
            if (point.exiting) return;
            const cluster = point.cluster;
            if (cluster.isApproximate) {
              if (!event.detail) container.focus({ preventScroll: true });
              cameraRef.current?.flyTo({ lat: cluster.lat, lng: cluster.lng, altitude: getEarthClusterZoomAltitude(cluster.detailLevel) }, 600);
              onPointerEvent();
              return;
            }
            if (PORTRAIT_GROUP_CATEGORIES.has(category) && getPortraitGroupCount(cluster) > 1) {
              const altitude = globeRef.current.pointOfView().altitude;
              if (altitude > 1.45) cameraRef.current?.flyTo({ lat: cluster.lat, lng: cluster.lng, altitude: 1.28 }, 700);
              else onMarkerClickRef.current(markerClickSelection(cluster, event));
              onPointerEvent();
              return;
            }
            // Resolve stacked pins before a reduced-motion camera move can
            // reposition their DOM elements underneath the pointer.
            const selection = markerClickSelection(cluster, event);
            cameraRef.current?.flyTo({ lat: cluster.lat, lng: cluster.lng, altitude: Math.min(globe.pointOfView().altitude, 1.8) }, 800);
            onPointerEvent();
            onMarkerClickRef.current(selection);
          },
        });
        const now = performance.now();
        const elapsed = now - entranceRef.current;
        const swapElapsed = categoryEntranceRef.current > 0 ? now - categoryEntranceRef.current : Infinity;
        const phase = Math.abs(point.lat * 13 + point.lng * 7) % 1;
        const arrivalDelay = elapsed < 1400
          ? 650 + phase * 750 - elapsed
          : swapElapsed < 420
            ? phase * 150 - swapElapsed
            : -1000;
        el.style.setProperty('--arrival-delay', `${arrivalDelay.toFixed(0)}ms`);
        el.style.opacity = String(point.alpha);
        setMarkerAccessibility(point, el, point.exiting || accessibilityPending);
        el.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') highlight(point); });
        el.addEventListener('pointerleave', () => { if (highlighted === point) highlight(null); });
        el.addEventListener('focus', () => highlight(point));
        el.addEventListener('blur', () => highlight(null));
        markerElements.set(point, el);
        return el;
      });

    // Reuse the cached globe coordinates and one projection vector. The
    // globe.gl helper recomputes the same lat/lng and allocates per marker.
    const screen = globe.camera().position.clone();
    const updateVisibleMarkers = (now) => {
      visibilityFrame = null;
      if (document.hidden) return;
      const moving = hasGlobeClusterTransitions(displayedClustersRef.current);
      if (moving && reducedMotion.matches) {
        displayedClustersRef.current.forEach((p) => {
          const el = markerElements.get(p);
          if (p.exiting && el?.inert) el.style.opacity = '0';
        });
        const targets = displayedClustersRef.current.filter((p) => !p.exiting).map((p) => p.cluster);
        displayedClustersRef.current = reconcileGlobeClusters(displayedClustersRef.current, targets, now, false);
      }
      sampleGlobeClusters(displayedClustersRef.current, now);
      if (displayedClustersRef.current.some((p) => p.complete)) {
        displayedClustersRef.current = displayedClustersRef.current.filter((p) => !p.complete);
      }
      const camera = globe.camera();
      const camPos = camera.position;
      const camDist = Math.hypot(camPos.x, camPos.y, camPos.z);
      const radius = globe.getGlobeRadius();
      const markerRadius = radius * (1 + MARKER_ALTITUDE);
      const horizon = Math.cos(Math.acos(Math.min(1, radius / camDist)) + Math.acos(radius / markerRadius));
      const width = container.clientWidth;
      const height = container.clientHeight;
      const nextVisible = [];

      for (const point of displayedClustersRef.current) {
        const el = markerElements.get(point);
        if (el && el.style.opacity !== String(point.alpha)) el.style.opacity = String(point.alpha);
        let cached = markerPositions.get(point);
        if (!cached || cached.lat !== point.lat || cached.lng !== point.lng) {
          cached = { lat: point.lat, lng: point.lng, position: globe.getCoords(point.lat, point.lng, MARKER_ALTITUDE) };
          markerPositions.set(point, cached);
        }
        const pos = cached.position;
        const dot = pos.x * camPos.x + pos.y * camPos.y + pos.z * camPos.z;
        if (camDist * camDist - dot <= camera.near * camDist) continue;
        if (dot / (markerRadius * camDist) < horizon - 0.000001) continue;
        screen.copy(pos).project(camera);
        cached.x = (screen.x + 1) * width / 2;
        cached.y = (1 - screen.y) * height / 2;
        if (!markerInViewport(cached.x, cached.y, width, height, MARKER_VIEWPORT_PADDING)) continue;
        const onScreen = markerInViewport(cached.x, cached.y, width, height);
        if (cached.onScreen !== onScreen) {
          cached.onScreen = onScreen;
          if (el) el.tabIndex = onScreen ? 0 : -1;
        }
        nextVisible.push(point);
      }

      if (accessibilityPending) {
        visibleClusters.forEach((p) => {
          const el = markerElements.get(p);
          if (p.exiting && el?.isConnected && !el.inert && !nextVisible.includes(p)) nextVisible.push(p);
        });
      }

      drawLinks(nextVisible);
      const changed = nextVisible.length !== visibleClusters.length || nextVisible.some((p, i) => p !== visibleClusters[i]);
      if (changed) {
        accessibilityPending ||= nextVisible.some((p) => {
          const el = markerElements.get(p);
          return p.exiting && el?.isConnected && !el.inert;
        });
        visibleClusters = nextVisible;
        if (!accessibilityPending) {
          visibleClusters.forEach((p) => { const el = markerElements.get(p); if (el) setMarkerAccessibility(p, el, p.exiting); });
        }
        globe.htmlElementsData(nextVisible);
        cameraRef.current?.requestRender();
      } else if (moving) {
        globe.htmlLat((p) => p.lat);
      }
      commitMarkerAccessibility();
      if (hasGlobeClusterTransitions(displayedClustersRef.current)) scheduleVisibleMarkers();
    };

    const scheduleVisibleMarkers = () => {
      if (visibilityFrame !== null || document.hidden) return;
      visibilityFrame = requestAnimationFrame(updateVisibleMarkers);
    };
    syncVisibleMarkersRef.current = scheduleVisibleMarkers;
    controls?.addEventListener('change', scheduleVisibleMarkers);
    document.addEventListener('visibilitychange', scheduleVisibleMarkers);
    scheduleVisibleMarkers();

    return () => {
      if (visibilityFrame !== null) cancelAnimationFrame(visibilityFrame);
      constellation.remove();
      markerObserver.disconnect();
      controls?.removeEventListener('change', scheduleVisibleMarkers);
      document.removeEventListener('visibilitychange', scheduleVisibleMarkers);
      syncVisibleMarkersRef.current = () => {};
    };
  }, [clusterLevels, category, darkMode, onPointerEvent]);

  useLayoutEffect(() => {
    const animate = clusterScopeRef.current === clusterScope && motionDuration(1) > 0;
    displayedClustersRef.current = reconcileGlobeClusters(displayedClustersRef.current, currentClusters, performance.now(), animate);
    clusterScopeRef.current = clusterScope;
    syncVisibleMarkersRef.current();
  }, [currentClusters, clusterScope]);

  useEffect(() => {
    if (category !== 'community-days' || !containerRef.current) return undefined;
    const updateCountdowns = () => {
      containerRef.current?.querySelectorAll('.community-day-countdown[data-countdown-at]').forEach((el) => {
        el.textContent = formatLiveCountdown(el.dataset.countdownAt, el.dataset.countdownPrefix, true);
      });
    };
    updateCountdowns();
    const interval = window.setInterval(updateCountdowns, 1000);
    return () => window.clearInterval(interval);
  }, [category]);

  return (
    <div
      ref={containerRef}
      {...globeKeyboardControls('Earth globe')}
      onKeyDown={event => handleGlobeKey(event, {
        pan, zoom, reset: () => cameraRef.current.flyTo(isValidCoordinate(flyToTarget)
          ? { lat: flyToTarget.lat, lng: flyToTarget.lng, altitude: 1.5 } : OVERVIEW, 0),
      })}
      className={`earth-scene relative w-full h-full overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}
      onPointerDown={onPointerEvent}
      onPointerMove={onPointerEvent}
      onFocus={event => { if (event.target !== event.currentTarget || event.target.matches(':focus-visible')) pause(); }}
      onBlur={() => { if (!keepStill) resume(); }}
    />
  );
}
