import { CatmullRomCurve3, Group, Mesh, ShaderMaterial, SphereGeometry, TubeGeometry, Vector3 } from 'three';

// Pair geographically separated overview markers for illustration. No traffic
// or relationship data is inferred. Bound the work even for unclustered events.
function routes(globe, clusters) {
  const points = clusters.slice(0, 100).map(({ lat, lng }) =>
    new Vector3().copy(globe.getCoords(lat, lng, 0.012)));
  const pairs = [];
  const used = new Set();
  for (const a of points) {
    if (used.has(a)) continue;
    const b = points.find(p => !used.has(p) && a.angleTo(p) > 0.55 && a.angleTo(p) < 1.55);
    if (!b) continue;
    used.add(a);
    used.add(b);
    pairs.push([a, b]);
    if (pairs.length === 12) break;
  }
  return pairs;
}

function connection(a, b, index, strength) {
  const angle = a.angleTo(b);
  const path = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    return a.clone().lerp(b, t).setLength(a.length() * (1 + 0.22 * angle * Math.sin(Math.PI * t)));
  });
  const geometry = new TubeGeometry(new CatmullRomCurve3(path), 80, 0.52, 8, false);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { phase: { value: 0 }, strength, blue: { value: index % 2 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float phase, blue, strength;
      varying vec2 vUv;
      void main() {
        float distanceBehind = phase * .41 - vUv.x;
        float head = 1. - smoothstep(.0, .028, abs(distanceBehind));
        float tail = smoothstep(-.02, .0, distanceBehind) * (1. - smoothstep(.0, .42, distanceBehind));
        float fade = smoothstep(.0, .5, phase) * (1. - smoothstep(2.5, 3.6, phase));
        vec3 color = mix(vec3(1., .61, .12), vec3(.15, .81, 1.), blue);
        gl_FragColor = vec4(mix(color, vec3(1.), head), strength * fade * (.32 + .68 * tail + head));
      }`,
  });
  return new Mesh(geometry, material);
}

export function mountEarthEffects(globe, clusters, start, parent = globe.scene()) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const group = new Group();
  const strength = { value: 0 };
  const rim = new Mesh(new SphereGeometry(globe.getGlobeRadius() * 1.002, 128, 80),
    new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `
        varying float edge;
        void main() {
          vec4 p = modelViewMatrix * vec4(position, 1.);
          edge = 1. - max(0., dot(normalMatrix * normal, normalize(-p.xyz)));
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying float edge;
        void main() {
          gl_FragColor = vec4(mix(vec3(.08,.49,1.), vec3(.67,.95,1.), pow(edge, 6.)), .95 * pow(edge, 3.));
        }`,
    }));
  const arcs = new Group();
  let initialized = false;
  group.add(rim, arcs);
  const scene = globe.scene();
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function (...args) {
    previous.apply(this, args);
    const time = (performance.now() - start) / 1000 - 1.65;
    const zoom = (globe.camera().position.length() / globe.getGlobeRadius() - 3.2) / .3;
    strength.value = Math.min(1, zoom, time * 2);
    arcs.visible = !motion.matches && strength.value > 0;
    if (!arcs.visible) return;
    if (!initialized) {
      routes(globe, clusters).forEach(([a, b], i) => arcs.add(connection(a, b, i, strength)));
      initialized = true;
    }
    // The last 1.8 seconds of each cycle are fully transparent.
    arcs.children.forEach((arc, i) => {
      const elapsed = time - i * 0.83;
      const phase = elapsed - 5.4 * Math.floor(elapsed / 5.4);
      arc.visible = phase < 3.6;
      arc.material.uniforms.phase.value = phase;
    });
  };
  parent.add(group);
  return () => {
    scene.onBeforeRender = previous;
    group.removeFromParent();
    group.traverse(obj => {
      obj.geometry?.dispose();
      obj.material?.dispose();
    });
  };
}
