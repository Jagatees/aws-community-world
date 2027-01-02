import { SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { sunPosition } from './sunPosition.js';

// Keep the original globe material and bump map. If the night texture
// fails, the standard blue marble renderer remains available.
export function mountDaylight(globe, requestRender) {
  return mountMaterialDaylight(globe.globeMaterial(), requestRender);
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
      // SphereGeometry's local normal is the unit surface position. Align
      // its axes with sunPosition once per vertex instead of reconstructing
      // latitude and longitude with trigonometry at every fragment.
      shader.vertexShader = `
        uniform vec3 solarDirection;
        varying float solarIncidence;
      ` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        solarIncidence = dot(vec3(-normal.z, normal.y, normal.x), solarDirection);
      `);
      shader.fragmentShader = `
        uniform sampler2D nightMap;
        varying float solarIncidence;
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef USE_MAP
          float daylight = smoothstep(-0.15, 0.18, solarIncidence);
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
