import { useCallback, useEffect, useMemo, useRef } from 'react';
import { mountCobeGlobe } from '../utils/cobeGlobe';
import { globeKeyboardControls, handleGlobeKey, useGlobeFocus, useGlobeWheel, useGlobeZoom } from '../hooks/useGlobeControls';
import { CATEGORY_COLORS } from '../utils/categoryMeta';
import { countryCodeToFlag, getCountryCode } from '../utils/countryFlags';
import { getMemberCountry, getRepresentedMemberCount, hasNewMember } from '../utils/memberMarkers';
import { buildMinimalClusterLevels, getGlobeClusterLevel } from '../utils/globeClusters';
import { isValidCoordinate } from '../utils/mapCoordinates';
import { markerSelection } from '../utils/markerSelection';
import { hasGlobeClusterTransitions, reconcileGlobeClusters, sampleGlobeClusters } from '../utils/globeClusterTransitions';
import { createMinimalEffects, drawMinimalLight, minimalTint, mixRgb } from '../utils/minimalEffects';
import './GlobeScene.css';

const AUTO_ROTATE_RADIANS_PER_SECOND = 0.045;
const DRAG_SENSITIVITY = 0.005;
const MAX_TILT = Math.PI / 2;
const IDLE_TIMEOUT_MS = 3000;
const SINGLE_MARKER_SIZE = 0.028;
const CLUSTER_MARKER_BASE_SIZE = 0.038;
const CLUSTER_MARKER_STEP = 0.006;
const CLUSTER_MARKER_MAX_SIZE = 0.06;
const BASE_SCALE = 0.95;
const MIN_SCALE = 0.6;
const MAX_SCALE = 3;
const WHEEL_ZOOM_SENSITIVITY = 0.0009;
const PINCH_MIN_DISTANCE = 24;
const LABEL_FOCUS_START = 0.34;
const LABEL_FOCUS_FULL = 0.62;
const LABEL_COLLISION_PADDING = 5;
const MAX_DESKTOP_LABELS = 18;
const MAX_MOBILE_LABELS = 8;
const LABEL_POOL_SIZE = MAX_DESKTOP_LABELS;
const MOBILE_MAX_PIXEL_RATIO = 1.25;
const DESKTOP_MAX_PIXEL_RATIO = 1.5;
const MOBILE_MAP_SAMPLES = 10000;
const DESKTOP_MAP_SAMPLES = 16000;
const EXACT_LOCATION_SCALE = 2.7;

function getMinimalClusterLevel(scale) {
  return scale >= EXACT_LOCATION_SCALE ? 3 : getGlobeClusterLevel(scale);
}

const CATEGORY_LABELS = {
  'heroes': { icon: '✦', singular: 'Hero', plural: 'Heroes' },
  'community-builders': { icon: '◆', singular: 'Community Builder', plural: 'Community Builders' },
  'user-groups': { icon: '●', singular: 'User Group', plural: 'User Groups' },
  'cloud-clubs': { icon: '☁', singular: 'Student Builder Group', plural: 'Student Builder Groups' },
  'kiro-ambassadors': { icon: '◇', singular: 'Kiro Ambassador', plural: 'Kiro Ambassadors' },
  'kiro-events': { icon: '◆', singular: 'Kiro Event', plural: 'Kiro Events' },
  'builder-events': { icon: '▣', singular: 'Builder Center Event', plural: 'Builder Center Events' },
  'community-days': { icon: '▣', singular: 'Community Day', plural: 'Community Days' },
  'builder-lofts': { icon: '▣', singular: 'Builder Loft', plural: 'Builder Lofts' },
  'aws-ambassadors': { icon: '▲', singular: 'AWS Ambassador', plural: 'AWS Ambassadors' },
  'golden-jackets': { icon: '★', singular: 'Golden Jacket recipient', plural: 'Golden Jacket recipients' },
  'news': { icon: '↗', singular: 'Story', plural: 'Stories' },
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function normalizeAngle(angle) {
  const twoPi = Math.PI * 2;
  let next = ((angle + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (next === -Math.PI) next = Math.PI;
  return next;
}

function getResponsiveScale(scale, width, height) {
  const aspectRatio = width / Math.max(height, 1);
  const landscapeFactor =
    aspectRatio > 1.45
      ? Math.max(0.72, 1 - (aspectRatio - 1.45) * 0.16)
      : 1;

  return scale * Math.min(landscapeFactor, aspectRatio / 0.86);
}

function getRendererProfile(container) {
  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isMobile = container.clientWidth < 768
    || (isCoarsePointer && container.clientWidth < 1024);

  return {
    isMobile,
    pixelRatio: Math.min(
      window.devicePixelRatio || 1,
      isMobile ? MOBILE_MAX_PIXEL_RATIO : DESKTOP_MAX_PIXEL_RATIO
    ),
    mapSamples: isMobile ? MOBILE_MAP_SAMPLES : DESKTOP_MAP_SAMPLES,
  };
}

function getPointerDistance(pointers) {
  if (pointers.length < 2) return 0;
  return Math.hypot(pointers[0].clientX - pointers[1].clientX, pointers[0].clientY - pointers[1].clientY);
}

function hexToRgb01(hex) {
  const normalized = hex.replace('#', '');
  const value = normalized.length === 3
    ? normalized.split('').map((char) => char + char).join('')
    : normalized;

  return [
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  ];
}

function latLngToVector(lat, lng) {
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180 - Math.PI;
  const cosLat = Math.cos(latRad);

  return {
    x: -cosLat * Math.cos(lngRad),
    y: Math.sin(latRad),
    z: cosLat * Math.sin(lngRad),
  };
}

function getCameraSpacePosition(point, rotation) {
  const { cosPhi, sinPhi, cosTheta, sinTheta } = rotation;

  return {
    x: point.x * cosPhi + point.z * sinPhi,
    y: point.x * sinPhi * sinTheta + point.y * cosTheta - point.z * cosPhi * sinTheta,
    z: -point.x * sinPhi * cosTheta + point.y * sinTheta + point.z * cosPhi * cosTheta,
  };
}

function getRotationForLocation(lat, lng) {
  const point = latLngToVector(lat, lng);
  const horizontalRadius = Math.hypot(point.x, point.z);

  return {
    phi: Math.atan2(-point.x, point.z),
    theta: Math.atan2(point.y, horizontalRadius),
  };
}

function projectMarker(cluster, rotation, width, height, scale) {
  const cameraPoint = getCameraSpacePosition(cluster.vector, rotation);
  if (cameraPoint.z <= 0) return null;

  const aspect = width / height;
  const ndcX = (0.8 * cameraPoint.x * scale) / aspect;
  const ndcY = 0.8 * cameraPoint.y * scale;

  const x = ((ndcX + 1) / 2) * width;
  const y = ((1 - ndcY) / 2) * height;
  if (x < 0 || x > width || y < 0 || y > height) return null;

  // Reuse the projected record while the globe rotates instead of allocating
  // another object for every location on every animation frame.
  cluster.x = x;
  cluster.y = y;
  cluster.z = cameraPoint.z;
  return cluster;
}

function createMarkerSprite(radius, color, pixelRatio) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = Math.ceil(radius * 3.4 + 2);
  const context = sprite.getContext('2d');
  const center = sprite.width / 2;
  const halo = context.createRadialGradient(center, center, radius * 0.45, center, center, radius * 1.65);
  halo.addColorStop(0, `rgba(${color}, 0.2)`);
  halo.addColorStop(1, `rgba(${color}, 0)`);
  context.fillStyle = halo;
  context.beginPath();
  context.arc(center, center, radius * 1.65, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = `rgba(${color}, 0.98)`;
  context.beginPath();
  context.arc(center, center, radius, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  context.lineWidth = Math.max(1, pixelRatio * 0.75);
  context.stroke();
  return sprite;
}

function drawMarkers(canvas, markers, markerRgb, pixelRatio, spriteCache, state, wave, pointer) {
  const context = canvas?.getContext('2d');
  if (!context) return;

  context.clearRect(0, 0, canvas.width, canvas.height);

  drawMinimalLight(context, state, wave, markerRgb);
  const [red, green, blue] = markerRgb.map((channel) => Math.round(channel * 255));
  const color = `${red}, ${green}, ${blue}`;

  // Markers already have front-to-back order for hit testing.
  for (let index = markers.length - 1; index >= 0; index -= 1) {
    const marker = markers[index];
    const clusterScale = marker.size / SINGLE_MARKER_SIZE;
    const radius = Math.round(clamp(7 * clusterScale, 7, 13) * pixelRatio);
    const edgeFade = clamp(marker.z / 0.16, 0, 1);
    if (edgeFade <= 0) continue;
    const key = `${color}:${radius}:${pixelRatio}`;
    let sprite = spriteCache.get(key);
    if (!sprite) {
      sprite = createMarkerSprite(radius, color, pixelRatio);
      spriteCache.set(key, sprite);
    }
    context.globalAlpha = edgeFade * (marker.alpha ?? 1) * marker.reveal;
    const dx = pointer ? pointer.x - marker.x : 0;
    const dy = pointer ? pointer.y - marker.y : 0;
    const proximity = pointer ? Math.max(0, 1 - Math.hypot(dx, dy) / (110 * pixelRatio)) : 0;
    const x = marker.x + dx * proximity * 0.14;
    const y = marker.y + dy * proximity * 0.14;
    if (proximity > 0) {
      const glow = context.createRadialGradient(x, y, 0, x, y, 42 * pixelRatio);
      glow.addColorStop(0, 'rgba(' + color + ',' + proximity * 0.9 + ')');
      glow.addColorStop(1, 'transparent');
      context.fillStyle = glow;
      context.beginPath();
      context.arc(x, y, 42 * pixelRatio, 0, Math.PI * 2);
      context.fill();
    }
    const size = sprite.width * (1 + proximity * 0.38);
    context.drawImage(sprite, x - size / 2, y - size / 2, size, size);
    if (marker.hasNewMember) {
      const width = 30 * pixelRatio;
      const height = 16 * pixelRatio;
      const x = marker.x + radius - width / 2;
      const y = marker.y - radius - height / 2;
      context.fillStyle = '#FF9900';
      context.strokeStyle = '#0B1824';
      context.lineWidth = 2 * pixelRatio;
      context.beginPath();
      context.roundRect(x, y, width, height, height / 2);
      context.fill();
      context.stroke();
      context.fillStyle = '#0F1923';
      context.font = `900 ${8 * pixelRatio}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('NEW', x + width / 2, y + height / 2);
    }
  }
  context.globalAlpha = 1;
}

function getClusterLabel(cluster, category, count) {
  const categoryLabel = CATEGORY_LABELS[category] ?? { icon: '●', singular: 'Member', plural: 'Members' };
  const first = getMemberCountry(cluster.members[0]);
  const country = first && cluster.members.every(member => getMemberCountry(member) === first) ? first : '';
  const code = country && getCountryCode(country);
  return {
    icon: categoryLabel.icon,
    country,
    flag: code ? countryCodeToFlag(code) : '',
    text: category === 'builder-lofts' && count === 1
      ? `${cluster.members[0].city} · ${cluster.members[0].status === 'open' ? 'Open' : 'Announced'}`
      : count > 1
      ? `${count} ${categoryLabel.plural} ${cluster.isApproximate ? 'nearby' : 'here'}`
      : cluster.members[0]?.name || categoryLabel.singular,
  };
}

function rectanglesOverlap(first, second) {
  return !(
    first.right + LABEL_COLLISION_PADDING < second.left ||
    first.left > second.right + LABEL_COLLISION_PADDING ||
    first.bottom + LABEL_COLLISION_PADDING < second.top ||
    first.top > second.bottom + LABEL_COLLISION_PADDING
  );
}

export default function GlobeScene({ homePose, category, members, onMarkerClick, cardOpen, darkMode, flyToTarget, zoomCommand }) {
  const containerRef = useRef(null);
  const globeHostRef = useRef(null);
  const markerCanvasRef = useRef(null);
  const sizeRef = useRef({ width: 1, height: 1 });
  const initialPose = useRef(homePose);
  const phiRef = useRef(homePose?.phi ?? 0);
  const thetaRef = useRef(homePose?.theta ?? 0);
  const scaleRef = useRef(BASE_SCALE);
  const animationRef = useRef(null);
  const projectedMarkersRef = useRef([]);
  const clusterLevelsRef = useRef([[], [], [], []]);
  const themeRef = useRef({ darkMode: true, markerRgb: [1, 0.6, 0] });
  const idleTimerRef = useRef(null);
  const autoRotateEnabledRef = useRef(true);
  const labelFocusedRef = useRef(false);
  const hoverPointRef = useRef(null);
  const isHoveringMarkerRef = useRef(false);
  const pauseRotationRef = useRef(cardOpen);
  const pointerStateRef = useRef({
    active: false,
    moved: false,
    pointerId: null,
    mode: 'drag',
    startX: 0,
    startY: 0,
    startPhi: 0,
    startTheta: 0,
    startDistance: 0,
    startScale: BASE_SCALE,
  });
  const activePointersRef = useRef(new Map());
  const labelElementsRef = useRef([]);
  const assignedLabelClustersRef = useRef([]);
  const pixelRatioRef = useRef(1);
  const prefersReducedMotionRef = useRef(false);
  const lastRenderTimeRef = useRef(null);
  const wakeRendererRef = useRef(() => {});

  const markerColor = CATEGORY_COLORS[category] ?? '#FF9900';
  const markerRgb = useMemo(() => hexToRgb01(markerColor), [markerColor]);

  const clusterLevels = useMemo(() => buildMinimalClusterLevels(members).map(level =>
    level.map((cluster, index) => {
      const count = getRepresentedMemberCount(cluster.members);
      return {
        ...cluster,
        key: `${cluster.members[0]?.id ?? cluster.members[0]?.name ?? 'marker'}-${cluster.lat}-${cluster.lng}-${index}`,
        count,
        hasNewMember: hasNewMember(cluster),
        size: count > 1
          ? Math.min(CLUSTER_MARKER_BASE_SIZE + Math.sqrt(count - 1) * CLUSTER_MARKER_STEP, CLUSTER_MARKER_MAX_SIZE)
          : SINGLE_MARKER_SIZE,
        label: getClusterLabel(cluster, category, count),
      };
    })
  ), [category, members]);

  useEffect(() => {
    clusterLevelsRef.current = clusterLevels;
    projectedMarkersRef.current = [];
    hoverPointRef.current = null;
    isHoveringMarkerRef.current = false;
    wakeRendererRef.current();
  }, [clusterLevels]);

  useEffect(() => {
    themeRef.current = { darkMode, markerRgb };
    wakeRendererRef.current();
  }, [darkMode, markerRgb]);

  useEffect(() => {
    pauseRotationRef.current = cardOpen || isValidCoordinate(flyToTarget);
    wakeRendererRef.current();
  }, [cardOpen, flyToTarget]);

  const animateToLocation = useCallback((lat, lng, duration = 800) => {
    if (!isValidCoordinate({ lat, lng })) return;
    const target = getRotationForLocation(lat, lng);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      phiRef.current += normalizeAngle(target.phi - phiRef.current);
      thetaRef.current = clamp(target.theta, -MAX_TILT, MAX_TILT);
      animationRef.current = null;
      wakeRendererRef.current();
      return;
    }
    animationRef.current = {
      startTime: null,
      duration,
      startPhi: phiRef.current,
      startTheta: thetaRef.current,
      targetPhi: phiRef.current + normalizeAngle(target.phi - phiRef.current),
      targetTheta: clamp(target.theta, -MAX_TILT, MAX_TILT),
    };
    wakeRendererRef.current();
  }, []);

  function recenter(target) {
    animationRef.current = null;
    scaleRef.current = BASE_SCALE;
    if (target) animateToLocation(target.lat, target.lng, 1000);
    else {
      phiRef.current = 0;
      thetaRef.current = 0;
      wakeRendererRef.current();
    }
  }
  useGlobeFocus(category, flyToTarget, recenter);

  const markActiveInteraction = useCallback(() => {
    autoRotateEnabledRef.current = false;
    clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      autoRotateEnabledRef.current = true;
      wakeRendererRef.current();
    }, IDLE_TIMEOUT_MS);
    wakeRendererRef.current();
  }, []);

  function zoom(direction) {
    animationRef.current = null;
    if (direction === 'in') {
      scaleRef.current = clamp(scaleRef.current * 1.14, MIN_SCALE, MAX_SCALE);
    } else if (direction === 'out') {
      scaleRef.current = clamp(scaleRef.current / 1.14, MIN_SCALE, MAX_SCALE);
    }

    markActiveInteraction();
  }
  useGlobeZoom(zoomCommand, zoom);

  function pan(east, north) {
    animationRef.current = null;
    const step = 0.22 / scaleRef.current;
    phiRef.current -= east * step;
    thetaRef.current = clamp(thetaRef.current + north * step, -MAX_TILT, MAX_TILT);
    markActiveInteraction();
  }

  useEffect(() => {
    if (!globeHostRef.current || !containerRef.current) return;

    let rendererProfile = getRendererProfile(containerRef.current);
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    pixelRatioRef.current = rendererProfile.pixelRatio;
    prefersReducedMotionRef.current = reducedMotionQuery.matches;

    let globe;
    let isIntersecting = true;
    let frame = null;
    let previousFrame = null;
    let previousLevels = null;
    let previousClusters = null;
    let clusterRecords = [];
    const sampleEffects = createMinimalEffects();
    const spriteCache = new Map();
    const projected = [];
    const shouldAutoRotate = () => autoRotateEnabledRef.current
      && !prefersReducedMotionRef.current
      && !pauseRotationRef.current
      && !labelFocusedRef.current
      && !isHoveringMarkerRef.current
      && !pointerStateRef.current.active;
    const wakeRenderer = () => {
      if (globe && frame === null && !document.hidden && isIntersecting) {
        frame = requestAnimationFrame(render);
      }
    };
    wakeRendererRef.current = wakeRenderer;

    const updateSize = () => {
      if (!containerRef.current) return;
      rendererProfile = getRendererProfile(containerRef.current);
      const pixelRatio = rendererProfile.pixelRatio;
      pixelRatioRef.current = pixelRatio;
      const width = Math.max(1, Math.round(containerRef.current.clientWidth * pixelRatio));
      const height = Math.max(1, Math.round(containerRef.current.clientHeight * pixelRatio));
      sizeRef.current = { width, height };
      if (markerCanvasRef.current) {
        markerCanvasRef.current.width = width;
        markerCanvasRef.current.height = height;
      }
      previousFrame = null;
      wakeRenderer();
    };

    updateSize();
    const pose = initialPose.current;
    if (pose && !reducedMotionQuery.matches) {
      const rect = containerRef.current.getBoundingClientRect();
      const radius = rect.height * .4 * getResponsiveScale(BASE_SCALE, rect.width, rect.height);
      const offsetX = pose.centerX - rect.left - rect.width / 2;
      const offsetY = pose.centerY - rect.top - rect.height / 2;
      if (radius > 0) containerRef.current.animate([
        { transform: 'translate(' + offsetX + 'px,' + offsetY + 'px) scale(' + pose.radius / radius + ')' },
        { transform: 'none' },
      ], { duration: 680, easing: 'cubic-bezier(.32,.74,.24,1)' });
    }

    globe = mountCobeGlobe(globeHostRef.current, {
      width: sizeRef.current.width,
      height: sizeRef.current.height,
      phi: phiRef.current,
      theta: thetaRef.current,
      dark: themeRef.current.darkMode ? 1 : 0,
      diffuse: themeRef.current.darkMode ? 1.1 : 1.35,
      mapSamples: rendererProfile.mapSamples,
      mapBrightness: themeRef.current.darkMode ? 5 : 6,
      mapBaseBrightness: themeRef.current.darkMode ? 0.05 : 0.18,
      baseColor: themeRef.current.darkMode ? [0.06, 0.1, 0.16] : [0.33, 0.42, 0.5],
      markerColor: themeRef.current.markerRgb,
      glowColor: themeRef.current.darkMode ? [0.29, 0.56, 0.85] : [0.67, 0.82, 0.94],
      scale: getResponsiveScale(scaleRef.current, sizeRef.current.width, sizeRef.current.height),
      offset: [0, 0],
      markers: [],
      opacity: 1,
    });

    function render() {
      frame = null;
      const state = {};
      const levels = clusterLevelsRef.current;
      const currentClusters = levels[getMinimalClusterLevel(scaleRef.current)];
      const renderTime = performance.now();
      const reduced = prefersReducedMotionRef.current;
      const effects = sampleEffects(renderTime, themeRef.current.markerRgb, reduced,
        !!pose || !autoRotateEnabledRef.current || scaleRef.current !== BASE_SCALE || !!animationRef.current || labelFocusedRef.current);
      const theme = { darkMode: themeRef.current.darkMode, markerRgb: effects.rgb };
      const tint = minimalTint(effects.rgb);
      const pointer = reduced ? null : hoverPointRef.current;
      if (previousClusters !== currentClusters) {
        clusterRecords = reconcileGlobeClusters(clusterRecords, currentClusters, renderTime,
          previousLevels === levels && !prefersReducedMotionRef.current);
        previousClusters = currentClusters;
        previousLevels = levels;
      }
      sampleGlobeClusters(clusterRecords, renderTime);
      if (clusterRecords.some(record => record.complete)) {
        clusterRecords = clusterRecords.filter(record => !record.complete);
      }
      const clusterAnimating = hasGlobeClusterTransitions(clusterRecords);
      const elapsedSeconds = lastRenderTimeRef.current === null
        ? 0
        : Math.min((renderTime - lastRenderTimeRef.current) / 1000, 0.05);
      lastRenderTimeRef.current = renderTime;

      if (animationRef.current) {
        if (animationRef.current.startTime === null) {
          animationRef.current.startTime = renderTime;
        }
        const elapsed = renderTime - animationRef.current.startTime;
        const progress = clamp(elapsed / animationRef.current.duration, 0, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        phiRef.current = animationRef.current.startPhi + (animationRef.current.targetPhi - animationRef.current.startPhi) * eased;
        thetaRef.current = animationRef.current.startTheta + (animationRef.current.targetTheta - animationRef.current.startTheta) * eased;
        if (progress === 1) animationRef.current = null;
      } else if (shouldAutoRotate()) {
        phiRef.current += AUTO_ROTATE_RADIANS_PER_SECOND * elapsedSeconds;
      }

      state.width = sizeRef.current.width;
      state.height = sizeRef.current.height;
      state.mapSamples = rendererProfile.mapSamples;
      state.phi = phiRef.current;
      state.theta = thetaRef.current;
      state.dark = theme.darkMode ? 1 : 0;
      state.diffuse = theme.darkMode ? 1.1 : 1.35;
      state.mapBrightness = theme.darkMode ? 7.2 : 6;
      state.mapBaseBrightness = theme.darkMode ? 0.105 : 0.18;
      state.baseColor = theme.darkMode ? mixRgb([0.09, 0.17, 0.26], tint, 0.08) : [0.33, 0.42, 0.5];
      state.scale = getResponsiveScale(scaleRef.current, sizeRef.current.width, sizeRef.current.height);
      state.markerColor = theme.markerRgb;
      state.glowColor = mixRgb(theme.darkMode ? [0.25, 0.48, 0.8] : [0.67, 0.82, 0.94],
        tint, theme.darkMode ? 0.38 : 0.24);

      // Always draw the final pose before sleeping. Drags and resizes wake
      // the same single frame loop, even under reduced motion.
      if (animationRef.current || shouldAutoRotate() || clusterAnimating || effects.animating) wakeRenderer();
      else lastRenderTimeRef.current = null;
      const sameGlobe = previousFrame?.phi === state.phi && previousFrame.theta === state.theta
        && previousFrame.scale === state.scale && previousFrame.width === state.width
        && previousFrame.height === state.height && previousFrame.clusters === currentClusters
        && previousFrame.dark === state.dark
        && previousFrame.markerRgb === theme.markerRgb && !clusterAnimating && !previousFrame.clusterAnimating;
      if (sameGlobe && previousFrame.wave === effects.wave) {
        // Pointer movement changes only the magnetic overlay. Keep the last
        // projection, hit targets and label layout until the globe moves.
        if (previousFrame.pointer !== pointer) {
          previousFrame.pointer = pointer;
          drawMarkers(markerCanvasRef.current, projected, theme.markerRgb,
            pixelRatioRef.current, spriteCache, state, effects.wave, pointer);
        }
        return;
      }
      if (!sameGlobe) globe.update(state);
      if (previousFrame?.markerRgb !== effects.rgb) {
        spriteCache.clear();
        const channels = effects.rgb.map(channel => Math.round(channel * 255));
        containerRef.current.style.setProperty('--minimal-marker-color', 'rgb(' + channels.join(',') + ')');
      }
      const radius = 0.4 * state.height * state.scale;
      const front = state.width / 2 + radius * (effects.wave - 0.5) * 2.7;
      if (previousFrame?.wave !== effects.wave || previousFrame.width !== state.width) {
        const edge = front / pixelRatioRef.current;
        globeHostRef.current.style.maskImage = effects.wave === 1 ? ''
          : 'linear-gradient(to right, black ' + (edge - 40) + 'px, transparent ' + (edge + 40) + 'px)';
      }
      previousFrame = { wave: effects.wave, pointer, phi: state.phi, theta: state.theta, scale: state.scale, dark: state.dark,
        width: state.width, height: state.height, clusters: currentClusters, markerRgb: theme.markerRgb, clusterAnimating };

      const rotation = { cosPhi: Math.cos(state.phi), sinPhi: Math.sin(state.phi),
        cosTheta: Math.cos(state.theta), sinTheta: Math.sin(state.theta) };
      projected.length = 0;
      for (const record of clusterRecords) {
        if (record.vectorLat !== record.lat || record.vectorLng !== record.lng) {
          record.vector = latLngToVector(record.lat, record.lng);
          record.vectorLat = record.lat;
          record.vectorLng = record.lng;
        }
        const marker = projectMarker(record, rotation, state.width, state.height, state.scale);
        if (marker) {
          marker.reveal = effects.wave === 1 ? 1 : clamp((front - marker.x) / (radius * 0.24), 0, 1);
          projected.push(marker);
        }
      }
      projected.sort((a, b) => b.z - a.z);
      projectedMarkersRef.current = projected.filter(marker => !marker.exiting && marker.reveal > 0.55);

      drawMarkers(
        markerCanvasRef.current,
        projected,
        theme.markerRgb,
        pixelRatioRef.current,
        spriteCache, state, effects.wave, pointer
      );

      const pixelRatio = pixelRatioRef.current;
      const viewportWidth = state.width / pixelRatio;
      const viewportHeight = state.height / pixelRatio;
      const maxVisibleLabels = rendererProfile.isMobile ? MAX_MOBILE_LABELS : MAX_DESKTOP_LABELS;
      const occupiedRectangles = [];
      let nextPoolIndex = 0;
      const labelCandidates = projectedMarkersRef.current
        .filter((marker) => marker.z >= LABEL_FOCUS_START)
        .sort((first, second) => {
          const clusterPriority = second.count - first.count;
          return clusterPriority || second.z - first.z;
        });

      for (const marker of labelCandidates) {
        if (nextPoolIndex >= maxVisibleLabels) break;

        const x = marker.x / pixelRatio;
        const y = marker.y / pixelRatio;
        const dotRadius = clamp(7 * (marker.size / SINGLE_MARKER_SIZE), 7, 13);
        const labelWidth = Math.min(226, viewportWidth * (viewportWidth <= 639 ? 0.42 : 0.46),
          Math.max(92, 45 + marker.label.text.length * 6.4));
        const labelHeight = 30;
        const labelBottom = y - dotRadius - 9;
        const rectangle = {
          left: x - labelWidth / 2,
          right: x + labelWidth / 2,
          top: labelBottom - labelHeight,
          bottom: labelBottom,
        };

        if (rectangle.left < 8 || rectangle.right > viewportWidth - 8
          || rectangle.top < 8 || rectangle.bottom > viewportHeight - 8) continue;
        if (occupiedRectangles.some((occupied) => rectanglesOverlap(rectangle, occupied))) continue;

        occupiedRectangles.push(rectangle);
        const element = labelElementsRef.current[nextPoolIndex];
        if (!element) continue;

        const labelSignature = `${marker.key}|${marker.label.text}|${marker.label.country}|${marker.label.flag}|${marker.hasNewMember}`;
        if (element.dataset.labelSignature !== labelSignature) {
          const accessibleLabel = `${marker.label.text}${marker.label.country ? ` · ${marker.label.country}` : ''}${marker.hasNewMember ? ' · New in this directory' : ''}`;
          const iconElement = element.querySelector('.minimal-marker-label__icon');
          const textElement = element.querySelector('.minimal-marker-label__text');
          element.dataset.labelSignature = labelSignature;
          element.dataset.newMember = String(marker.hasNewMember);
          element.setAttribute('aria-label', accessibleLabel);
          element.setAttribute('title', accessibleLabel);
          iconElement?.classList.toggle('minimal-marker-label__icon--flag', Boolean(marker.label.flag));
          if (iconElement) iconElement.textContent = marker.label.flag || marker.label.icon;
          if (textElement) textElement.textContent = marker.label.text;
        }
        assignedLabelClustersRef.current[nextPoolIndex] = marker;

        const focus = clamp(
          (marker.z - LABEL_FOCUS_START) / (LABEL_FOCUS_FULL - LABEL_FOCUS_START),
          0,
          1
        );
        element.style.maxWidth = `${labelWidth}px`;
        element.style.setProperty('--minimal-label-x', `${x}px`);
        element.style.setProperty('--minimal-label-y', `${labelBottom}px`);
        element.style.setProperty('--minimal-label-scale', String(0.92 + focus * 0.08));
        const opacity = focus * marker.alpha * marker.reveal;
        element.style.opacity = String(opacity);
        const isVisible = opacity > 0.04;
        const isInteractive = opacity > 0.55;
        if (element.dataset.visible !== String(isVisible)) {
          element.dataset.visible = String(isVisible);
          element.style.visibility = isVisible ? 'visible' : 'hidden';
        }
        if (element.dataset.interactive !== String(isInteractive)) {
          if (!isInteractive && element === document.activeElement) element.blur();
          element.dataset.interactive = String(isInteractive);
          element.setAttribute('aria-hidden', String(!isInteractive));
          element.style.pointerEvents = isInteractive ? 'auto' : 'none';
          element.tabIndex = isInteractive ? 0 : -1;
        }
        nextPoolIndex += 1;
      }

      for (let index = nextPoolIndex; index < LABEL_POOL_SIZE; index += 1) {
        const element = labelElementsRef.current[index];
        if (!element || !assignedLabelClustersRef.current[index]) continue;
        if (element === document.activeElement) element.blur();
        element.style.opacity = '0';
        element.style.visibility = 'hidden';
        element.style.pointerEvents = 'none';
        element.setAttribute('aria-hidden', 'true');
        element.tabIndex = -1;
        element.dataset.visible = 'false';
        element.dataset.interactive = 'false';
        assignedLabelClustersRef.current[index] = null;
      }
    }

    const cancelInteraction = () => {
      const surface = containerRef.current;
      for (const id of activePointersRef.current.keys()) {
        if (surface?.hasPointerCapture(id)) surface.releasePointerCapture(id);
      }
      activePointersRef.current.clear();
      pointerStateRef.current.active = false;
      pointerStateRef.current.pointerId = null;
      hoverPointRef.current = null;
      isHoveringMarkerRef.current = false;
      if (containerRef.current) containerRef.current.style.cursor = 'grab';
      wakeRenderer();
    };
    const syncRendererVisibility = () => {
      if (document.hidden || !isIntersecting) {
        cancelInteraction();
        cancelAnimationFrame(frame);
        frame = null;
        lastRenderTimeRef.current = null;
      } else wakeRenderer();
    };
    const handleReducedMotionChange = (event) => {
      prefersReducedMotionRef.current = event.matches;
      if (event.matches) {
        hoverPointRef.current = null;
        if (animationRef.current) {
          phiRef.current = animationRef.current.targetPhi;
          thetaRef.current = animationRef.current.targetTheta;
          animationRef.current = null;
        }
        if (previousClusters) clusterRecords = reconcileGlobeClusters(clusterRecords, previousClusters, performance.now(), false);
        previousFrame = null;
      }
      wakeRenderer();
    };
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isIntersecting = entry?.isIntersecting ?? true;
      syncRendererVisibility();
    }, { threshold: 0.01 });

    const observer = new ResizeObserver(updateSize);
    observer.observe(containerRef.current);
    intersectionObserver.observe(containerRef.current);
    document.addEventListener('visibilitychange', syncRendererVisibility);
    window.addEventListener('blur', cancelInteraction);
    reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
    wakeRenderer();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', syncRendererVisibility);
      window.removeEventListener('blur', cancelInteraction);
      reducedMotionQuery.removeEventListener('change', handleReducedMotionChange);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      wakeRendererRef.current = () => {};
      spriteCache.clear();
      globe.destroy();
    };
  }, []);

  function getActivePointers() {
    return [...activePointersRef.current.values()];
  }

  function beginPinchZoom() {
    const distance = getPointerDistance(getActivePointers());
    if (distance < PINCH_MIN_DISTANCE) return;

    pointerStateRef.current = {
      ...pointerStateRef.current,
      active: true,
      moved: true,
      pointerId: null,
      mode: 'pinch',
      startDistance: distance,
      startScale: scaleRef.current,
    };
  }

  function resumeDragFromRemainingPointer() {
    const [remainingPointer] = activePointersRef.current.entries();
    if (!remainingPointer) {
      pointerStateRef.current.active = false;
      pointerStateRef.current.pointerId = null;
      return;
    }

    const [pointerId, pointer] = remainingPointer;
    pointerStateRef.current = {
      active: true,
      moved: true,
      pointerId,
      mode: 'drag',
      startX: pointer.clientX,
      startY: pointer.clientY,
      startPhi: phiRef.current,
      startTheta: thetaRef.current,
      startDistance: 0,
      startScale: scaleRef.current,
    };
  }

  function findHitMarker(event, hits) {
    const label = event.target.closest('.minimal-marker-label');
    if (label) return assignedLabelClustersRef.current[labelElementsRef.current.indexOf(label)];
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = (event.clientX - rect.left) * sizeRef.current.width / rect.width;
    const y = (event.clientY - rect.top) * sizeRef.current.height / rect.height;
    let closest = null;
    let best = ((event.pointerType === 'touch' ? 22 : 14) * pixelRatioRef.current) ** 2;
    for (const marker of projectedMarkersRef.current) {
      if (marker.z < 0.02) continue;
      const dx = marker.x - x;
      const dy = marker.y - y;
      const distance = dx * dx + dy * dy;
      if (hits && distance <= (10 * pixelRatioRef.current) ** 2) hits.push(marker);
      if (distance < best) {
        closest = marker;
        best = distance;
      }
    }
    return closest;
  }

  function handlePointerDown(event) {
    if (event.button !== 0 || activePointersRef.current.size >= 2) return;
    event.preventDefault();
    hoverPointRef.current = null;
    isHoveringMarkerRef.current = false;
    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
    });

    if (activePointersRef.current.size >= 2) {
      pointerStateRef.current.moved = true;
      beginPinchZoom();
      animationRef.current = null;
      markActiveInteraction();
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    const hits = [];
    pointerStateRef.current = {
      active: true,
      moved: false,
      hit: findHitMarker(event, hits),
      hits,
      pointerId: event.pointerId,
      mode: 'drag',
      startX: event.clientX,
      startY: event.clientY,
      startPhi: phiRef.current,
      startTheta: thetaRef.current,
      startDistance: 0,
      startScale: scaleRef.current,
    };
    animationRef.current = null;
    markActiveInteraction();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!pointerStateRef.current.active) {
      if (event.pointerType !== 'mouse') return;
      const hit = findHitMarker(event);
      const hovering = Boolean(hit);
      if (!prefersReducedMotionRef.current) {
        const rect = event.currentTarget.getBoundingClientRect();
        hoverPointRef.current = hit ? { x: hit.x, y: hit.y } : {
          x: (event.clientX - rect.left) * sizeRef.current.width / rect.width,
          y: (event.clientY - rect.top) * sizeRef.current.height / rect.height,
        };
        wakeRendererRef.current();
      }
      event.currentTarget.style.cursor = hovering ? 'pointer' : 'grab';
      if (isHoveringMarkerRef.current !== hovering) {
        isHoveringMarkerRef.current = hovering;
        wakeRendererRef.current();
      }
      return;
    }
    if (!activePointersRef.current.has(event.pointerId)) return;
    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
    });
    event.currentTarget.style.cursor = 'grabbing';
    event.preventDefault();

    if (activePointersRef.current.size >= 2 || pointerStateRef.current.mode === 'pinch') {
      if (pointerStateRef.current.mode !== 'pinch') {
        beginPinchZoom();
      }

      const distance = getPointerDistance(getActivePointers());
      if (distance >= PINCH_MIN_DISTANCE && pointerStateRef.current.startDistance >= PINCH_MIN_DISTANCE) {
        scaleRef.current = clamp(
          pointerStateRef.current.startScale * (distance / pointerStateRef.current.startDistance),
          MIN_SCALE,
          MAX_SCALE
        );
        markActiveInteraction();
      }
      return;
    }

    if (pointerStateRef.current.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - pointerStateRef.current.startX;
    const deltaY = event.clientY - pointerStateRef.current.startY;

    if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) {
      pointerStateRef.current.moved = true;
    }
    if (!pointerStateRef.current.moved) return;

    phiRef.current = pointerStateRef.current.startPhi + deltaX * DRAG_SENSITIVITY;
    thetaRef.current = clamp(pointerStateRef.current.startTheta + deltaY * DRAG_SENSITIVITY, -MAX_TILT, MAX_TILT);
    markActiveInteraction();
  }

  useGlobeWheel(containerRef, deltaY => {
    animationRef.current = null;
    scaleRef.current = clamp(scaleRef.current - deltaY * WHEEL_ZOOM_SENSITIVITY, MIN_SCALE, MAX_SCALE);
    markActiveInteraction();
  });

  function finishPointerInteraction(event, { allowClick }) {
    if (!activePointersRef.current.has(event.pointerId) && pointerStateRef.current.pointerId !== event.pointerId) return;

    const wasPinch = pointerStateRef.current.mode === 'pinch' || activePointersRef.current.size > 1;
    activePointersRef.current.delete(event.pointerId);
    markActiveInteraction();

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (wasPinch) {
      resumeDragFromRemainingPointer();
      return;
    }

    if (pointerStateRef.current.pointerId !== event.pointerId) return;

    const { moved, startX, startY, hit, hits } = pointerStateRef.current;
    pointerStateRef.current.active = false;
    pointerStateRef.current.pointerId = null;

    if (!allowClick || moved || Math.hypot(event.clientX - startX, event.clientY - startY) > 5) return;
    selectGlobeCluster(hit, hits);
  }

  function handlePointerUp(event) {
    finishPointerInteraction(event, { allowClick: true });
    event.currentTarget.style.cursor = isHoveringMarkerRef.current ? 'pointer' : 'grab';
  }

  function handlePointerCancel(event) {
    finishPointerInteraction(event, { allowClick: false });
    hoverPointRef.current = null;
    isHoveringMarkerRef.current = false;
    event.currentTarget.style.cursor = 'grab';
    wakeRendererRef.current();
  }

  function handlePointerLeave(event) {
    if (pointerStateRef.current.active) return;
    activePointersRef.current.delete(event.pointerId);
    hoverPointRef.current = null;
    isHoveringMarkerRef.current = false;
    event.currentTarget.style.cursor = 'grab';
    wakeRendererRef.current();
  }

  function selectGlobeCluster(cluster, hits) {
    if (!cluster || !projectedMarkersRef.current.includes(cluster)) return;
    const source = cluster.cluster ?? cluster;
    markActiveInteraction();
    if (source.isApproximate) {
      if (!hits) containerRef.current?.focus({ preventScroll: true });
      const level = getMinimalClusterLevel(scaleRef.current);
      scaleRef.current = [1.42, 2.23, 2.82][level] ?? MAX_SCALE;
      animateToLocation(source.lat, source.lng);
      return;
    }
    animateToLocation(source.lat, source.lng);
    onMarkerClick(markerSelection(source, hits));
  }

  return (
    <div
      ref={containerRef}
      {...globeKeyboardControls('Minimal globe')}
      onKeyDown={event => handleGlobeKey(event, { pan, zoom, reset: () => recenter(flyToTarget) })}
      className={`relative w-full h-full flex items-center justify-center overflow-hidden ${darkMode ? 'aws-globe-bg-dark' : 'aws-globe-bg-light'}`}
      style={{ touchAction: 'none', overscrollBehavior: 'none', cursor: 'grab' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
      onFocus={event => { labelFocusedRef.current = event.target !== event.currentTarget || event.target.matches(':focus-visible'); }}
      onBlur={() => { labelFocusedRef.current = false; wakeRendererRef.current(); }}
    >
      <div className="aws-globe-pattern" />
      <div ref={globeHostRef} className="relative z-10 w-full h-full" />
      <canvas
        ref={markerCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      />
      <div className="pointer-events-none absolute inset-0 z-30" aria-label="Visible globe locations">
        {Array.from({ length: LABEL_POOL_SIZE }, (_, index) => (
          <button
            key={index}
            ref={(element) => {
              labelElementsRef.current[index] = element;
            }}
            type="button"
            className={`minimal-marker-label ${darkMode ? 'minimal-marker-label--dark' : 'minimal-marker-label--light'}`}
            aria-hidden="true"
            tabIndex={-1}
            onClick={(event) => {
              // Pointer activation is handled by the shared drag/pinch surface.
              if (event.detail === 0) selectGlobeCluster(assignedLabelClustersRef.current[index]);
            }}
          >
            <span className="minimal-marker-label__icon" aria-hidden="true" />
            <span className="minimal-marker-label__text" />
          </button>
        ))}
      </div>
    </div>
  );
}
