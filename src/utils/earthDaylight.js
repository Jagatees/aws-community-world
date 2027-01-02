import { SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { sunPosition } from './sunPosition.js';

// Keep the original globe material and bump map. If the night texture
// fails, the standard blue marble renderer remains available.
export function mountDaylight(globe) {
  return mountMaterialDaylight(globe.globeMaterial());
}

export function mountMaterialDaylight(material, requestRender) {
  const loader = new TextureLoader();
  const previous = material.onBeforeCompile;
  const beforeDraw = material.onBeforeRender;
  const sun = new Vector3();
  let active = true;
  let lastMinute = -1;
  function ready() {
    if (!active) return;
    material.onBeforeRender = function (...args) {
      beforeDraw.apply(this, args);
      const minute = Math.floor(Date.now() / 60000);
      if (minute !== lastMinute) {
        lastMinute = minute;
        sun.fromArray(sunPosition(new Date()));
      }
    };
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, {
        nightMap: { value: night },
        solarDirection: { value: sun },
      });
      shader.fragmentShader = `
        uniform sampler2D nightMap;
        uniform vec3 solarDirection;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef USE_MAP
          vec2 angles = (vMapUv - 0.5) * vec2(6.2831853, 3.14159265);
          vec3 surface = vec3(sin(angles.x)*cos(angles.y), sin(angles.y), cos(angles.x)*cos(angles.y));
          float daylight = smoothstep(-0.15, 0.18, dot(surface, solarDirection));
          vec3 lights = texture2D(nightMap, vMapUv).rgb * 1.7 + vec3(.002,.006,.018);
          outgoingLight = mix(lights + outgoingLight * .09, outgoingLight, daylight);
        #endif
        #include <opaque_fragment>
      `);
    };
    material.needsUpdate = true;
    requestRender?.();
  }
  const night = loader.load('/textures/earth-night.avif', ready);
  night.colorSpace = SRGBColorSpace;
  return () => {
    active = false;
    material.onBeforeRender = beforeDraw;
    material.onBeforeCompile = previous;
    night.dispose();
  };
}
