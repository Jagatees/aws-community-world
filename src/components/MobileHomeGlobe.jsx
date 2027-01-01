import { useEffect, useRef, useState } from 'react';
import { HOME_CATEGORY_STYLES, HOME_COMMUNITY_MARKERS } from '../data/home-community-markers';

const CATEGORY_MARKER_COLORS = Object.values(HOME_CATEGORY_STYLES)
  .map(({ markerColor }) => markerColor);

const COMMUNITY_LOCATIONS = [
  { location: [37.8, -122.4], size: 0.055 },
  { location: [40.7, -74], size: 0.07 },
  { location: [19.4, -99.1], size: 0.035 },
  { location: [-23.5, -46.6], size: 0.065 },
  { location: [51.5, -0.1], size: 0.045 },
  { location: [50.1, 8.7], size: 0.035 },
  { location: [6.5, 3.4], size: 0.04 },
  { location: [25.2, 55.3], size: 0.045 },
  { location: [12.9, 77.6], size: 0.07 },
  { location: [35.7, 139.7], size: 0.055 },
  { location: [-33.9, 151.2], size: 0.05 },
];

const COMMUNITY_MARKERS = [
  ...COMMUNITY_LOCATIONS.map((marker, index) => ({
    ...marker,
    color: CATEGORY_MARKER_COLORS[index % CATEGORY_MARKER_COLORS.length],
  })),
  ...HOME_COMMUNITY_MARKERS.map(({ lat, lng, markerColor }) => ({
    location: [lat, lng],
    size: 0.052,
    color: markerColor,
  })),
];

const EVENT_MARKERS = [
  { location: [47.6, -122.3], size: 0.06 },
  { location: [33.7, -84.4], size: 0.045 },
  { location: [-34.6, -58.4], size: 0.04 },
  { location: [52.5, 13.4], size: 0.055 },
  { location: [48.9, 2.35], size: 0.04 },
  { location: [24.7, 46.7], size: 0.04 },
  { location: [19.1, 72.9], size: 0.065 },
  { location: [1.35, 103.8], size: 0.07 },
  { location: [13.8, 100.5], size: 0.04 },
  { location: [35.7, 139.7], size: 0.055 },
  { location: [-6.2, 106.8], size: 0.04 },
  { location: [-33.9, 151.2], size: 0.05 },
];

const MAX_PIXEL_RATIO = 1.25;
const MAP_SAMPLES = 9000;
const HOME_ROTATION_SPEED = 0.066;
const EVENT_ROTATION_SPEED = 0.132;
const MAX_GLOBE_SCALE = 1.02;
const GLOBE_WIDTH_RATIO = 1.45;
const GLOBE_OFFSET_RATIO = 0.4;
const GLOBE_THETA = 0.16;
const MAX_VISIBLE_LABELS = 2;
const LABEL_EDGE_MARGIN = 70;
const LABEL_COLLISION_WIDTH = 140;
const LABEL_COLLISION_HEIGHT = 46;

function getResponsiveGlobeScale(width, height, centered) {
  const scaleForWidth = (width * (centered ? 0.92 : GLOBE_WIDTH_RATIO)) / (height * 0.8);
  return Math.min(MAX_GLOBE_SCALE, scaleForWidth);
}

function projectMarker([latitude, longitude], phi, width, height, globeScale, offsetRatio, theta) {
  const latitudeRadians = latitude * Math.PI / 180;
  const longitudeRadians = longitude * Math.PI / 180;
  const cosLatitude = Math.cos(latitudeRadians);
  const worldX = cosLatitude * Math.cos(longitudeRadians);
  const worldY = Math.sin(latitudeRadians);
  const worldZ = -cosLatitude * Math.sin(longitudeRadians);
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosTheta = Math.cos(theta);
  const sinTheta = Math.sin(theta);

  const viewX = worldX * cosPhi + worldZ * sinPhi;
  const viewY = worldX * sinPhi * sinTheta + worldY * cosTheta - worldZ * cosPhi * sinTheta;
  const viewZ = -worldX * sinPhi * cosTheta + worldY * sinTheta + worldZ * cosPhi * cosTheta;
  const radius = globeScale * 0.4 * height;

  return {
    x: width / 2 + viewX * radius,
    y: height / 2 - viewY * radius + globeScale * height * offsetRatio / 2,
    depth: viewZ,
  };
}

export default function MobileHomeGlobe({ isEvents = false, eventMarkers = EVENT_MARKERS, centered = false, tiltEnabled = false, poseRef }) {
  const containerRef = useRef(null);
  const globeHostRef = useRef(null);
  const labelRefs = useRef([]);
  const tilt = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (!tiltEnabled) return;
    let origin;
    const update = event => {
      if (!Number.isFinite(event.gamma) || !Number.isFinite(event.beta)) return;
      origin ??= { x: event.gamma, y: event.beta };
      const angle = (window.screen.orientation?.angle ?? 0) * Math.PI / 180;
      const dx = event.gamma - origin.x;
      const dy = event.beta - origin.y;
      const limit = value => Math.max(-.36, Math.min(.36, value * .014));
      tilt.current.x = limit(dx * Math.cos(angle) + dy * Math.sin(angle));
      tilt.current.y = limit(dy * Math.cos(angle) - dx * Math.sin(angle));
    };
    window.addEventListener('deviceorientation', update);
    return () => {
      window.removeEventListener('deviceorientation', update);
      tilt.current = { x: 0, y: 0 };
    };
  }, [tiltEnabled]);

  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed || !containerRef.current || !globeHostRef.current) return undefined;

    const container = containerRef.current;
    const globeHost = globeHostRef.current;
    const size = { width: 1, height: 1 };
    const cssSize = { width: 1, height: 1 };
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const home = container.closest('.mobile-home__main');
    const copy = home?.querySelector('.mobile-home__copy');
    const enter = home?.querySelector('.mobile-home__enter');
    let rotation = -0.35;
    let phi = rotation;
    let theta = GLOBE_THETA;
    let horizontalTilt = 0;
    let globeScale = MAX_GLOBE_SCALE;
    let offsetRatio = 0;
    let minLabelY = 0;
    let maxLabelY = 0;
    let globe = null;
    let cancelled = false;
    let isIntersecting = true;
    let frame = null;
    let previousTime = null;

    const updateSize = () => {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      cssSize.width = Math.max(1, container.clientWidth);
      cssSize.height = Math.max(1, container.clientHeight);
      size.width = Math.max(1, Math.round(cssSize.width * pixelRatio));
      size.height = Math.max(1, Math.round(cssSize.height * pixelRatio));
      const sideBySide = centered || window.matchMedia('(max-height: 480px) and (orientation: landscape)').matches;
      globeScale = getResponsiveGlobeScale(cssSize.width, cssSize.height, sideBySide);
      offsetRatio = sideBySide ? 0 : GLOBE_OFFSET_RATIO;
      minLabelY = (sideBySide || !copy ? 0 : copy.offsetTop + copy.offsetHeight) + 52;
      maxLabelY = (sideBySide || !enter ? cssSize.height : enter.offsetTop) - 8;
      requestRender();
    };
    updateSize();

    const positionLabels = () => {
      if (isEvents) return;

      const projected = HOME_COMMUNITY_MARKERS.map((marker, index) => ({
        index,
        ...projectMarker([marker.lat, marker.lng], phi, cssSize.width, cssSize.height, globeScale, offsetRatio, theta),
      }));
      const visibleMarkers = projected
        .filter(({ x, y, depth }) => (
          depth > 0.28 &&
          x > LABEL_EDGE_MARGIN &&
          x < cssSize.width - LABEL_EDGE_MARGIN &&
          y > minLabelY &&
          y < maxLabelY
        ))
        .sort((first, second) => second.depth - first.depth)
        .reduce((selected, marker) => {
          if (selected.length >= MAX_VISIBLE_LABELS) return selected;
          const overlaps = selected.some((visibleMarker) => (
            Math.abs(marker.x - visibleMarker.x) < LABEL_COLLISION_WIDTH &&
            Math.abs(marker.y - visibleMarker.y) < LABEL_COLLISION_HEIGHT
          ));
          return overlaps ? selected : [...selected, marker];
        }, []);
      const visibleIndexes = new Set(visibleMarkers.map(({ index }) => index));

      projected.forEach(({ index, x, y, depth }) => {
        const label = labelRefs.current[index];
        if (!label) return;
        const visible = visibleIndexes.has(index);
        const markerScale = 0.92 + Math.max(0, depth) * 0.08;
        label.style.opacity = visible ? '1' : '0';
        label.style.visibility = visible ? 'visible' : 'hidden';
        label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, calc(-100% - 0.75rem)) scale(${markerScale})`;
      });
    };

    function requestRender() {
      if (!cancelled && globe && frame === null && !document.hidden && isIntersecting) {
        frame = requestAnimationFrame(render);
      }
    }

    function render(time) {
      frame = null;
      if (!reducedMotionQuery.matches) {
        const elapsed = Math.min(0.05, (time - (previousTime ?? time)) / 1000);
        rotation += (isEvents ? EVENT_ROTATION_SPEED : HOME_ROTATION_SPEED) * elapsed;
        requestRender();
      }
      const smoothing = reducedMotionQuery.matches ? 1 : .12;
      horizontalTilt += ((reducedMotionQuery.matches ? 0 : tilt.current.x) - horizontalTilt) * smoothing;
      theta += (GLOBE_THETA + (reducedMotionQuery.matches ? 0 : tilt.current.y) - theta) * smoothing;
      phi = rotation + horizontalTilt;
      if (poseRef) poseRef.current = { element: container, phi, theta, radius: cssSize.height * globeScale * .4,
        centerY: cssSize.height * (1 + globeScale * offsetRatio) / 2 };
      previousTime = time;
      globe.update({
        ...size, phi, theta, scale: globeScale,
        offset: [0, Math.round(size.height * offsetRatio)],
      });
      positionLabels();
    }

    const syncRendererVisibility = () => {
      cancelAnimationFrame(frame);
      frame = null;
      previousTime = null;
      requestRender();
    };
    const onContextLost = () => setFailed(true);

    const resizeObserver = new ResizeObserver(updateSize);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isIntersecting = entry?.isIntersecting ?? true;
      syncRendererVisibility();
    }, { threshold: 0.01 });

    resizeObserver.observe(container);
    if (copy) resizeObserver.observe(copy);
    if (enter) resizeObserver.observe(enter);
    intersectionObserver.observe(container);
    document.addEventListener('visibilitychange', syncRendererVisibility);
    reducedMotionQuery.addEventListener('change', syncRendererVisibility);
    globeHost.addEventListener('webglcontextlost', onContextLost, true);

    import('../utils/cobeGlobe')
      .then(({ mountCobeGlobe }) => {
        if (cancelled) return;
        globe = mountCobeGlobe(globeHost, {
          width: size.width,
          height: size.height,
          phi,
          theta: GLOBE_THETA,
          dark: 1,
          diffuse: 1.1,
          mapSamples: MAP_SAMPLES,
          mapBrightness: 6,
          mapBaseBrightness: 0.11,
          baseColor: [0.08, 0.16, 0.24],
          markerColor: [1, 0.45, 0],
          glowColor: [0.2, 0.56, 0.9],
          scale: globeScale,
          offset: [0, Math.round(size.height * offsetRatio)],
          markers: isEvents ? eventMarkers : COMMUNITY_MARKERS,
          markerElevation: 0,
          opacity: 1,
        });
        container.classList.add('mobile-home-globe--ready');
        syncRendererVisibility();
      })
      .catch((error) => {
        console.warn('Mobile home globe could not start.', error);
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (poseRef) poseRef.current = null;
      container.classList.remove('mobile-home-globe--ready');
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', syncRendererVisibility);
      reducedMotionQuery.removeEventListener('change', syncRendererVisibility);
      globeHost.removeEventListener('webglcontextlost', onContextLost, true);
      globe?.destroy();
    };
  }, [isEvents, eventMarkers, failed, centered, poseRef]);

  return (
    <div
      ref={containerRef}
      className={`mobile-home-globe${failed ? ' mobile-home-globe--fallback' : ''}`}
      role="img"
      aria-label={isEvents
        ? 'A globe showing AWS community events around the world'
        : 'A globe showing AWS community members around the world'}
    >
      {!failed && <div ref={globeHostRef} className="absolute inset-0" aria-hidden="true" />}
      {!failed && !isEvents && (
        <div className="mobile-home__marker-layer" aria-hidden="true">
          {HOME_COMMUNITY_MARKERS.map((marker, index) => (
            <div
              key={marker.name}
              ref={(element) => { labelRefs.current[index] = element; }}
              className="mobile-home__person-marker"
              style={{
                '--marker-accent': marker.color,
                '--marker-accent-rgb': marker.rgb,
              }}
            >
              {marker.image && (
                <img decoding="async"
                  src={marker.image}
                  alt=""
                  loading="eager"
                  onError={(event) => { event.currentTarget.hidden = true; }}
                />
              )}
              <span className="mobile-home__marker-badge">{marker.badge}</span>
              <span className="mobile-home__marker-copy">
                <strong>{marker.name}</strong>
                <small>{marker.role}</small>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
