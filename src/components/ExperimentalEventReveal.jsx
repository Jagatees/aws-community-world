import { lazy, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import Globe from 'globe.gl';
import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { createEarthCamera, disposeEarthGlobe, loadEarthTexture } from '../utils/earthGlobe';

const FlatMapScene = lazy(() => import('./FlatMapScene'));

const TOUR_STOPS = [
  {
    city: 'BUEA, CAMEROON',
    event: 'AWS Community Day Cameroon',
    date: '25 JUL 2026',
    type: 'COMMUNITY DAY',
    lat: 4.155,
    lng: 9.242,
  },
  {
    city: 'AHMEDABAD, INDIA',
    event: 'AWS Community Day Ahmedabad',
    date: '25 JUL 2026',
    type: 'DEVOPS EDITION',
    lat: 23.023,
    lng: 72.571,
  },
  {
    city: 'OTTAWA, CANADA',
    event: 'AWS Ottawa Community Day',
    date: '22 AUG 2026',
    type: 'COMMUNITY DAY',
    lat: 45.421,
    lng: -75.697,
  },
  {
    city: 'SINGAPORE',
    event: 'AWS Community Day Singapore',
    date: '22 AUG 2026',
    type: 'FEATURED EVENT',
    lat: 1.352,
    lng: 103.82,
    featured: true,
  },
];

const MAP_STOPS = TOUR_STOPS.map(stop => ({ ...stop, id: stop.city, name: stop.event, location: stop.city }));
const TRAVEL_MS = 1050;
const ACTIVATE_MS = 650;
const CARD_MS = 1050;
const STOP_DURATION = TRAVEL_MS + ACTIVATE_MS + CARD_MS;
const TOUR_DURATION = STOP_DURATION * TOUR_STOPS.length;

function setEventCardContent(element, stop, index) {
  element.dataset.featured = stop.featured ? 'true' : 'false';
  element.querySelector('[data-card-signal]').textContent = `TOUR STOP 0${index + 1}`;
  element.querySelector('[data-card-type]').textContent = stop.type;
  element.querySelector('[data-card-event]').textContent = stop.event;
  element.querySelector('[data-card-city]').textContent = stop.city;
  element.querySelector('[data-card-date]').textContent = stop.date;
}

function createEventCard() {
  const element = document.createElement('article');
  element.className = 'event-reveal__three-card';
  element.setAttribute('aria-live', 'polite');
  element.innerHTML = `
    <div class="event-reveal__three-card-topline">
      <span data-card-signal></span>
      <span data-card-type></span>
    </div>
    <strong data-card-event></strong>
    <span data-card-city></span>
    <small data-card-date></small>
    <i aria-hidden="true"></i>
  `;
  return element;
}

export default function ExperimentalEventReveal({ webGL = true, onRendererError }) {
  const containerRef = useRef(null);
  const globeLayerRef = useRef(null);
  const globeRef = useRef(null);
  const cameraRef = useRef(null);
  const wakeCardRef = useRef(() => {});
  const cardLayerRef = useRef(null);
  const sizeRef = useRef({ width: 1, height: 1 });
  const phaseRef = useRef('idle');
  const [runId, setRunId] = useState(0);
  const startedAt = useRef(0);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [activeStop, setActiveStop] = useState(0);
  const readStop = useEffectEvent(() => activeStop);

  const updatePhase = useCallback((nextPhase) => {
    phaseRef.current = nextPhase;
    wakeCardRef.current();
    setPhase(nextPhase);
  }, []);

  const startReveal = useCallback(() => {
    const globe = globeRef.current;
    const controls = globe?.controls();
    if (controls) controls.autoRotate = false;
    globe?.pointsData([]).ringsData([]);
    startedAt.current = performance.now();
    setRunId((current) => current + 1);
    setRunning(true);
    setActiveStop(0);
    updatePhase('travel');
  }, [updatePhase]);

  useLayoutEffect(() => {
    if (!containerRef.current || (webGL && !globeLayerRef.current) || !cardLayerRef.current) return undefined;

    const container = containerRef.current;
    const globeLayer = globeLayerRef.current;
    const cardLayer = cardLayerRef.current;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateSize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      sizeRef.current = {
        cssWidth: width,
        cssHeight: height,
      };
      globeRef.current?.width(width).height(height);
      wakeCardRef.current();
    };

    updateSize();
    const index = readStop();
    const current = TOUR_STOPS[index];
    const idle = phaseRef.current === 'idle';
    const travelling = phaseRef.current === 'travel';
    const visited = idle ? [] : TOUR_STOPS.slice(0, index + (travelling ? 0 : 1));
    const earthGlobe = webGL ? new Globe(globeLayer, { animateIn: !motion.matches })
      .width(sizeRef.current.cssWidth)
      .height(sizeRef.current.cssHeight)
      .backgroundColor('rgba(0,0,0,0)')
      .showAtmosphere(true)
      .atmosphereColor('#4a90d9')
      .atmosphereAltitude(0.16)
      .enablePointerInteraction(false)
      .showGraticules(false)
      .pointsData(visited.map((stop, i) => ({ ...stop, active: i === index })))
      .pointLat('lat')
      .pointLng('lng')
      .pointColor((event) => event.featured ? '#ffb31a' : '#ff9900')
      .pointAltitude((event) => event.active ? 0.09 : 0.025)
      .pointRadius((event) => event.active ? 0.42 : 0.16)
      .pointsMerge(false)
      .ringsData(idle || travelling || motion.matches ? [] : [current])
      .ringLat('lat')
      .ringLng('lng')
      .ringColor(() => (progress) => `rgba(255, 153, 0, ${Math.max(0, 1 - progress)})`)
      .ringMaxRadius(4.2)
      .ringPropagationSpeed(2.4)
      .ringRepeatPeriod(720)
      .pointOfView(idle ? { lat: 18, lng: 20, altitude: 2.2 }
        : { lat: current.lat, lng: current.lng, altitude: 2.05 }) : null;

    const releaseTexture = earthGlobe && loadEarthTexture(earthGlobe, onRendererError);
    const globeControls = earthGlobe?.controls();
    if (globeControls) {
      globeControls.autoRotateSpeed = 0.35;
      globeControls.enablePan = false;
      globeControls.enableZoom = false;
      globeControls.enableRotate = false;
      globeControls.enableDamping = true;
      globeControls.dampingFactor = 0.08;
    }
    if (earthGlobe) {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      earthGlobe.renderer().setPixelRatio(pixelRatio);
      earthGlobe.postProcessingComposer().setPixelRatio(pixelRatio);
    }
    globeRef.current = earthGlobe;
    cameraRef.current = earthGlobe && createEarthCamera(earthGlobe);
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    const cssScene = new THREE.Scene();
    const cssCamera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    cssCamera.position.set(0, 0, 12.5);
    const cssRenderer = new CSS3DRenderer();
    cssRenderer.domElement.className = 'event-reveal__three-stage';
    cardLayer.append(cssRenderer.domElement);

    const cardElement = createEventCard();
    setEventCardContent(cardElement, current, index);
    const cardObject = new CSS3DObject(cardElement);
    cardObject.position.set(4.6, 0.25, -2);
    cardObject.rotation.y = -0.65;
    cardObject.scale.setScalar(0.004);
    cssScene.add(cardObject);

    let animationFrame = 0;
    let previousTime = performance.now();
    const wake = () => {
      if (!animationFrame && !document.hidden) animationFrame = requestAnimationFrame(renderCssScene);
    };
    const renderCssScene = (time) => {
      animationFrame = 0;
      if (document.hidden) return;
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      previousTime = time;
      const width = sizeRef.current.cssWidth || 1;
      const height = sizeRef.current.cssHeight || 1;
      const isMobile = width < 680;
      const isCompact = width < 1000;
      const cardVisible = phaseRef.current === 'card' || phaseRef.current === 'featured';
      const targetX = isMobile ? 0 : isCompact ? 3 : 4.25;
      const targetY = isMobile ? -2.65 : 0.4;
      const targetZ = cardVisible ? 1.1 : -2;
      const targetScale = cardVisible ? (isMobile ? 0.0069 : isCompact ? 0.0063 : 0.0082) : 0.0035;

      const cardAriaHidden = cardVisible ? 'false' : 'true';
      if (cardElement.getAttribute('aria-hidden') !== cardAriaHidden) {
        cardElement.setAttribute('aria-hidden', cardAriaHidden);
      }

      const approach = (value, target, speed) => {
        if (motion.matches || Math.abs(value - target) < 0.00001) return target;
        wake();
        return THREE.MathUtils.damp(value, target, speed, delta);
      };
      cardObject.position.x = approach(cardObject.position.x, targetX, 6.5);
      cardObject.position.y = approach(cardObject.position.y, targetY, 6.5);
      cardObject.position.z = approach(cardObject.position.z, targetZ, 6.5);
      cardObject.rotation.y = approach(cardObject.rotation.y, cardVisible ? -0.08 : -0.72, 7);
      cardObject.scale.setScalar(approach(cardObject.scale.x, targetScale, 7));
      cardElement.style.opacity = String(approach(Number(cardElement.style.opacity || 0), cardVisible ? 1 : 0, 9));

      cssCamera.aspect = width / height;
      cssCamera.position.z = isMobile ? 14.5 : 12.5;
      cssCamera.updateProjectionMatrix();
      cssRenderer.setSize(width, height);
      cssRenderer.render(cssScene, cssCamera);
    };
    const updateMotion = () => {
      if (globeControls) globeControls.autoRotate = phaseRef.current === 'idle' && !motion.matches;
      earthGlobe?.pointsTransitionDuration(motion.matches ? 0 : 500);
      if (motion.matches) earthGlobe?.ringsData([]);
      wake();
    };
    wakeCardRef.current = wake;
    document.addEventListener('visibilitychange', wake);
    motion.addEventListener('change', updateMotion);
    updateMotion();

    const handleCardUpdate = (event) => {
      setEventCardContent(cardElement, TOUR_STOPS[event.detail], event.detail);
    };
    container.addEventListener('event-stop-change', handleCardUpdate);

    return () => {
      cancelAnimationFrame(animationFrame);
      wakeCardRef.current = () => {};
      document.removeEventListener('visibilitychange', wake);
      motion.removeEventListener('change', updateMotion);
      container.removeEventListener('event-stop-change', handleCardUpdate);
      resizeObserver.disconnect();
      cameraRef.current?.destroy();
      cameraRef.current = null;
      releaseTexture?.();
      if (earthGlobe) disposeEarthGlobe(earthGlobe);
      globeRef.current = null;
      if (earthGlobe) globeLayer.replaceChildren();
      cssScene.remove(cardObject);
      cardLayer.replaceChildren();
    };
  }, [webGL, onRendererError]);

  useEffect(() => {
    containerRef.current?.dispatchEvent(new CustomEvent('event-stop-change', { detail: activeStop }));
  }, [activeStop]);

  useEffect(() => {
    if (!runId) return undefined;

    // Keep one deadline relative to the original start. Reattaching effects
    // during graphics recovery must not replay earlier stops.
    let timer;
    let hiddenAt = null;
    const advance = () => {
      const elapsed = performance.now() - startedAt.current;
      const done = elapsed >= TOUR_DURATION;
      const index = Math.min(Math.floor(elapsed / STOP_DURATION), TOUR_STOPS.length - 1);
      const stop = TOUR_STOPS[index];
      const local = elapsed - index * STOP_DURATION;
      const travel = local < TRAVEL_MS;
      const activate = local < TRAVEL_MS + ACTIVATE_MS;
      setActiveStop(index);
      updatePhase(done ? 'complete' : travel ? 'travel' : activate ? 'activate' : stop.featured ? 'featured' : 'card');
      const globe = globeRef.current;
      if (travel) {
        globe?.ringsData([]);
        cameraRef.current?.flyTo({ lat: stop.lat, lng: stop.lng, altitude: 2.05 }, TRAVEL_MS - local);
      } else {
        const visited = TOUR_STOPS.slice(0, index + 1).map((event, i) => ({ ...event, active: i === index }));
        globe?.pointsData(visited).ringsData(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? [] : [stop]);
      }
      if (done) {
        setRunning(false);
        return;
      }
      const next = travel ? TRAVEL_MS : activate ? TRAVEL_MS + ACTIVATE_MS : STOP_DURATION;
      timer = window.setTimeout(advance, Math.ceil(next - local));
    };

    const syncVisibility = () => {
      window.clearTimeout(timer);
      if (document.hidden) hiddenAt = performance.now();
      else if (phaseRef.current !== 'complete') {
        if (hiddenAt !== null) startedAt.current += performance.now() - hiddenAt;
        hiddenAt = null;
        timer = window.setTimeout(advance, 0);
      }
    };
    document.addEventListener('visibilitychange', syncVisibility);
    syncVisibility();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, [runId, updatePhase]);

  const stop = TOUR_STOPS[activeStop];
  const atStop = phase === 'activate' || phase === 'card' || phase === 'featured' || phase === 'complete';

  return (
    <section
      ref={containerRef}
      className={`event-reveal event-reveal--${phase}`}
      aria-label="Cinematic AWS event globe experiment"
    >
      <div className="event-reveal__atmosphere" aria-hidden="true" />
      <div className="event-reveal__earth" aria-hidden="true" inert>
        {webGL ? <div ref={globeLayerRef} /> : <FlatMapScene category="community-days" lightweight darkMode hideControls
          members={MAP_STOPS} flyToTarget={phase === 'idle' ? null : stop} onMarkerClick={() => {}} />}
      </div>
      <div className="event-reveal__vignette" aria-hidden="true" />

      <div key={`beacon-${activeStop}-${runId}`} className="event-reveal__beacon" aria-hidden="true">
        <span className="event-reveal__beam" />
        <span className="event-reveal__pulse event-reveal__pulse--one" />
        <span className="event-reveal__pulse event-reveal__pulse--two" />
        <span className="event-reveal__spark event-reveal__spark--one" />
        <span className="event-reveal__spark event-reveal__spark--two" />
        <span className="event-reveal__spark event-reveal__spark--three" />
      </div>

      <div ref={cardLayerRef} className="event-reveal__three-layer" />

      <div className="event-reveal__journey" aria-live="polite">
        <span>{running ? `STOP 0${activeStop + 1} / 04` : phase === 'complete' ? 'TOUR COMPLETE' : 'GLOBAL EVENT TOUR'}</span>
        <strong>{running || phase === 'complete' ? stop.city : 'FOUR EVENTS. ONE GLOBE.'}</strong>
        <i className={atStop ? 'is-live' : ''}>{atStop ? stop.date : phase === 'travel' ? 'TRAVELLING' : 'READY'}</i>
      </div>

      <div key={`title-${runId}`} className="event-reveal__title">
        <span>FEATURED EVENT</span>
        <strong>AWS COMMUNITY DAY</strong>
        <em>SINGAPORE</em>
        <small>22 AUGUST 2026</small>
      </div>

      <div className="event-reveal__controls">
        <button type="button" onClick={startReveal} disabled={running}>
          <span aria-hidden="true">{running ? '•••' : '▶'}</span>
          {running ? 'Touring events' : phase === 'complete' ? 'Replay event tour' : 'Start event tour'}
        </button>
        <small>Events light up as the globe arrives</small>
      </div>
    </section>
  );
}
