import { RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { sunPosition } from './sunPosition.js';

// Keep the original globe material and bump map. If either optional texture
// fails, the standard blue marble renderer remains available.
export function mountDaylight(globe) {
  const material = globe.globeMaterial();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const loader = new TextureLoader();
  const previous = material.onBeforeCompile;
  const beforeDraw = material.onBeforeRender;
  const sun = new Vector3();
  const drift = { value: 0 };
  let active = true;
  let lastMinute = -1;
  let lastTime = performance.now();
  let loaded = 0;
  function ready() {
    if (!active || ++loaded !== 2) return;
    material.onBeforeRender = function (...args) {
      beforeDraw.apply(this, args);
      const minute = Math.floor(Date.now() / 60000);
      if (minute !== lastMinute) {
        lastMinute = minute;
        sun.fromArray(sunPosition(new Date()));
      }
      const now = performance.now();
      if (!motion.matches) drift.value = (drift.value + Math.min(now - lastTime, 100) / 480000) % 1;
      lastTime = now;
    };
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, {
        nightMap: { value: night }, cloudMap: { value: clouds },
        solarDirection: { value: sun }, cloudOffset: drift,
      });
      shader.fragmentShader = `
        uniform sampler2D nightMap, cloudMap;
        uniform vec3 solarDirection;
        uniform float cloudOffset;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef USE_MAP
          vec2 angles = (vMapUv - 0.5) * vec2(6.2831853, 3.14159265);
          vec3 surface = vec3(sin(angles.x)*cos(angles.y), sin(angles.y), cos(angles.x)*cos(angles.y));
          float daylight = smoothstep(-0.15, 0.18, dot(surface, solarDirection));
          vec3 lights = texture2D(nightMap, vMapUv).rgb * 1.7 + vec3(.002,.006,.018);
          float cloud = texture2D(cloudMap, vMapUv + vec2(cloudOffset, 0.)).r;
          vec3 day = mix(outgoingLight, vec3(.94), .66 * cloud);
          outgoingLight = mix(lights + outgoingLight * .09 + .025 * cloud, day, daylight);
        #endif
        #include <opaque_fragment>
      `);
    };
    material.needsUpdate = true;
  }
  const night = loader.load('/textures/earth-night.jpg', ready);
  night.colorSpace = SRGBColorSpace;
  const clouds = loader.load('/textures/earth-clouds.jpg', ready);
  clouds.wrapS = RepeatWrapping;
  return () => {
    active = false;
    material.onBeforeRender = beforeDraw;
    material.onBeforeCompile = previous;
    night.dispose();
    clouds.dispose();
  };
}
