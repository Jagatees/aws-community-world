import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const MODELS = '/models/city/';
const MAX_VISITORS = 256;
const MAX_BITS = 420;
const FOV = 30;
const VIEW = new THREE.Vector3(0.12, 0.68, 0.72).normalize();
const DISTRICT_COLORS = { photo: 0xff8fab, tickets: 0x6fd0ff, crowd: 0xffc857 };
const CONFETTI = ['#ff5d8f', '#ffd23f', '#4ee0c1', '#5aa9ff', '#b388ff', '#ff9d4d'].map(c => new THREE.Color(c));
const WHITE = new THREE.Color(1, 1, 1);
const RED = new THREE.Color(1, 0.16, 0.12), JAMMED = new THREE.Color(2.6, 1.1, 0.5);

const easeBack = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const hash = text => [...String(text)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

function disposeObject(root) {
  root?.traverse(child => {
    child.geometry?.dispose();
    for (const material of [child.material].flat()) {
      if (!material) continue;
      material.map?.dispose();
      material.dispose();
    }
    if (child.isInstancedMesh) child.dispose();
    child.shadow?.dispose?.();
  });
}

const standard = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...extra });

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  result.castShadow = result.receiveShadow = true;
  return result;
}

// Stand-ins used when a GLB is missing or broken.
function fallbackModel(name) {
  const group = new THREE.Group();
  if (name === 'island') {
    group.add(
      mesh(new THREE.CylinderGeometry(13.6, 12.8, 0.8, 40), standard(0x83cf6d), 0, -0.4, 0),
      mesh(new THREE.CylinderGeometry(12.8, 9, 2.2, 14), standard(0xb98a62, { flatShading: true }), 0, -1.9, 0),
      mesh(new THREE.ConeGeometry(9, 6, 11).rotateX(Math.PI), standard(0x8d6a55, { flatShading: true }), 0, -6, 0),
    );
  } else if (name === 'pad') {
    group.add(mesh(new THREE.CylinderGeometry(1.45, 1.55, 0.2, 28), standard(0xf3ead8), 0, 0.1, 0));
  } else if (name === 'kiro') {
    const skin = standard(0xffffff, { emissive: 0x8f6bff, emissiveIntensity: 0.22 });
    group.add(mesh(new THREE.CapsuleGeometry(0.46, 0.5, 6, 16), skin, 0, 0.8, 0));
    for (const x of [-0.28, 0, 0.28]) group.add(mesh(new THREE.ConeGeometry(0.16, 0.36, 10).rotateX(Math.PI), skin, x, 0.16, 0));
    const eye = standard(0x17142b);
    for (const x of [-0.14, 0.18]) group.add(mesh(new THREE.SphereGeometry(0.075, 10, 10), eye, x, 0.98, 0.43));
  } else if (name === 'visitor') {
    group.add(
      mesh(new THREE.CapsuleGeometry(0.17, 0.18, 4, 10), standard(0x4f8dfd), 0, 0.27, 0),
      mesh(new THREE.SphereGeometry(0.15, 12, 10), standard(0xffd7b0), 0, 0.62, 0),
    );
  } else if (name.startsWith('district-')) {
    const color = DISTRICT_COLORS[name.slice(9)] || 0xc4a7ff;
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2, height = 0.9 + (i % 4) * 0.55;
      const x = Math.cos(angle) * 12.4, z = Math.sin(angle) * 12.4;
      group.add(mesh(new THREE.CylinderGeometry(0.16, 0.22, height, 8), standard(0x9c7457), x, height / 2, z));
      group.add(mesh(new THREE.IcosahedronGeometry(0.75, 0), standard(color, { flatShading: true }), x, height + 0.5, z));
    }
  } else {
    const color = new THREE.Color().setHSL((hash(name) % 360) / 360, 0.6, 0.58);
    group.add(mesh(new THREE.BoxGeometry(2.2, 2, 2.2), standard(color), 0, 1.2, 0));
    group.add(mesh(new THREE.BoxGeometry(2.4, 0.25, 2.4), standard(0xfff3d6), 0, 2.3, 0));
  }
  return group;
}

function chevronTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#2b2f6b';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 11;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(24, 16); ctx.lineTo(42, 32); ctx.lineTo(24, 48); ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Renders Cloud City into `host` and positions the HTML elements in `overlay`
 * that carry a data-anchor attribute ("node:id", "top:id", "district:id").
 * Returns null when WebGL cannot start.
 */
export function createCityScene(host, overlay, { onPick, onUnavailable, onRestored }) {
  let contextLost = false;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch { return null; }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let calm = motion.matches, disposed = false, frame = 0, last = 0, time = 0, inView = true, dirty = true;
  let view = { mode: 'map', districts: [], pads: [], placed: {}, links: [], requests: [] };
  let width = 1, height = 1, frameKey = '', nodes = new Map(), stormLevel = 0;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 600);
  const hemi = new THREE.HemisphereLight(0xe8f4ff, 0x8a7a66, 1.7);
  const sun = new THREE.DirectionalLight(0xfff0d2, 2.3);
  sun.position.set(-12, 24, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 4, far: 70 });
  scene.add(hemi, sun);

  // ---- models -------------------------------------------------------------
  const loader = new GLTFLoader();
  const cache = new Map();
  function load(name) {
    if (!cache.has(name)) {
      cache.set(name, loader.loadAsync(`${MODELS}${name}.glb`)
        .then(gltf => gltf.scene, () => fallbackModel(name))
        .then(root => {
          root.traverse(child => { if (child.isMesh) child.castShadow = child.receiveShadow = true; });
          if (disposed) disposeObject(root);
          return root;
        }));
    }
    return cache.get(name);
  }
  /** Adds a copy of a model to `parent` once loaded, unless the parent has left the scene. */
  function attach(parent, name, done) {
    load(name).then(source => {
      if (disposed || parent.userData.gone) return;
      const copy = source.clone(true);
      parent.add(copy);
      done?.(copy);
      dirty = true;
      schedule();
    });
  }

  // ---- level groups -------------------------------------------------------
  const world = new THREE.Group(), mapGroup = new THREE.Group();
  scene.add(world, mapGroup);
  const island = new THREE.Group(), district = new THREE.Group(), roadGroup = new THREE.Group();
  world.add(island, district, roadGroup);
  attach(island, 'island');
  let districtName = '';

  const clouds = new THREE.Group();
  const cloudGeometry = new THREE.IcosahedronGeometry(1, 1);
  const cloudMaterial = standard(0xffffff, { flatShading: true, emissive: 0xbfd4ff, emissiveIntensity: 0.25 });
  for (let i = 0; i < 9; i++) {
    const cloud = new THREE.Group();
    [[0, 0, 0, 1.5], [1.4, -0.2, 0.2, 1], [-1.4, -0.25, -0.1, 1.1]].forEach(([x, y, z, s]) => {
      const puff = new THREE.Mesh(cloudGeometry, cloudMaterial);
      puff.position.set(x, y, z); puff.scale.set(s, s * 0.7, s);
      cloud.add(puff);
    });
    cloud.userData = { angle: (i / 9) * Math.PI * 2, radius: 20 + (i % 3) * 3.5, y: -5 + (i % 4) * 1.1 };
    clouds.add(cloud);
  }
  scene.add(clouds);

  // Entry gate for visitors.
  const gate = new THREE.Group();
  const gatePaint = standard(0x7b61ff, { emissive: 0x4a2fd0, emissiveIntensity: 0.35 });
  gate.add(
    mesh(new THREE.TorusGeometry(1.15, 0.2, 10, 28, Math.PI), gatePaint, 0, 0.5, 0),
    mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 10), gatePaint, -1.15, 0.27, 0),
    mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 10), gatePaint, 1.15, 0.27, 0),
    mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.12, 30), standard(0xffe7a8), 0, 0.06, 0),
  );
  world.add(gate);

  const ringGeometry = new THREE.RingGeometry(1.65, 1.92, 40).rotateX(-Math.PI / 2);
  const hitGeometry = new THREE.CylinderGeometry(1.8, 1.8, 3, 12);
  const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const pads = new Map();

  function makePad(id) {
    const group = new THREE.Group(), base = new THREE.Group(), building = new THREE.Group();
    const ring = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    ring.position.y = 0.26;
    const hit = new THREE.Mesh(hitGeometry, hitMaterial);
    hit.position.y = 1.4;
    hit.userData.node = id;
    group.add(base, building, ring, hit);
    if (id !== 'users') attach(base, 'pad');
    world.add(group);
    return { group, base, building, ring, hit, service: null, born: 0, height: 0.4, materials: [] };
  }

  function clearBuilding(pad) {
    for (const child of pad.building.children) child.userData.gone = true;
    pad.building.clear();
    pad.materials.forEach(material => material.dispose());
    pad.materials = [];
    pad.height = 0.4;
  }

  function setBuilding(pad, service) {
    clearBuilding(pad);
    pad.service = service;
    if (!service) return;
    const holder = new THREE.Group();
    pad.building.add(holder);
    holder.scale.setScalar(0.001);
    attach(holder, service, copy => {
      // Own materials so one jammed building can glow red on its own.
      copy.traverse(child => {
        if (!child.isMesh) return;
        const own = [child.material].flat().map(material => {
          const result = material.clone();
          result.userData = { emissive: result.emissive?.clone(), intensity: result.emissiveIntensity };
          pad.materials.push(result);
          return result;
        });
        child.material = Array.isArray(child.material) ? own : own[0];
      });
      pad.height = new THREE.Box3().setFromObject(copy).getSize(new THREE.Vector3()).y + 0.2;
      pad.born = time;
      burst(pad.group.position.x, 0.6, pad.group.position.z, 18, 4, 0.7);
    });
  }

  // ---- roads --------------------------------------------------------------
  const chevrons = chevronTexture();
  const roadMaterial = new THREE.MeshBasicMaterial({ map: chevrons, color: 0xffffff, toneMapped: false });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0x6fe7ff, transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false });
  let roadKey = '';

  function laneShift(from, to) {
    return view.links.some(([a, b]) => a === to && b === from) ? 0.34 : 0;
  }
  function segment(from, to) {
    const a = nodes.get(from), b = nodes.get(to);
    if (!a || !b) return null;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    const shift = laneShift(from, to), nx = -dz / length, nz = dx / length;
    return { x: a.x + nx * shift, z: a.z + nz * shift, dx, dz, length, nx, nz };
  }
  function buildRoads() {
    roadGroup.children.forEach(road => road.children.forEach(part => part.geometry.dispose()));
    roadGroup.clear();
    for (const [from, to] of view.links) {
      const s = segment(from, to);
      if (!s) continue;
      const length = Math.max(0.6, s.length - 2.4);
      const road = new THREE.Group();
      road.position.set(s.x + s.dx / 2, 0, s.z + s.dz / 2);
      road.rotation.y = -Math.atan2(s.dz, s.dx);
      const surface = new THREE.PlaneGeometry(length, 0.56).rotateX(-Math.PI / 2);
      const uv = surface.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * Math.round(Math.max(1, length / 0.8)));
      const lane = new THREE.Mesh(surface, roadMaterial);
      lane.position.y = 0.09;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(length + 0.3, 0.96).rotateX(-Math.PI / 2), glowMaterial);
      glow.position.y = 0.06;
      road.add(glow, lane);
      roadGroup.add(road);
    }
  }

  // ---- visitors -----------------------------------------------------------
  const visitorParts = [];
  load('visitor').then(source => {
    if (disposed) return;
    source.updateMatrixWorld(true);
    source.traverse(child => {
      if (!child.isMesh) return;
      const part = new THREE.InstancedMesh(child.geometry.clone().applyMatrix4(child.matrixWorld), child.material, MAX_VISITORS);
      part.count = 0;
      part.castShadow = true;
      part.frustumCulled = false;
      for (let i = 0; i < MAX_VISITORS; i++) part.setColorAt(i, WHITE);
      visitorParts.push(part);
      world.add(part);
    });
  });
  const walkers = new Map();
  const dummy = new THREE.Object3D();
  let visitorCount = 0;
  function putVisitor(x, y, z, heading, red) {
    if (visitorCount >= MAX_VISITORS) return;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, heading, 0);
    dummy.scale.setScalar(1.25);
    dummy.updateMatrix();
    for (const part of visitorParts) {
      part.setMatrixAt(visitorCount, dummy.matrix);
      part.setColorAt(visitorCount, red ? JAMMED : WHITE);
    }
    visitorCount++;
  }
  function moveVisitors(dt) {
    visitorCount = 0;
    const alive = new Set();
    for (const request of view.requests) {
      const s = segment(request.from, request.to);
      if (!s) continue;
      alive.add(request.key);
      let walker = walkers.get(request.key);
      const leg = `${request.from}>${request.to}`;
      if (!walker || walker.leg !== leg) walkers.set(request.key, walker = { leg, t: request.t });
      walker.t += (request.t - walker.t) * Math.min(1, dt * 18);
      const seed = hash(request.key), jammed = request.status === 'jammed';
      let t = walker.t, side = ((seed % 5) - 2) * 0.09, x = 0;
      if (jammed) {
        t = Math.min(t, 1 - (1.5 + (seed % 7) * 0.32) / s.length);
        side = ((seed % 5) - 2) * 0.28;
        if (!calm) x = Math.sin(time * 28 + seed) * 0.07;
      }
      const hop = calm || jammed ? 0 : Math.abs(Math.sin(time * 9 + seed)) * 0.16;
      putVisitor(s.x + s.dx * t + s.nx * side + x, 0.1 + hop, s.z + s.dz * t + s.nz * side, Math.atan2(s.dx, s.dz), jammed);
    }
    for (const key of walkers.keys()) if (!alive.has(key)) walkers.delete(key);
    const entry = nodes.get('users');
    if (view.mode === 'level' && entry) {
      for (let i = 0; i < 5; i++) {
        const angle = i * 1.256 + 0.5;
        const hop = calm ? 0 : Math.max(0, Math.sin(time * 3 + i * 2)) * 0.18;
        putVisitor(entry.x + Math.cos(angle) * 0.75, 0.12 + hop, entry.z + Math.sin(angle) * 0.7 + 0.15, angle, view.jam?.at === 'users');
      }
    }
    for (const part of visitorParts) {
      part.count = visitorCount;
      part.instanceMatrix.needsUpdate = true;
      part.instanceColor.needsUpdate = true;
    }
  }

  // ---- Kiro ---------------------------------------------------------------
  const kiro = new THREE.Group();
  attach(kiro, 'kiro');
  kiro.scale.setScalar(1.4);
  world.add(kiro);
  const kiroTarget = new THREE.Vector3();

  // ---- confetti, sparks and dust ------------------------------------------
  const bitMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 0.18), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), MAX_BITS);
  bitMesh.frustumCulled = false;
  for (let i = 0; i < MAX_BITS; i++) bitMesh.setColorAt(i, WHITE);
  bitMesh.count = 0;
  scene.add(bitMesh);
  let bits = [], shows = [];
  function burst(x, y, z, count, speed, life, color) {
    if (calm) return;
    for (let i = 0; i < count && bits.length < MAX_BITS; i++) {
      const angle = Math.random() * Math.PI * 2, lift = Math.random() * 2 - 0.4, power = speed * (0.5 + Math.random() * 0.6);
      bits.push({
        x, y, z, vx: Math.cos(angle) * power, vy: lift * power, vz: Math.sin(angle) * power,
        life: life * (0.7 + Math.random() * 0.6), spin: Math.random() * 9,
        color: color || CONFETTI[(Math.random() * CONFETTI.length) | 0],
      });
    }
  }
  function celebrate() {
    for (let i = 0; i < 7; i++) {
      shows.push({ at: time + i * 0.42, x: (Math.random() - 0.5) * 16, y: 5 + Math.random() * 4, z: (Math.random() - 0.5) * 10, color: CONFETTI[i % CONFETTI.length] });
    }
    burst(0, 7, 0, 160, 8, 2.6);
  }
  function moveBits(dt) {
    shows = shows.filter(show => {
      if (show.at > time) return true;
      burst(show.x, show.y, show.z, 46, 6, 1.5, show.color);
      return false;
    });
    bits = bits.filter(bit => (bit.life -= dt) > 0);
    bits.forEach((bit, i) => {
      bit.vy -= 7 * dt;
      const drag = 1 - dt * 1.3;
      bit.vx *= drag; bit.vy *= drag; bit.vz *= drag;
      bit.x += bit.vx * dt; bit.y += bit.vy * dt; bit.z += bit.vz * dt;
      dummy.position.set(bit.x, bit.y, bit.z);
      dummy.rotation.set(time * bit.spin, time * bit.spin * 0.7, bit.spin);
      dummy.scale.setScalar(Math.min(1, bit.life * 2));
      dummy.updateMatrix();
      bitMesh.setMatrixAt(i, dummy.matrix);
      bitMesh.setColorAt(i, bit.color);
    });
    bitMesh.count = bits.length;
    bitMesh.instanceMatrix.needsUpdate = true;
    bitMesh.instanceColor.needsUpdate = true;
  }

  // ---- island map ---------------------------------------------------------
  const districtHit = new THREE.CylinderGeometry(5.5, 5.5, 3, 12);
  let mapKey = '';
  const mapSpots = new Map();
  function buildMap() {
    const portrait = width < 540 || width / height < 1.15;
    const key = `${portrait}|${view.districts.map(d => `${d.id}:${d.locked}`)}`;
    if (key === mapKey) return;
    mapKey = key;
    mapGroup.traverse(child => { child.userData.gone = true; });
    mapGroup.clear();
    mapSpots.clear();
    view.districts.forEach((item, index) => {
      const offset = index - (view.districts.length - 1) / 2;
      const group = new THREE.Group();
      group.position.set(portrait ? (index % 2 ? 4.5 : -4.5) : offset * 15, 0, portrait ? offset * 13.5 : (index % 2 ? 3 : -1));
      const mini = new THREE.Group();
      mini.scale.setScalar(0.4);
      attach(mini, 'island');
      attach(mini, `district-${item.id}`);
      const landmark = new THREE.Group();
      landmark.scale.setScalar(item.locked ? 1.1 : 1.7);
      attach(landmark, item.landmark);
      group.add(mini, landmark);
      const hit = new THREE.Mesh(districtHit, hitMaterial);
      hit.userData.district = item.id;
      group.add(hit);
      mapGroup.add(group);
      mapSpots.set(item.id, group);
    });
    frameKey = '';
  }

  // ---- camera -------------------------------------------------------------
  const target = new THREE.Vector3();
  const corner = new THREE.Vector3();
  function fit() {
    const points = [];
    const add = (x, z, spread, tall) => {
      for (const dx of [-spread, spread]) for (const dz of [-spread, spread]) points.push([x + dx, 0, z + dz]);
      points.push([x, tall, z]);
    };
    if (view.mode === 'map') for (const spot of mapSpots.values()) add(spot.position.x, spot.position.z, 6, 5);
    else {
      for (const node of view.frameNodes || []) add(node.x, node.z, 1.9, 4.2);
      // Wide screens have room to show the island floating around the district.
      if (width >= 700) {
        for (const x of [-13, 13]) for (const z of [-11, 10]) points.push([x, 0, z]);
        points.push([0, 5, -15], [0, -2.5, 13]);
      }
    }
    if (!points.length) add(0, 0, 11, 3);
    const narrow = width < 600;
    const limit = { left: -1 + (narrow ? 0.03 : 0.07), right: 1 - (narrow ? 0.03 : 0.07), bottom: !narrow ? -0.88 : view.mode === 'map' ? -0.74 : -0.8, top: narrow ? 0.72 : 0.76 };
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    let distance = 60;
    target.set(0, 0, 0);
    for (let pass = 0; pass < 10; pass++) {
      camera.position.copy(target).addScaledVector(VIEW, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const point of points) {
        corner.set(...point).project(camera);
        minX = Math.min(minX, corner.x); maxX = Math.max(maxX, corner.x);
        minY = Math.min(minY, corner.y); maxY = Math.max(maxY, corner.y);
      }
      const shiftX = (minX + maxX) / 2 - (limit.left + limit.right) / 2;
      const shiftY = (minY + maxY) / 2 - (limit.bottom + limit.top) / 2;
      corner.setFromMatrixColumn(camera.matrixWorld, 0);
      target.addScaledVector(corner, shiftX * distance * tan * camera.aspect);
      corner.setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(corner, shiftY * distance * tan);
      distance *= Math.max((maxX - minX) / (limit.right - limit.left), (maxY - minY) / (limit.top - limit.bottom));
    }
    camera.position.copy(target).addScaledVector(VIEW, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  // ---- HTML anchors -------------------------------------------------------
  const projected = new THREE.Vector3();
  function placeAnchors() {
    const labels = [...overlay.querySelectorAll('[data-anchor]')]
      .map(element => ({ element, w: element.offsetWidth, h: element.offsetHeight }));
    for (const { element, w, h } of labels) {
      const [kind, id] = element.dataset.anchor.split(':');
      if (kind === 'district') {
        const spot = mapSpots.get(id);
        if (!spot) continue;
        projected.set(spot.position.x, 0, spot.position.z + 4.6);
      } else {
        const node = nodes.get(id);
        if (!node) continue;
        const pad = pads.get(id);
        if (kind === 'top') projected.set(node.x, Math.max(pad?.height || 0, id === 'users' ? 1.9 : 0.6) + 0.3, node.z);
        else projected.set(node.x, 0, node.z + 1.75);
      }
      projected.project(camera);
      const half = w / 2 + 4;
      const x = THREE.MathUtils.clamp((projected.x + 1) / 2 * width, half, Math.max(half, width - half));
      let y = (1 - projected.y) / 2 * height;
      if (kind === 'top') y = Math.max(y, h + 4);
      element.style.transform = `translate(-50%, ${kind === 'top' ? '-100%' : '0'}) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      element.style.visibility = 'visible';
    }
  }

  // ---- frame --------------------------------------------------------------
  const day = { sun: new THREE.Color(0xfff0d2), sky: new THREE.Color(0xe8f4ff), ground: new THREE.Color(0x8a7a66) };
  const night = { sun: new THREE.Color(0xbccbff), sky: new THREE.Color(0x8fa6e8), ground: new THREE.Color(0x3b3560) };
  const storm = { sun: new THREE.Color(0xff6a4a), sky: new THREE.Color(0xc48bff), ground: new THREE.Color(0x4a2038) };

  function animate(dt) {
    stormLevel += ((view.incident ? 1 : 0) - stormLevel) * Math.min(1, dt * 2);
    const base = view.dark ? night : day;
    sun.color.copy(base.sun).lerp(storm.sun, stormLevel);
    hemi.color.copy(base.sky).lerp(storm.sky, stormLevel);
    hemi.groundColor.copy(base.ground).lerp(storm.ground, stormLevel);
    sun.intensity = view.dark ? 1.8 : 2.3;

    for (const cloud of clouds.children) {
      const { angle, radius, y } = cloud.userData;
      const a = angle + (calm ? 0 : time * 0.018);
      cloud.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius * 0.8);
    }
    if (view.mode === 'map') {
      let i = 0;
      for (const spot of mapSpots.values()) spot.position.y = calm ? 0 : Math.sin(time * 1.1 + i++ * 2) * 0.35;
      return;
    }
    if (!calm) chevrons.offset.x = (chevrons.offset.x - dt * 1.4) % 1;
    glowMaterial.color.set(view.incident ? 0xffa45c : 0x6fe7ff);
    glowMaterial.opacity = calm ? 0.35 : 0.3 + Math.sin(time * 3) * 0.1;

    for (const [id, pad] of pads) {
      const jammed = view.jam?.at === id;
      const age = calm ? 1 : Math.min(1, (time - pad.born) / 0.5);
      const holder = pad.building.children[0];
      if (holder?.children.length) holder.scale.set(1, 1, 1).multiplyScalar(Math.max(0.001, easeBack(age)));
      pad.building.position.x = jammed && !calm ? Math.sin(time * 34) * 0.11 : 0;
      pad.building.rotation.z = jammed && !calm ? Math.sin(time * 27) * 0.03 : 0;
      const heat = jammed ? 0.5 + (calm ? 0 : Math.sin(time * 9) * 0.25) : 0;
      for (const material of pad.materials) {
        if (!material.emissive) continue;
        material.emissive.copy(material.userData.emissive).lerp(RED, heat);
        material.emissiveIntensity = jammed ? 1 : material.userData.intensity;
      }
      const selected = view.selected === id, source = view.linkFrom === id;
      pad.ring.visible = jammed || selected || source || (view.linkMode && (id === 'users' ? !view.linkFrom : Boolean(view.placed[id]))) || Boolean(view.arming && id !== 'users');
      pad.ring.material.color.set(jammed ? 0xff3b30 : source ? 0x36e6ff : selected ? 0xffd23f : 0xffffff);
      pad.ring.material.opacity = jammed || selected || source ? 0.95 : 0.5;
      pad.ring.scale.setScalar(calm ? 1 : 1 + Math.sin(time * 4) * 0.035);
    }

    const focus = nodes.get(view.kiroAt) || nodes.get('users');
    if (focus) {
      const gateSide = focus === nodes.get('users');
      kiroTarget.set(focus.x + (gateSide ? -0.6 : 2), 1.9 + (calm ? 0 : Math.sin(time * 2.6) * 0.25), focus.z + (gateSide ? -2.4 : 0.7));
      kiro.position.lerp(kiroTarget, calm ? 1 : Math.min(1, dt * 3));
      kiro.rotation.y = calm ? -0.2 : -0.2 + Math.sin(time * 1.3) * 0.25;
    }
  }

  function render(now) {
    frame = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    time += dt;
    animate(dt);
    if (view.mode === 'level') moveVisitors(dt);
    moveBits(dt);
    if (dirty) { fit(); dirty = false; }
    renderer.render(scene, camera);
    placeAnchors();
    const moving = !calm || bits.length || shows.length || view.requests.length
      || Math.abs((view.incident ? 1 : 0) - stormLevel) > 0.01;
    if (moving) schedule();
  }
  function schedule() {
    if (!frame && !disposed && !contextLost && inView && !document.hidden) frame = requestAnimationFrame(render);
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }
  const visibility = () => { if (document.hidden) pause(); else schedule(); };

  function resize() {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (view.mode === 'map') buildMap();
    dirty = true;
    schedule();
  }

  function sync(next) {
    if (disposed) return;
    const won = next.won && !view.won;
    view = next;
    const level = view.mode === 'level';
    world.visible = level;
    mapGroup.visible = !level;
    nodes = new Map();
    if (level) {
      if (view.users) nodes.set('users', view.users);
      for (const pad of view.pads) nodes.set(pad.id, pad);
      if (districtName !== view.levelId) {
        districtName = view.levelId;
        district.children.forEach(child => { child.userData.gone = true; });
        district.clear();
        const holder = new THREE.Group();
        district.add(holder);
        attach(holder, `district-${view.levelId}`);
        for (const pad of pads.values()) removePad(pad);
        pads.clear();
        walkers.clear();
        bits = []; shows = [];
      }
      for (const [id, pad] of pads) if (!nodes.has(id)) { removePad(pad); pads.delete(id); }
      for (const [id, node] of nodes) {
        let pad = pads.get(id);
        if (!pad) pads.set(id, pad = makePad(id));
        pad.group.position.set(node.x, 0, node.z);
        const service = view.placed[id] || null;
        if (pad.service !== service) setBuilding(pad, service);
      }
      gate.visible = Boolean(view.users);
      if (view.users) gate.position.set(view.users.x, 0, view.users.z);
      const key = `${view.levelId}|${view.links.join(';')}|${[...nodes.keys()]}`;
      if (key !== roadKey) { roadKey = key; buildRoads(); }
      const framing = `${view.levelId}|${(view.frameNodes || []).length}`;
      if (framing !== frameKey) { frameKey = framing; dirty = true; }
    } else {
      buildMap();
      if (frameKey !== `map|${mapKey}`) { frameKey = `map|${mapKey}`; dirty = true; }
    }
    if (won) celebrate();
    schedule();
  }
  function removePad(pad) {
    clearBuilding(pad);
    pad.base.userData.gone = true;
    pad.ring.material.dispose();
    world.remove(pad.group);
  }

  // ---- input --------------------------------------------------------------
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let down = null;
  function hitAt(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const targets = [];
    (view.mode === 'level' ? world : mapGroup).traverse(child => {
      if (child.userData.node || child.userData.district) targets.push(child);
    });
    const data = ray.intersectObjects(targets, false)[0]?.object.userData;
    return data ? data.node || data.district : null;
  }
  const pointerDown = event => { down = { x: event.clientX, y: event.clientY }; };
  const pointerUp = event => {
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 12) return;
    const id = hitAt(event);
    if (id) onPick(id);
  };
  const pointerMove = event => { if (event.pointerType === 'mouse') canvas.style.cursor = hitAt(event) ? 'pointer' : 'default'; };
  const lost = event => { event.preventDefault(); contextLost = true; pause(); onUnavailable(); };
  const restored = () => onRestored?.();
  const motionChange = () => { calm = motion.matches; schedule(); };
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  document.addEventListener('visibilitychange', visibility);
  motion.addEventListener('change', motionChange);
  const resizer = new ResizeObserver(resize);
  resizer.observe(host);
  const watcher = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; if (inView) schedule(); else pause(); });
  watcher.observe(host);
  resize();

  function dispose() {
    disposed = true;
    pause();
    resizer.disconnect();
    watcher.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    motion.removeEventListener('change', motionChange);
    canvas.removeEventListener('pointerdown', pointerDown);
    canvas.removeEventListener('pointerup', pointerUp);
    canvas.removeEventListener('pointermove', pointerMove);
    canvas.removeEventListener('webglcontextlost', lost);
    canvas.removeEventListener('webglcontextrestored', restored);
    for (const pad of pads.values()) removePad(pad);
    // Copies share geometry with the cached sources; disposing twice is harmless.
    disposeObject(scene);
    for (const promise of cache.values()) promise.then(disposeObject);
    for (const shared of [districtHit, ringGeometry, hitGeometry, hitMaterial, cloudGeometry, cloudMaterial, roadMaterial, glowMaterial, chevrons]) shared.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return { sync, dispose };
}
