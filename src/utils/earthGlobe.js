import { SRGBColorSpace, TextureLoader } from 'three';
import { LOAD_TIMEOUT_MS } from './loadErrors';

// globe.gl waits indefinitely for globeImageUrl on a failed request. Load
// the local texture explicitly so a missing image can use the backup map.
export function loadEarthTexture(globe, onFailure) {
  const dispose = loadEarthSurface(globe.globeMaterial(), onFailure ?? (() => globe.showGraticules(true)));
  globe.bumpImageUrl('/textures/earth-topology.png');
  return dispose;
}

export function loadEarthSurface(material, onFailure, requestRender) {
  let pending = true;
  const fail = () => {
    if (!pending) return;
    pending = false;
    window.clearTimeout(timeout);
    onFailure();
  };
  const timeout = window.setTimeout(fail, LOAD_TIMEOUT_MS);
  material.color.set(0x193952);
  const texture = new TextureLoader().load('/textures/earth-blue-marble.avif', image => {
    if (!pending) return;
    pending = false;
    window.clearTimeout(timeout);
    image.colorSpace = SRGBColorSpace;
    material.color.set(0xffffff);
    material.map = image;
    material.needsUpdate = true;
    requestRender?.();
  }, undefined, fail);
  return () => {
    pending = false;
    window.clearTimeout(timeout);
    texture.dispose();
  };
}

export function disposeEarthGlobe(globe) {
  const renderer = globe.renderer();
  globe.controls()?.dispose();
  globe.postProcessingComposer()?.dispose();
  globe._destructor();
  renderer.dispose();
  if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
}

// The library queues camera tweens. Own one flight so a new selection, drag,
// wheel event or reduced-motion change can interrupt an in-progress flight.
export function createEarthCamera(globe) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const controls = globe.controls();
  let frame = null;
  let target = null;
  const cancel = () => {
    cancelAnimationFrame(frame);
    frame = null;
    target = null;
  };
  const finish = () => {
    if (target) globe.pointOfView(target);
    cancel();
  };
  const updateMotion = () => {
    controls.enableDamping = !motion.matches;
    if (motion.matches) finish();
  };
  const updateVisibility = () => {
    if (document.hidden) globe.pauseAnimation();
    else globe.resumeAnimation();
  };
  document.addEventListener('visibilitychange', updateVisibility);
  if (document.hidden) updateVisibility();
  controls.addEventListener('start', cancel);
  motion.addEventListener('change', updateMotion);
  updateMotion();

  return {
    cancel,
    flyTo(next, duration) {
      cancel();
      target = next;
      if (motion.matches || !duration) return finish();
      const start = globe.pointOfView();
      const lngDelta = ((next.lng - start.lng + 540) % 360) - 180;
      const startTime = performance.now();
      const tick = time => {
        const progress = Math.max(0, (time - startTime) / duration);
        if (progress >= 1) return finish();
        const t = progress < 0.5 ? 4 * progress ** 3 : 1 - 4 * (1 - progress) ** 3;
        globe.pointOfView({
          lat: start.lat + (next.lat - start.lat) * t,
          lng: start.lng + lngDelta * t,
          altitude: start.altitude + (next.altitude - start.altitude) * t,
        });
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    },
    destroy() {
      cancel();
      controls.removeEventListener('start', cancel);
      motion.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
    },
  };
}
