import {
  AmbientLight, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial,
  OrthographicCamera, Points, Scene, ShaderMaterial, SphereGeometry,
  Vector3, WebGLRenderer,
} from 'three';
import { mountEarthEffects } from './earthEffects';
import { mountMaterialDaylight } from './earthDaylight';
import { loadEarthSurface } from './earthGlobe';

const RADIUS = 100;

// The sphere's zero meridian faces +X. Keep the same axes as the homepage
// label projection and the mobile handoff into the interactive globe.
function coordinates(lat, lng, altitude = 0) {
  return new Vector3().setFromSphericalCoords(
    RADIUS * (1 + altitude), (90 - lat) * Math.PI / 180, (90 + lng) * Math.PI / 180,
  );
}

function createPins(markers) {
  const geometry = new BufferGeometry().setFromPoints(
    markers.map(({ location: [lat, lng] }) => coordinates(lat, lng, .003)),
  );
  geometry.setAttribute('tint', new Float32BufferAttribute(markers.flatMap(m => m.color ?? [1, .6, .04]), 3));
  geometry.setAttribute('diameter', new Float32BufferAttribute(markers.map(m => m.size), 1));
  const material = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { radius: { value: 1 } },
    vertexShader: `
      attribute vec3 tint;
      attribute float diameter;
      uniform float radius;
      varying vec3 color;
      varying float visible;
      void main() {
        color = tint;
        visible = smoothstep(.025, .18, (normalMatrix * normalize(position)).z);
        gl_PointSize = max(6., radius * diameter);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 color;
      varying float visible;
      void main() {
        float d = 2. * length(gl_PointCoord - .5);
        gl_FragColor = vec4(mix(color, vec3(.02,.06,.1), smoothstep(.64,.84,d)), visible * (1. - smoothstep(.85,1.,d)));
      }`,
  });
  const pins = new Points(geometry, material);
  pins.renderOrder = 1;
  return pins;
}

export function mountHomeEarth(host, markers, requestRender, onFailure) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 3000);
  camera.position.z = 2000;
  const surface = new Mesh(new SphereGeometry(RADIUS, 128, 80), new MeshLambertMaterial());
  const pins = createPins(markers);
  const key = new DirectionalLight(0xfff8ee, 1.8);
  key.position.set(-1, 1, 2);
  camera.add(key);
  scene.add(new AmbientLight(0xe0efff, 1.8), camera);
  // Rotate the globe and arcs together while keeping the camera light fixed.
  const earth = new Group();
  earth.add(surface, pins);
  scene.add(earth);
  const disposeEffects = mountEarthEffects({
    getGlobeRadius: () => RADIUS, getCoords: coordinates, scene: () => scene, camera: () => camera,
  }, markers.map(({ location: [lat, lng] }) => ({ lat, lng })), performance.now(), earth);
  const disposeDaylight = mountMaterialDaylight(surface.material, requestRender);
  const disposeSurface = loadEarthSurface(surface.material, onFailure, requestRender);
  host.append(renderer.domElement);

  return {
    resize({ width, height }, scale, offsetRatio) {
      const radius = height * scale * .4;
      if (renderer.domElement.width !== width || renderer.domElement.height !== height) {
        renderer.setSize(width, height, false);
      }
      const unit = RADIUS / radius;
      const y = scale * height * offsetRatio / 2;
      host.style.background = `radial-gradient(circle ${radius / height * host.clientHeight}px at 50% ${50 + y / height * 100}%, transparent 96%, #1c87ff73 100%, #005AFF12 107%, transparent 110%)`;
      camera.left = -width * unit / 2;
      camera.right = -camera.left;
      camera.top = (height / 2 + y) * unit;
      camera.bottom = (y - height / 2) * unit;
      camera.updateProjectionMatrix();
      pins.material.uniforms.radius.value = radius;
    },
    update(phi, theta) {
      earth.rotation.set(theta, phi, 0);
      renderer.render(scene, camera);
    },
    destroy() {
      disposeDaylight();
      disposeEffects();
      disposeSurface();
      for (const mesh of [surface, pins]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
