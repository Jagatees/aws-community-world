import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { addWorkshopSky, createDistrictArt, createLampGlows, districtStyle } from './workshopWorldArt';
import { LEVEL_COLORS, workshopBrief } from './workshopPlay';
import { createCabinetFace, createPrize } from './workshopWorldScreens';
import { serviceInitials } from './workshops';
import icons from '../data/aws-service-icons.json';
import { createKiroGuide } from './kiroWorldGuide';
import { BLOCK_SPACING, DISPLAY_HALF_DEPTH, DISPLAY_HALF_WIDTH, LANE_CENTERS, ROOM_HALF_WIDTH, WORLD_START, blockedByShop, interiorLayout, shopEntrance, shopLocalPosition, streetAtPosition, streetEntrance } from './workshopWorldLayout';

const shortName = name => name.replace(/^(Amazon|AWS)\s+/, '');
const EYE_HEIGHT = 1.72;
const KEY_MOVES = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'backward', ArrowDown: 'backward', KeyA: 'left', KeyD: 'right', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ShiftLeft: 'run', ShiftRight: 'run' };

// One persistent first-person world. Nearby storefronts are streamed while distant
// buildings use instancing. Crossing a doorway loads that shop's complete interior.
export function createWorkshopWorld(host, { world, shopsById, stock, darkMode, initialService, initialCategory, onEnter, onLeave, onItem, onClosed, onStatus, onUnavailable, onGuideReady, onPlay }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
  catch { queueMicrotask(onUnavailable); return null; }
  let disposed = false, unavailable = false, paused = false, focused = true, frame = 0, lastTime = 0;
  let yaw = WORLD_START.yaw, pitch = .105, inside = null, room = null, roomData = null, nearby = null;
  let lastStatus = '', lastPublish = 0, streamKey = '', pointer = null, returnShop = null;
  let slowFrames = 0, economical = false, hovered = null;
  let saved = new Set(), completed = new Set(), matches = null;
  const movement = new Set(), keys = new Set();
  const { shops: layout, streets, maxRows, bounds } = world;
  const scene = new THREE.Scene();
  const sky = darkMode ? '#ae6799' : '#ff9e88';
  const fog = new THREE.Fog(sky, 15, 80);
  scene.background = new THREE.Color(sky); scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(65, 1, .08, 180);
  camera.rotation.order = 'YXZ'; camera.position.set(WORLD_START.x, EYE_HEIGHT, WORLD_START.z);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  // Only nearby streamed buildings cast shadows, and idle frames reuse the map.
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Walk through the workshop world. W A S D to move, arrow keys to turn, drag to look, E to interact.');
  const tooltip = document.createElement('div');
  tooltip.className = 'world-hover-tip';
  tooltip.setAttribute('aria-hidden', 'true'); tooltip.hidden = true;
  host.append(canvas, tooltip);
  host.dataset.computer = 'idle';
  const outside = new THREE.Group(); scene.add(outside);
  const geometry = new THREE.BoxGeometry(1, 1, 1), plane = new THREE.PlaneGeometry(1, 1), puff = new THREE.SphereGeometry(1, 12, 8);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
  const rounded = new Map(), batchable = new Set([geometry, puff, cylinder]);
  const materials = new Map();
  const vertexMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .52, metalness: .08 });
  const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const detailed = new Map();
  const doors = new Map();
  const targets = [], facades = new Map();
  const raycaster = new THREE.Raycaster(), cursor = new THREE.Vector2();
  const { minX, maxX, minZ, maxZ } = bounds;
  const centerX = (minX + maxX) / 2, worldWidth = maxX - minX;
  const sun = new THREE.DirectionalLight('#ffdab8', 2.15);
  sun.position.set(-16, 30, -15); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = .12; sun.shadow.bias = -.0005;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 75 });
  scene.add(sun, sun.target);
  const ambient = new THREE.HemisphereLight();
  const rim = new THREE.DirectionalLight('#ffd491', 1);
  rim.position.set(8, 4, 9);
  scene.add(ambient, rim);
  const lamps = createLampGlows(outside, resource);
  const art = createDistrictArt({ group, box, roundBox, sphere, drum, icon, sign, textTexture, halo: lamps.halo });

  function invalidate() { if (!disposed && !unavailable && !frame) frame = requestAnimationFrame(render); }
  function material(color, glow = false) {
    const key = color + glow;
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: .52, metalness: .08, ...(glow ? { emissive: color, emissiveIntensity: .65 } : {}) }));
    return materials.get(key);
  }
  function box(parent, pos, scale, color, glow = false) {
    const mesh = new THREE.Mesh(geometry, material(color, glow)); mesh.position.set(...pos); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  }
  function sphere(parent, pos, scale, color, glow = false) {
    const mesh = new THREE.Mesh(puff, material(color, glow)); mesh.position.set(...pos); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  }
  function roundBox(parent, pos, size, color, radius = .12, glow = false) {
    const key = [...size, radius].join(':');
    if (!rounded.has(key)) {
      const source = new RoundedBoxGeometry(...size, radius >= .4 ? 2 : 1, radius);
      const shape = mergeVertices(source); source.dispose();
      rounded.set(key, shape); batchable.add(shape);
    }
    const mesh = new THREE.Mesh(rounded.get(key), material(color, glow)); mesh.position.set(...pos); parent.add(mesh); return mesh;
  }
  function drum(parent, pos, size, color, glow = false) {
    const mesh = new THREE.Mesh(cylinder, material(color, glow)); mesh.position.set(...pos); mesh.scale.set(...size); parent.add(mesh); return mesh;
  }
  function cloud(parent, x, y, z, scale = 1) {
    const root = group(parent, [x, y, z]); root.scale.setScalar(scale);
    [[-1.8, 0, 0, 1.35], [-.7, .5, -.25, 1.55], [.8, .25, 0, 1.65], [2, -.15, .1, 1.2], [0, -.45, .6, 1.4]].forEach(([px, py, pz, r]) => sphere(root, [px, py, pz], [r, r * .78, r * .85], '#fff5e9'));
    return root;
  }
  function group(parent, position = [0, 0, 0]) { const value = new THREE.Group(); value.position.set(...position); parent.add(value); return value; }
  function resource(owner, value) { (owner.userData.resources ||= new Set()).add(value); return value; }
  function disposeGroup(owner) {
    if (!owner) return;
    owner.userData.disposed = true;
    owner.traverse(child => { for (const value of child.userData.resources || []) value.dispose(); });
    owner.removeFromParent(); owner.clear();
  }
  function batchStaticGeometry(owner) {
    owner.updateWorldMatrix(true, true);
    const inverse = owner.matrixWorld.clone().invert();
    lamps.collect(owner, inverse);
    for (const glow of [false, true]) {
      const parts = [], meshes = [];
      owner.traverse(mesh => {
        if (!mesh.isMesh || mesh.isInstancedMesh || mesh.userData.itemId || mesh.material.transparent || !batchable.has(mesh.geometry) || Boolean(mesh.material.emissiveIntensity > 0 && mesh.material.emissive?.getHex()) !== glow) return;
        let parent = mesh.parent;
        while (parent && parent !== owner) { if (parent.userData.dynamic) return; parent = parent.parent; }
        const part = mesh.geometry.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
        const color = mesh.material.color, colors = new Float32Array(part.attributes.position.count * 3);
        for (let i = 0; i < colors.length; i += 3) { colors[i] = color.r; colors[i + 1] = color.g; colors[i + 2] = color.b; }
        part.setAttribute('color', new THREE.BufferAttribute(colors, 3)); parts.push(part); meshes.push(mesh);
      });
      if (!parts.length) continue;
      const combined = resource(owner, mergeGeometries(parts));
      const merged = new THREE.Mesh(combined, glow ? glowMaterial : vertexMaterial);
      merged.castShadow = !glow && Boolean(owner.userData.castShadow);
      merged.receiveShadow = !glow; owner.add(merged);
      parts.forEach(part => part.dispose()); meshes.forEach(mesh => mesh.removeFromParent());
    }
  }
  function textTexture(owner, title, subtitle = '', bg = '#193c48', wide = false) {
    const element = document.createElement('canvas'); element.width = wide ? 768 : 640; element.height = wide ? 192 : 400;
    const width = element.width, height = element.height;
    const ctx = element.getContext('2d');
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height); }
    ctx.fillStyle = '#f6f2e9'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const maxLines = wide ? 2 : 4, room = height - (subtitle ? 58 : 4);
    let lines, leading;
    for (let size = wide ? 83 : 43; size >= 25; size -= 2) {
      ctx.font = '700 ' + size + 'px "Segoe UI", sans-serif';
      let line = ''; lines = []; leading = size * 1.08;
      for (const word of title.split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > width - 64) { lines.push(line); line = word; } else line = next;
      }
      if (line) lines.push(line);
      if (lines.length <= maxLines && leading * lines.length <= room) break;
    }
    const shown = lines.slice(0, maxLines), top = (room - (shown.length - 1) * leading) / 2 + 4;
    shown.forEach((value, index) => ctx.fillText(value + (index === maxLines - 1 && lines.length > maxLines ? '…' : ''), width / 2, top + index * leading, width - 64));
    if (subtitle) { ctx.font = `700 ${wide ? 31 : 28}px "Segoe UI", sans-serif`; ctx.fillStyle = '#ffce86'; ctx.fillText(subtitle, width / 2, height - 32, width - 64); }
    const texture = resource(owner, new THREE.CanvasTexture(element)); texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return texture;
  }
  function sign(owner, parent, position, size, texture) {
    const mat = resource(owner, new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, toneMapped: false }));
    const mesh = new THREE.Mesh(plane, mat); mesh.position.set(...position); mesh.scale.set(size[0], size[1], 1); parent.add(mesh); return mesh;
  }
  function icon(owner, parent, position, size, shop) {
    const entry = icons[shop.id];
    function initialSign() {
      if (disposed || owner.userData.disposed) return;
      const tile = document.createElement('canvas');
      tile.width = tile.height = 128;
      const ctx = tile.getContext('2d');
      ctx.fillStyle = '#22334c'; ctx.fillRect(0, 0, 128, 128);
      ctx.font = 'bold 52px "Segoe UI", sans-serif'; ctx.fillStyle = '#f9da88';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(serviceInitials(shop.name), 64, 64, 113);
      const initials = resource(owner, new THREE.CanvasTexture(tile));
      initials.colorSpace = THREE.SRGBColorSpace;
      sign(owner, parent, position, [size, size], initials);
      invalidate();
    }
    if (!entry) return initialSign();
    const texture = resource(owner, new THREE.TextureLoader().load(entry.src, value => {
      if (disposed || owner.userData.disposed) { value.dispose(); return; }
      value.colorSpace = THREE.SRGBColorSpace; invalidate();
    }, undefined, () => {
      image.removeFromParent();
      initialSign();
    }));
    texture.colorSpace = THREE.SRGBColorSpace;
    const image = sign(owner, parent, position, [size, size], texture);
  }
  const hitMaterial = resource(outside, new THREE.MeshBasicMaterial({ visible: false, transparent: true }));
  function storefront(shop) {
    const root = group(outside, [shop.x, 0, shop.z]); root.rotation.y = shop.rotation;
    root.scale.y = .93;
    root.userData.castShadow = true;
    const open = Boolean(shop.count);
    art.pavilion(root, shop);
    // This separate, front-facing volume makes the whole sign and door tappable
    // without raycasting through tens of thousands of decorative triangles.
    const facade = new THREE.Mesh(geometry, hitMaterial);
    facade.position.set(0, 2.86, 4.42);
    facade.scale.set(9.86, 5.68, .86);
    facade.userData.shopId = shop.id; root.add(facade); facades.set(shop.id, facade);
    for (const x of [-1.32, 1.32]) {
      roundBox(root, [x, 1.75, 4.55], [.25, 3.5, .48], '#e3c89e', .1);
      box(root, [x * .92, 1.75, 4.81], [.04, 3.1, .03], '#ffe2ab', open);
    }
    roundBox(root, [0, 3.5, 4.55], [2.9, .28, .48], '#e3c89e', .12);
    box(root, [0, 3.45, 4.81], [2.4, .045, .03], '#ffe2ab', open);
    if (open) {
      // A visible, warm vestibule behind doors that slide clear of the entrance.
      box(root, [0, 1.75, -1.75], [2.6, 3.5, .12], '#ffbc70', true);
      for (const x of [-1.45, 1.45]) box(root, [x, 1.75, 1.35], [.12, 3.5, 6.1], '#efcfaa');
      roundBox(root, [0, .85, -.65], [2.6, 1.65, 1], '#c4966c', .1);
      roundBox(root, [0, 1.73, -.65], [2.9, .16, 1.15], '#f2ddbd', .07);
      roundBox(root, [0, 2.3, -.8], [1.7, .95, .15], '#304d67', .1);
      icon(root, root, [0, 2.3, -.7], .7, shop);

      const door = group(root, [0, 0, 4.63]); door.userData.dynamic = true; door.userData.open = 0;
      const glass = resource(root, new THREE.MeshStandardMaterial({ color: '#78ddff', transparent: true, opacity: .21, roughness: .18, depthWrite: false }));
      for (const side of [-1, 1]) {
        const leaf = group(door, [side * .6, 0, 0]); leaf.userData.side = side;
        const pane = new THREE.Mesh(geometry, glass); pane.position.y = 1.73; pane.scale.set(1.14, 3.25, .055); leaf.add(pane);
        for (const edge of [-.57, .57]) roundBox(leaf, [edge, 1.73, 0], [.045, 3.25, .08], '#c8b69b', .02);
        for (const y of [.1, 3.35]) box(leaf, [0, y, 0], [1.18, .05, .08], '#c8b69b');
        roundBox(leaf, [-side * .36, 1.53, .08], [.045, .48, .07], '#fff2ce', .02, true);
        batchStaticGeometry(leaf);
      }
      doors.set(shop.id, door);
    } else {
      box(root, [0, 1.7, 4.7], [2.4, 3.3, .14], '#475c78');
      for (let i = 0; i < 15; i++) box(root, [0, .18 + i * .22, 4.79], [2.35, .04, .04], '#5b697b');
      sign(root, root, [0, 1.75, 4.84], [2.15, 1], textTexture(root, 'INFO', 'No workshops yet', '#273955'));
    }
    if (shop.rotation > 0 && shop.block % 2 === 1) art.bunting(root, shop);
    batchStaticGeometry(root);
    return root;
  }

  function tiledFloor(owner, parent, x, z, width, depth, warm = false, y = .015) {
    // One repeat lines up with a pair of storefronts. Pool shadows and shop
    // light are printed on the paving so they also survive the low-GPU mode.
    const tileWidth = warm ? 14.8 : 32, tileDepth = warm ? 3.2 : BLOCK_SPACING;
    const cols = warm ? 10 : 20, rows = warm ? 2 : 8;
    const element = document.createElement('canvas');
    element.width = cols * 96; element.height = rows * 96;
    const ctx = element.getContext('2d');
    ctx.fillStyle = warm ? '#353248' : '#29345c'; ctx.fillRect(0, 0, element.width, element.height);
    const palette = warm ? ['#645579', '#554a6d', '#5a5075'] : ['#67779b', '#63749b', '#65769c'];
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const px = col * 96, py = row * 96;
      ctx.fillStyle = palette[(row * 7 + col * 5) % palette.length];
      ctx.beginPath(); ctx.roundRect(px + 1, py + 1, 94, 94, 5); ctx.fill();
      ctx.strokeStyle = '#e3f4ff42'; ctx.stroke();
      ctx.fillStyle = '#202b4a33';
      for (const x of [7, 89]) for (const y of [7, 89]) ctx.fillRect(px + x, py + y, 2, 2);
    }
    ctx.translate(element.width / 2, element.height / 2);
    ctx.scale(element.width / tileWidth, element.height / tileDepth);
    const pool = (x, z, w, h, color) => {
      ctx.save(); ctx.translate(x, z); ctx.scale(w, h);
      const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      shade.addColorStop(0, color); shade.addColorStop(1, color.slice(0, 7) + '00');
      ctx.fillStyle = shade; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    };
    for (const side of [-1, 1]) {
      if (warm) {
        for (const x of [2.85, 5.25]) pool(side * x, 0, 1.8, 1.6, '#141027ed');
        pool(side * 1.5, 0, .76, 2.5, '#ffb75b78');
      } else {
        pool(side * 5.7, 0, 4.25, 7.6, '#10133cdb');
        pool(side * 4.5, 0, 2.52, 2.26, '#ffd78eaa');
        for (const offset of [-1, 1]) {
          pool(side * 4.8, offset * 2.93, 1.29, 1.95, '#0c1631fa');
          pool(side * 3.58, offset * 2.8, .63, 3.3, '#70f9fd75');
        }
        for (let j = -1; j <= 1; j++) {
          ctx.beginPath();
          ctx.moveTo(side * (2.8 + j * .16), -5.56); ctx.lineTo(side * (2.8 + j * .16), -2.65);
          ctx.lineTo(side * (3.6 + j * .16), -1.85); ctx.lineTo(side * (3.6 + j * .16), 1.85);
          ctx.lineTo(side * (2.8 + j * .16), 2.65); ctx.lineTo(side * (2.8 + j * .16), 5.56);
          ctx.lineWidth = .036; ctx.strokeStyle = j ? '#a8c4f79f' : '#8ffaff'; ctx.stroke();
          for (const end of [1, -1]) {
            ctx.beginPath(); ctx.arc(side * (2.8 + j * .16), end * 5.56, .062, 0, 2 * Math.PI);
            ctx.fillStyle = '#beecff'; ctx.fill();
          }
        }
      }
    }
    const map = resource(owner, new THREE.CanvasTexture(element)); map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(width / tileWidth, depth / tileDepth);
    map.offset.set(.5 + (x - width / 2) / tileWidth, .5 - (z + depth / 2) / tileDepth);
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const mat = resource(owner, new THREE.MeshStandardMaterial({ map, roughness: .66, metalness: .05 }));
    const mesh = new THREE.Mesh(plane, mat); mesh.position.set(x, y, z); mesh.rotation.x = -Math.PI / 2; mesh.scale.set(width, depth, 1); mesh.receiveShadow = true; parent.add(mesh);
  }

  const candy = ['#ff477b', '#ffac24', '#23e0cd', '#a473ff'];
  // A connected cloud deck: compact lanes and circuit traces, with no falling gaps.
  box(outside, [centerX, -.3, (maxZ + minZ - 1) / 2], [worldWidth + 1, .55, maxZ - minZ + 1], '#d7d4e1');
  tiledFloor(outside, outside, centerX, (maxZ + minZ) / 2, worldWidth + 1, maxZ - minZ, false);
  for (const x of LANE_CENTERS) {
    for (const side of [-1, 1]) {
      box(outside, [x + side * 4.14, .032, (maxZ - 11) / 2], [.14, .02, maxZ + 11], '#39486a');
      box(outside, [x + side * 3.97, .032, (maxZ - 11) / 2], [.05, .02, maxZ + 11], '#ffe4a4', true);
    }
  }
  const paint = [];
  for (let row = 0; row <= maxRows; row++) {
    const z = row * BLOCK_SPACING - BLOCK_SPACING / 2;
    for (const x of LANE_CENTERS) {
      for (const side of [-1, 1]) {
        const arrow = box(outside, [x + side * .19, .052, z + side * .19], [.07, .015, .55], '#defff8', true); arrow.rotation.y = side * Math.PI / 4;
      }
      for (const side of [-1, 1]) paint.push([x + side * 3.9, .052, z + 1.3, .15, .02, .49]);
    }
    if (row % 2 === 0) for (const x of [minX - 2.8, maxX + 2.8]) batchStaticGeometry(cloud(outside, x, -1.6, z, 2.5));
  }
  for (const street of streets) {
    const center = (street.startZ + street.endZ) / 2, length = street.endZ - street.startZ;
    // Each category occupies a continuous, color-coded section of the lane.
    for (const side of [-1, 1]) box(outside, [street.x + side * 3.85, .045, center], [.065, .02, length], street.color);
    // Keep the entire sign in the gap between shop rows, clear of facades and plants.
    // Offset the post from the crossing's center so the walking route stays open.
    const gateway = group(outside, [street.x - 4.55, 0, street.startZ + .65]);
    drum(gateway, [0, .75, 0], [.055, 1.5, .055], '#465d73');
    roundBox(gateway, [0, 1.65, 0], [2.7, .93, .2], '#e6dccf', .2);
    const label = textTexture(outside, street.name, `${street.shopCount} SERVICES`, null, true);
    for (const side of [-1, 1]) {
      roundBox(gateway, [0, 1.65, side * .12], [2.54, .8, .13], '#30465d', .15);
      const face = sign(outside, gateway, [0, 1.65, side * .2], [2.4, .69], label);
      face.rotation.y = side < 0 ? Math.PI : 0;
    }
  }
  for (let x = minX; x <= maxX; x += 11) batchStaticGeometry(cloud(outside, x, -1.7, -14, 2.2));
  const dome = addWorkshopSky(outside, resource);
  function setDaylight(dark) {
    dome.material.uniforms.night.value = dark ? 1 : 0;
    fog.color.set(dark ? '#e9a6bc' : '#ffe6cd');
    ambient.color.set(dark ? '#c7ceff' : '#deedff');
    ambient.groundColor.set(dark ? '#b998cb' : '#ffd7ac');
    ambient.intensity = dark ? 1.62 : 1.9;
    sun.intensity = dark ? 1.6 : 2.48;
    sun.color.set(dark ? '#ffccad' : '#fff2d5');
    rim.color.set(dark ? '#ffa8b3' : '#c6edff');
    lamps.uniforms.brightness.value = dark ? 1.4 : .52;
    invalidate();
  }
  setDaylight(darkMode);
  const wheel = group(outside, [0, 14, 34]);
  wheel.userData.dynamic = true;
  const cabins = [];
  for (const radius of [8.5, 9, 2.1, 5.6]) {
    const rim = new THREE.Mesh(resource(wheel, new THREE.TorusGeometry(radius, .125, 6, 80)),
      material(radius === 9 ? '#ff577c' : '#ffcf66', true));
    wheel.add(rim);
  }
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    const arm = group(wheel); arm.rotation.z = angle;
    box(arm, [0, 4.5, 0], [.145, 9, .14], '#ffdf95', true);
    for (const n of [-1, 1]) {
      box(arm, [n * .64, 4.22, 0], [.075, 5.22, .12], '#ff9676', true).rotation.z = -n * .22;
      sphere(arm, [n * .68, 8.67, -.16], [.132, .132, .132], '#fff5cf', true);
    }
    box(arm, [1.62, 8.16, 0], [.11, 3.36, .11], '#ff87b2', true).rotation.z = 1.37;
    const cabin = group(wheel, [-9 * Math.sin(angle), 9 * Math.cos(angle), -.55]);
    cabin.userData.dynamic = true;
    roundBox(cabin, [0, -.62, 0], [1.55, .85, 1.1], candy[i % 4], .25, true);
    roundBox(cabin, [0, .07, 0], [1.32, .65, .95], '#492b73', .13);
    roundBox(cabin, [0, .46, 0], [1.59, .2, 1.1], '#ffe296', .1, true);
    for (const side of [-1, 1]) box(cabin, [side * .44, .07, -.5], [.055, .58, .06], '#fff2c6', true);
    batchStaticGeometry(cabin); cabins.push(cabin);
  }
  drum(wheel, [0, 0, 0], [1.68, 1.4, 1.68], '#fc557a', true).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) box(wheel, [0, 0, -.75], [.25, 2.6, .1], '#fff4ac', true).rotation.z = i * Math.PI / 4;
  batchStaticGeometry(wheel);
  for (const side of [-1, 1]) {
    box(outside, [side * 2.25, 9, 35], [.62, 11.5, .65], '#662f79').rotation.z = side * .42;
    cloud(outside, side * 4.5, 5.3, 35, 1.42);
  }
  const balloons = [];
  for (let i = 0; i < 12; i++) {
    const balloon = group(outside, [(i % 3) * 32 + (i % 2 ? 12 : -10), 14 + i % 4 * 2, 18 + i * 10]);
    balloon.userData.dynamic = true;
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6;
      sphere(balloon, [Math.sin(a) * 1.36, 0, Math.cos(a) * 1.36], [.91, 2.65, .91], j % 2 ? candy[i % 4] : '#fff0ba');
    }
    drum(balloon, [0, -2.38, 0], [1.28, .47, 1.28], candy[i % 4], true);
    for (const side of [-1, 1]) box(balloon, [side * .65, -3, 0], [.06, 1.4, .06], '#44274f');
    roundBox(balloon, [0, -3.9, 0], [1.6, .9, 1.4], '#dc7132', .2);
    batchStaticGeometry(balloon); balloons.push(balloon);
  }
  const { prize, targets: prizeTargets } = createPrize({ group, drum, box, sphere, roundBox, sign,
    batchStaticGeometry, resource, textTexture, halo: lamps.halo }, outside);
  prize.position.set(-1.74, 1.49, -3.82);
  prize.rotation.y = Math.PI - .33;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let festivalTime = 0;
  function updateFestival(delta) {
    dome.position.copy(camera.position);
    const distance = camera.position.distanceTo(prize.position);
    prize.visible = distance > 3.2;
    prize.scale.setScalar(Math.min(.88, camera.aspect * 1.16) * THREE.MathUtils.smoothstep(distance, 2, 4.75));
    if (motion.matches || paused || !focused || document.hidden) return;
    festivalTime += delta;
    prize.position.y = 1.49 + .085 * Math.sin(festivalTime * 2.3);
    prize.rotation.y = Math.PI - .33 + Math.sin(festivalTime * 1.25) * .17;
    wheel.rotation.z = festivalTime * .12;
    for (const cabin of cabins) cabin.rotation.z = -wheel.rotation.z;
    balloons.forEach((balloon, i) => {
      balloon.position.y = 14 + i % 4 * 2 + Math.sin(festivalTime * .85 + i) * .65;
      balloon.rotation.z = .09 * Math.sin(festivalTime + i);
    });
  }
  for (let i = 0; i < 12; i++) batchStaticGeometry(cloud(outside, -18 + (i % 4) * 32, 15 + (i % 3) * 5, 42 + Math.floor(i / 4) * 45, 1.45 + i % 2));
  const stripes = new THREE.InstancedMesh(geometry, material('#c9f9ef', true), paint.length);
  const dummy = new THREE.Object3D();
  paint.forEach((p, i) => { dummy.position.set(p[0], p[1], p[2]); dummy.scale.set(p[3], p[4], p[5]); dummy.updateMatrix(); stripes.setMatrixAt(i, dummy.matrix); }); outside.add(stripes);
  const distant = new THREE.InstancedMesh(geometry, material('#ffffff'), layout.length);
  const distantWindows = new THREE.InstancedMesh(geometry, material('#ffc377', true), layout.length);
  const distantHeads = new THREE.InstancedMesh(geometry, distant.material, layout.length);
  function distantMatrix(index, hidden) {
    const shop = layout[index];
    dummy.position.set(shop.x, 1.8, shop.z);
    dummy.scale.set(hidden ? 0 : 8.6, hidden ? 0 : 3.6, hidden ? 0 : 10);
    dummy.updateMatrix();
    distant.setMatrixAt(index, dummy.matrix);
    dummy.position.y = 4.7;
    dummy.scale.set(hidden ? 0 : 8.75, hidden ? 0 : 2.32, hidden ? 0 : 10.1);
    dummy.updateMatrix();
    distantHeads.setMatrixAt(index, dummy.matrix);
    dummy.position.set(shop.x + Math.sin(shop.rotation) * 4.37, 1.64, shop.z);
    dummy.scale.set(hidden ? 0 : .13, hidden ? 0 : 2.65, hidden ? 0 : 6.72);
    dummy.updateMatrix();
    distantWindows.setMatrixAt(index, dummy.matrix);
  }
  layout.forEach((shop, index) => {
    distantMatrix(index, false);
    const color = new THREE.Color(shop.count ? districtStyle(shop)[0] : '#728299');
    distant.setColorAt(index, color);
    distantWindows.setColorAt(index, new THREE.Color(shop.count ? '#ffd481' : '#45566f'));
    distantHeads.setColorAt(index, color);
  });
  outside.add(distant, distantHeads, distantWindows);
  batchStaticGeometry(outside);
  const playerPosition = () => ({ x: camera.position.x, z: camera.position.z, yaw, aspect: camera.aspect });
  const guide = createKiroGuide({ parent: outside, world, invalidate, onReady: () => { stop(); if (document.pointerLockElement === canvas) document.exitPointerLock(); onGuideReady(); } });
  function stream(force = false) {
    if (inside) return;
    const key = `${Math.floor(camera.position.x / 8)}:${Math.floor(camera.position.z / 8)}`;
    if (!force && key === streamKey) return;
    streamKey = key;
    layout.forEach((shop, index) => {
      const distance = Math.hypot(shop.x - camera.position.x, shop.z - camera.position.z);
      if (distance < 32 && !detailed.has(shop.id)) { detailed.set(shop.id, storefront(shop)); distantMatrix(index, true); }
      else if (distance > 42 && detailed.has(shop.id)) { disposeGroup(detailed.get(shop.id)); detailed.delete(shop.id); doors.delete(shop.id); facades.delete(shop.id); distantMatrix(index, false); }
    });
    distantWindows.instanceMatrix.needsUpdate = distant.instanceMatrix.needsUpdate = distantHeads.instanceMatrix.needsUpdate = true;
    renderer.shadowMap.needsUpdate = true;
  }
  function refreshScreens() {
    if (!inside) return;
    for (const item of roomData.displays) {
      item.face.paint({ saved: saved.has(item.id), completed: completed.has(item.id),
        match: !matches || matches.has(item.id), active: hovered?.id === item.id });
    }
  }
  function setInventory(state) {
    saved = new Set(state.saved); completed = new Set(state.completed);
    refreshScreens(); invalidate();
  }
  function filterScreens(filtered) {
    matches = filtered ? new Set(filtered) : null;
    refreshScreens(); invalidate();
  }
  function buildInterior(shop) {
    room = group(scene); roomData = interiorLayout(stock.get(shop.id));
    const depth = roomData.depth, center = 8 - depth / 2, width = ROOM_HALF_WIDTH * 2;

    const [base, trim] = districtStyle(shop);
    box(room, [0, -.12, center], [width, .2, depth], '#bfa98d');
    tiledFloor(room, room, 0, center, width, depth, true, 0);
    for (const x of [-1.45, 1.45]) box(room, [x, .015, center], [.075, .02, depth], '#ffe5a7', true);
    box(room, [0, 5.8, center], [width, .2, depth], '#1a2942');
    for (const x of [-ROOM_HALF_WIDTH, ROOM_HALF_WIDTH]) {
      box(room, [x, 2.9, center], [.2, 5.8, depth], '#293d5d');
      box(room, [x * .98, .32, center], [.15, .64, depth], base);
      box(room, [x * .98, 3.3, center], [.15, .09, depth], '#ffdda3', true);
    }
    box(room, [0, 2.9, 8 - depth], [width, 5.8, .2], '#361e58');
    for (const side of [-1, 1]) box(room, [side * (ROOM_HALF_WIDTH + 1.5) / 2, 2.9, 8], [ROOM_HALF_WIDTH - 1.5, 5.8, .2], '#361e58');
    const exitSign = sign(room, room, [0, 3.35, 7.85], [2.7, .7], textTexture(room, 'EXIT', '', '#2b7667')); exitSign.rotation.y = Math.PI;
    const outsideView = sign(room, room, [0, 1.55, 8.15], [3, 3.1], textTexture(room, 'BACK TO', 'THE FAIR', '#91b7e5')); outsideView.rotation.y = Math.PI;
    // Repeating illuminated roof ribs lead the eye down the centre aisle.
    for (let i = -7; i <= 7; i++) {
      box(room, [i, 5.78 - Math.abs(i) * .16, center], [1.02, .15, depth], i % 2 ? '#303e57' : '#293753').rotation.z = -Math.sign(i) * .16;
    }
    for (let z = 5; z > 9 - depth; z -= 3.2) {
      for (const side of [-1, 1]) {
        const x = side * 7.18;
        box(room, [x, 2.2, z], [.24, 4.5, .18], base);
        box(room, [x - side * .13, 2.25, z], [.06, 4.5, .07], trim, true);
        box(room, [side * 3.59, 5.01, z], [7.35, .23, .25], base).rotation.z = -side * .16;
        box(room, [side * 3.59, 4.89, z], [7.25, .045, .13], '#ffdc96', true).rotation.z = -side * .16;
        box(room, [x, 2.65, z - 1.6], [.12, 2.28, 2.66], '#496080');
        for (const i of [-1, 0, 1]) {
          box(room, [x - side * .08, 2.56 + i * .56, z - 1.6], [.12, .1, 2.53], '#26384f');
        }
        box(room, [side * 3.2, 4.87, z], [.07, .86, .07], '#283455');
        drum(room, [side * 3.2, 4.47, z], [.44, .2, .44], base);
        drum(room, [side * 3.2, 4.34, z], [.38, .085, .38], '#ffeec6', true);
        lamps.halo(room, [side * 3.2, 4.28, z], 2.75, '#ffcb7b', .67);
      }
    }
    const rear = 8 - depth + .25;
    for (let i = 0; i < 24; i++) {
      const spoke = group(room, [0, 2.9, rear]);
      spoke.rotation.z = i * Math.PI / 12;
      box(spoke, [0, 1.93, 0], [.17, 1.47, .1], candy[i % 4], true);
    }
    icon(room, room, [0, 2.9, rear + .1], 2.1, shop);
    for (const x of [-2.45, 2.45]) drum(room, [x, 4.65, -2], [.022, 1.65, .022], '#8c785e');
    roundBox(room, [0, 3.75, -2], [6.25, 1.65, .3], '#d6bd9c', .32);
    roundBox(room, [0, 3.75, -1.83], [6.02, 1.43, .12], '#2e4b5e', .26);
    icon(room, room, [-2.28, 3.75, -1.75], 1.02, shop);
    sign(room, room, [.63, 3.75, -1.75], [4.45, 1.2], textTexture(room, shortName(shop.name), 'PICK A WORKSHOP', null, true));
    const warmLight = new THREE.PointLight('#ffd5a0', 28, 18, 2); warmLight.position.set(0, 3.6, 2); room.add(warmLight);
    roomData.displays.forEach(item => {
      const stand = group(room, [item.x, 0, item.z]);
      const shell = LEVEL_COLORS[item.level] || base;
      roundBox(stand, [0, .58, -.18], [1.96, 1.16, 1.3], shell, .15);
      roundBox(stand, [0, .55, .48], [1.6, .8, .1], '#30204b', .09);
      for (const x of [-.17, .17]) {
        roundBox(stand, [x, .69, .54], [.23, .32, .08], '#a3a6b9', .035);
        box(stand, [x, .69, .585], [.05, .2, .024], '#241c31');
      }
      for (let i = -3; i <= 3; i++) box(stand, [i * .16, .33, .54], [.075, .1, .02], shell, true);
      for (const x of [-.86, .86]) box(stand, [x, .61, .48], [.042, .66, .045], '#ffe7ac', true);
      roundBox(stand, [0, 1.11, .36], [2.08, .17, 1.12], '#472967', .07);
      drum(stand, [-.56, 1.29, .75], [.045, .22, .045], '#c6b1e4');
      sphere(stand, [-.56, 1.41, .75], [.12, .12, .12], '#ff385a');
      for (let j = 0; j < 3; j++) drum(stand, [.16 + j * .25, 1.23, .68], [.103, .07, .103], candy[j], true);
      roundBox(stand, [0, 2.05, -.47], [2.12, 1.75, .7], shell, .14);
      roundBox(stand, [0, 2.85, -.14], [2.08, .21, .48], '#29324a', .1);
      box(stand, [0, 2.85, .105], [1.79, .078, .055], shell, true);
      if (item.sandboxAvailable) {
        roundBox(stand, [0, 3.12, -.29], [1.36, .32, .16], '#183c4c', .075);
        sign(room, stand, [0, 3.1, -.2], [1.22, .36], textTexture(room, 'SANDBOX', '', null, true));
      }
      roundBox(stand, [0, 1.98, -.18], [1.98, 1.3, .2], '#17223e', .12);
      roundBox(stand, [0, 2, -.065], [1.79, 1.1, .045], '#18263a', .055);
      item.face = createCabinetFace(room, item, resource);
      item.cover = sign(room, stand, [0, 2, -.035], [1.71, 1.02], item.face.texture);
      const hit = new THREE.Mesh(geometry, hitMaterial);
      hit.position.set(0, 1.5, -.02); hit.scale.set(2.1, 3, 1.38);
      hit.userData.itemId = item.id; stand.add(hit); targets.push(hit);
    });
    refreshScreens();
    batchStaticGeometry(room);
  }
  function updateCamera() { camera.rotation.set(pitch, yaw, 0, 'YXZ'); camera.updateMatrixWorld(); }
  function stop() { movement.clear(); keys.clear(); pointer = null; setHover(null); }
  function focus() { focused = true; canvas.focus({ preventScroll: true }); }
  function enter(shop, notify = true) {
    if (!shop.count) { onClosed(shop.id); return; }
    stop(); guide.cancel(); disposeGroup(room); targets.length = 0;
    inside = shop; returnShop = shop; outside.visible = false; scene.fog = null; sun.castShadow = false; buildInterior(shop);
    frameView();
    camera.position.set(0, EYE_HEIGHT, camera.aspect < .8 ? 6.89 : 5.2); yaw = 0; pitch = .04; nearby = null;
    if (notify) onEnter(shop.id);
    updateCamera(); publish(true); focus(); invalidate();
  }
  function leave(notify = true) {
    if (!inside) return;
    const shop = returnShop || inside; inside = null; disposeGroup(room); room = null; roomData = null; targets.length = 0;
    outside.visible = true; scene.fog = fog; sun.castShadow = !economical; renderer.shadowMap.needsUpdate = true; stop();
    frameView();
    const point = shopEntrance(shop, 7.7); camera.position.set(point.x, EYE_HEIGHT, point.z); yaw = point.yaw + Math.PI; pitch = 0; nearby = null;
    guide.reset(playerPosition());
    if (notify) onLeave();
    stream(true); updateCamera(); publish(true); focus(); invalidate();
  }
  function visit(id) {
    const shop = shopsById.get(id); if (!shop) return;
    if (inside) leave(); stop();
    const point = shopEntrance(shop); camera.position.set(point.x, EYE_HEIGHT, point.z); yaw = point.yaw; pitch = 0;
    guide.reset(playerPosition());
    stream(true); updateCamera(); publish(true); focus(); invalidate();
  }
  function visitStreet(id) {
    const street = streets.find(item => item.id === id); if (!street) return;
    if (inside) leave(); stop();
    const point = streetEntrance(street); camera.position.set(point.x, EYE_HEIGHT, point.z); yaw = point.yaw; pitch = .105;
    guide.reset(playerPosition());
    stream(true); updateCamera(); publish(true); focus(); invalidate();
  }
  function findNearby() {
    if (inside) {
      if (Math.hypot(camera.position.x, camera.position.z - 8) < 2.8 && Math.cos(yaw) < -.3) return { type: 'exit', id: 'exit', label: 'Back to the cloud', hint: 'Walk through the door or tap here' };
      let best, min = 4.3;
      for (const item of roomData.displays) {
        const dx = item.x - camera.position.x, dz = item.z - camera.position.z, distance = Math.hypot(dx, dz);
        if (distance < min && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / Math.max(.01, distance) > .05) { best = item; min = distance; }
      }
      if (best) return { type: 'item', id: best.id, label: best.title, hint: 'Explore workshop · ' + workshopBrief(best) };
      // The entrance is intentionally far enough back to see the aisle. Offer
      // its starter cabinet at reading size even on narrow touch screens.
      const first = roomData.displays[0];
      return first && camera.position.z >= 4 && Math.cos(yaw) > .65
        ? { type: 'item', id: first.id, label: first.title, hint: 'Start here · ' + workshopBrief(first) } : null;
    }
    let best, min = 3.9;
    for (const shop of layout) {
      const local = shopLocalPosition(shop, camera.position.x, camera.position.z);
      const distance = Math.hypot(local.x, local.z - 4.65);
      if (local.z > 4 && distance < min) { best = shop; min = distance; }
    }
    if (best) return { type: best.count ? 'door' : 'closed', id: best.id, label: best.count ? `Enter ${best.name}` : `${best.name} is closed`, hint: best.count ? `${best.count} workshops · Walk through the door or tap here` : 'No workshops in this catalog yet' };
    const toPrizeX = prize.position.x - camera.position.x, toPrizeZ = prize.position.z - camera.position.z;
    if (prize.position.distanceTo(camera.position) > 3.2 && Math.hypot(toPrizeX, toPrizeZ) < 5.95 && -Math.sin(yaw) * toPrizeX - Math.cos(yaw) * toPrizeZ > .95) {
      return { type: 'quest', id: 'quest', label: 'Play a quest', hint: 'Build with AWS · No account needed' };
    }
    const helper = guide.snapshot(), dx = helper.position.x - camera.position.x, dz = helper.position.z - camera.position.z;
    return ['ready', 'roaming', 'arrived'].includes(helper.mode) && guide.canTalk(playerPosition()) && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) > .7 ? { type: 'kiro', id: 'kiro', label: 'Talk to Kiro', hint: 'Choose a service and follow me there' } : null;
  }
  function interact() {
    if (paused) return;
    nearby = findNearby(); if (!nearby) return;
    if (nearby.type === 'door') enter(shopsById.get(nearby.id));
    else if (nearby.type === 'exit') leave();
    else if (nearby.type === 'closed') onClosed(nearby.id);
    else if (nearby.type === 'kiro') callGuide();
    else if (nearby.type === 'quest') onPlay();
    else if (inside) { stop(); if (document.pointerLockElement === canvas) document.exitPointerLock(); onItem(inside.id, nearby.id); }
  }
  function publish(force = false) {
    nearby = findNearby();
    const street = inside ? streets.find(item => item.id === inside.streetId) : streetAtPosition(streets, camera.position.x, camera.position.z);
    const location = street?.name || 'Cloud plaza';
    const helper = guide.snapshot();
    const key = `${inside?.id || ''}:${nearby?.type}:${nearby?.id}:${location}:${helper.mode}:${helper.destination}:${helper.waiting}`;
    const now = performance.now();
    if (force || key !== lastStatus || now - lastPublish > 180) {
      lastStatus = key; lastPublish = now;
      onStatus({ location, streetId: street?.id, nearby, position: playerPosition(), guide: helper });
    }
  }
  function blocked(x, z) {
    if (inside) {
      if (Math.abs(x) > ROOM_HALF_WIDTH - .35 || z < 8 - roomData.depth + .4 || z > 8.6 || (z > 7.65 && Math.abs(x) > 1.2)) return true;
      return roomData.displays.some(item => Math.abs(x - item.x) < DISPLAY_HALF_WIDTH && Math.abs(z - item.z) < DISPLAY_HALF_DEPTH);
    }
    return x < minX || x > maxX || z < minZ || z > maxZ || layout.some(shop => blockedByShop(shop, x, z));
  }
  function step(delta) {
    if (paused) return false;
    const active = name => movement.has(name) || [...keys].some(key => KEY_MOVES[key] === name);
    const turn = Number(active('turnLeft')) - Number(active('turnRight'));
    yaw += turn * delta * 1.7;
    let forward = Number(active('forward')) - Number(active('backward'));
    let right = Number(active('right')) - Number(active('left'));
    const length = Math.hypot(forward, right); if (length) { forward /= length; right /= length; }
    const speed = (active('run') ? 6 : 3.5) * delta;
    const dx = (-Math.sin(yaw) * forward + Math.cos(yaw) * right) * speed;
    const dz = (-Math.cos(yaw) * forward - Math.sin(yaw) * right) * speed;
    if (!blocked(camera.position.x + dx, camera.position.z)) camera.position.x += dx;
    if (!blocked(camera.position.x, camera.position.z + dz)) camera.position.z += dz;
    if (inside && camera.position.z > 8.15 && Math.abs(camera.position.x) < 1.2) { leave(); return true; }
    if (!inside) for (const shop of layout) {
      if (!shop.count) continue;
      const local = shopLocalPosition(shop, camera.position.x, camera.position.z);
      if (Math.abs(local.x) < 1.05 && local.z < 4.6 && local.z > 3.7) { enter(shop); return true; }
    }
    return Boolean(turn || length);
  }
  // Use a separate lens for the cabinet so closing it restores the exact player pose.
  const computerCamera = camera.clone();
  // Keep the lens in the gap between rows. Adjust the FOV, not the distance,
  // to fit the 1.1-unit screen in the browser's 80% viewport height.
  const screenDistance = 1.89;
  const screenFov = THREE.MathUtils.radToDeg(2 * Math.atan(1.1 / (1.6 * screenDistance)));
  const screenPose = new THREE.Vector3();
  let display = null, zoom = 0, questScene = null, previewing = false;
  // Load the model builder with the optional React quest panel. The scene
  // still shares this world's single renderer and animation loop.
  function showQuest(options) {
    if (disposed) return;
    if (!options) {
      questScene?.dispose(); questScene = null;
    } else {
      const { createQuestScene, quest, progress, area, sample } = options;
      questScene ||= createQuestScene({ group, roundBox, box, drum, sphere, batchStaticGeometry,
        resource, disposeGroup, sign, textTexture, geometry, material }, canvas, invalidate, motion);
      questScene.setup(quest, progress, area, sample);
    }
    lastTime = 0; invalidate();
  }
  function viewComputer(id) {
    previewing = Boolean(id);
    if (display) display.cover.visible = true;
    display = id ? roomData?.displays.find(item => item.id === id) : null;
    host.dataset.computer = display ? 'approaching' : 'idle';
    if (display) {
      screenPose.set(display.x, 2, display.z - .035 + screenDistance);
      // Only animate within the same clear aisle. A directory jump or side
      // approach from another row would pass through the intervening games.
      const inAisle = camera.position.z >= display.z + DISPLAY_HALF_DEPTH &&
        !roomData.displays.some(other => other.z > display.z && other.z - DISPLAY_HALF_DEPTH <= camera.position.z);
      zoom = motion.matches || !inAisle || screenPose.distanceTo(camera.position) > 4.5 ? 1 : 0;
    }
    invalidate();
  }
  function renderComputer(delta) {
    zoom = Math.min(1, zoom + delta / .38);
    const progress = zoom * zoom * (3 - 2 * zoom);
    computerCamera.aspect = camera.aspect;
    computerCamera.fov = THREE.MathUtils.lerp(camera.fov, screenFov, progress);
    computerCamera.updateProjectionMatrix();
    computerCamera.position.lerpVectors(camera.position, screenPose, progress);
    computerCamera.quaternion.identity().slerp(camera.quaternion, 1 - progress);
    display.cover.visible = zoom < 1;
    renderer.render(scene, computerCamera);
    if (zoom < 1) invalidate();
    else {
      host.dataset.computer = 'ready';
      lastTime = 0;
    }
  }
  // The finale borrows the skyline for a wide shot. It never moves the visitor,
  // streams a new district, or changes their current shop, guide or theme.
  let skyShow = false;
  const balcony = new THREE.PerspectiveCamera(55, 1, .08, 180);
  balcony.position.set(0, 9.8, -.55);
  function renderBalcony() {
    balcony.aspect = camera.aspect;
    balcony.fov = THREE.MathUtils.clamp(62 / Math.sqrt(camera.aspect / 1.3), 52, 80);
    balcony.rotation.set(.122 + balcony.fov * .004, Math.PI, 0, 'YXZ');
    balcony.updateProjectionMatrix();
    const night = dome.material.uniforms.night.value;
    const wasOutside = outside.visible;
    const previousFog = scene.fog;
    outside.visible = true;
    if (room) room.visible = false;
    dome.position.copy(balcony.position);
    dome.material.uniforms.night.value = 1;
    scene.fog = fog;
    renderer.render(scene, balcony);
    scene.fog = previousFog;
    dome.material.uniforms.night.value = night;
    outside.visible = wasOutside;
    if (room) room.visible = true;
  }
  function scaleBuffer(moving) {
    if (economical) {
      // On slower renderers, reduce fill cost while walking. Restore detail
      // when the player stops to read a cabinet or inspect a shop.
      const scale = moving ? Math.min(.85, Math.max(.56, 800 / host.clientWidth)) : 1;
      const ratio = Math.min(window.devicePixelRatio || 1, scale);
      if (renderer.getPixelRatio() !== ratio) {
        renderer.setPixelRatio(ratio);
        lamps.uniforms.pixels.value = canvas.height / 2;
      }
    }
  }
  function render(now) {
    frame = 0; if (disposed || unavailable) return;
    const elapsed = Math.max(0, lastTime ? (now - lastTime) / 1000 : 1 / 60);
    const delta = Math.min(.25, elapsed); lastTime = now;
    if (paused) scaleBuffer(false);
    if (skyShow) { renderBalcony(); lastTime = 0; return; }
    if (questScene && !previewing) {
      if (questScene.render(renderer, delta) && focused && !document.hidden) invalidate();
      else lastTime = 0;
      return;
    }
    if (inside && display) { renderComputer(delta); return; }
    // Keep walking speed stable on slower GPUs, with small collision-safe steps.
    // Keep a walking step below 8 cm so repeated contact with shutters stays stable.
    const steps = Math.max(1, Math.ceil(delta / .022)); let moving = false;
    for (let i = 0; i < steps; i++) moving = step(delta / steps) || moving;
    if (!economical) {
      slowFrames = elapsed > .05 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
      if (slowFrames >= 5) {
        economical = true; sun.castShadow = false; renderer.shadowMap.enabled = false;
      }
    }
    scaleBuffer(moving);
    if (moving && hovered) setHover(null);
    updateCamera(); stream();
    if (!inside) updateFestival(delta);
    const guiding = guide.update(delta, now, playerPosition(), !inside && !paused && focused && !document.hidden);
    let animating = false;
    if (!inside) for (const [id, door] of doors) {
      const shop = shopsById.get(id), local = shopLocalPosition(shop, camera.position.x, camera.position.z);
      const target = Math.abs(local.x) < 2.5 && local.z < 8.5 && local.z > 4 ? 1 : 0;
      if (Math.abs(door.userData.open - target) > .005) {
        door.userData.open = THREE.MathUtils.damp(door.userData.open, target, 9, delta || .016);
        for (const leaf of door.children) leaf.position.x = leaf.userData.side * (.6 + door.userData.open * 1.2);
        animating = true;
      }
    }
    if (!inside && renderer.shadowMap.needsUpdate) {
      sun.position.set(camera.position.x - 16, 30, camera.position.z - 15);
      sun.target.position.set(camera.position.x, 0, camera.position.z);
      renderer.shadowMap.needsUpdate = true;
    }
    publish(!moving && !animating && !guiding); renderer.render(scene, camera);
    if (moving || animating || guiding) invalidate(); else lastTime = 0;
  }
  function frameView() {
    const standard = THREE.MathUtils.clamp(65 / Math.sqrt(camera.aspect / 1.35), 63, 86);
    // Keep the inner pair of cabinets in frame in portrait without distorting the street.
    const aisle = THREE.MathUtils.radToDeg(2 * Math.atan(.605 / camera.aspect));
    camera.fov = inside ? Math.max(standard, Math.min(aisle, 105)) : standard;
    camera.updateProjectionMatrix();
  }
  function resize() {
    if (!host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    frameView();
    prize.position.x = -Math.min(1.85, camera.aspect * 2.23);
    lamps.uniforms.pixels.value = canvas.height / 2;
    questScene?.resize();
    invalidate();
  }
  const observer = new ResizeObserver(resize); observer.observe(host);
  function keydown(event) {
    if (event.code === 'Escape') { stop(); if (document.pointerLockElement === canvas) document.exitPointerLock(); return; }
    if (paused || unavailable || event.target instanceof HTMLElement && event.target.closest('input,select,textarea,button,a')) return;
    if (KEY_MOVES[event.code]) { event.preventDefault(); keys.add(event.code); invalidate(); }
    if (event.code === 'KeyE' && !event.repeat) { event.preventDefault(); interact(); }
  }
  function keyup(event) { keys.delete(event.code); }
  function look(dx, dy) { if (paused) return; yaw -= dx * .003; pitch = THREE.MathUtils.clamp(pitch - dy * .003, -1.15, 1.15); invalidate(); }
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    cursor.set(x / rect.width * 2 - 1, 1 - y / rect.height * 2);
    raycaster.setFromCamera(cursor, camera);
    if (inside) {
      const hit = raycaster.intersectObjects(targets, false)[0];
      if (!hit || hit.distance > 12) return null;
      const item = roomData.displays.find(entry => entry.id === hit.object.userData.itemId);
      return { type: 'item', id: item.id, label: item.title };
    }
    if (prize.visible && raycaster.intersectObjects(prizeTargets, false)[0]?.distance < 12) {
      return { type: 'quest', id: 'quest', label: 'Play a quest' };
    }
    if (guide.canTalk(playerPosition()) && raycaster.intersectObjects(guide.model.targets, false)[0]) {
      return { type: 'kiro', id: 'kiro', label: 'Call Kiro' };
    }
    const front = raycaster.intersectObjects([...facades.values()], false)[0];
    if (!front || front.distance > 24) return null;
    const shop = shopsById.get(front.object.userData.shopId);
    if (shopLocalPosition(shop, camera.position.x, camera.position.z).z < 4) return null;
    return { type: 'shop', id: shop.id, label: (shop.count ? 'Enter ' : 'About ') + shop.name };
  }
  function setHover(hit, event) {
    if (hovered?.id !== hit?.id) {
      hovered = hit;
      tooltip.hidden = !hit;
      canvas.style.cursor = hit ? 'pointer' : '';
      if (hit) tooltip.textContent = hit.label;
      if (inside) { refreshScreens(); invalidate(); }
    }
    if (!hit) return;
    const rect = canvas.getBoundingClientRect();
    const x = THREE.MathUtils.clamp(event.clientX - rect.left - tooltip.offsetWidth / 2, 8, rect.width - tooltip.offsetWidth - 8);
    const y = event.clientY - rect.top;
    tooltip.style.transform = 'translate(' + x + 'px,' + (y > tooltip.offsetHeight + 22 ? y - tooltip.offsetHeight - 14 : y + 21) + 'px)';
  }
  function pointerDown(event) {
    if (paused || unavailable || event.button !== 0 || document.pointerLockElement === canvas) return;
    focus(); setHover(null);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, dragged: false };
    canvas.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    if (paused || unavailable || document.pointerLockElement === canvas) return;
    if (!pointer) { if (event.pointerType === 'mouse') setHover(pick(event), event); return; }
    if (pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 5) pointer.dragged = true;
    if (pointer.dragged) look(dx, dy);
    pointer.x = event.clientX; pointer.y = event.clientY;
  }
  function pointerUp(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const tap = !pointer.dragged && !paused;
    pointer = null;
    if (!tap) return;
    const hit = pick(event);
    if (!hit) return;
    stop();
    if (hit.type === 'quest') onPlay();
    if (hit.type === 'item') onItem(inside.id, hit.id);
    if (hit.type === 'kiro') callGuide();
    if (hit.type === 'shop') enter(shopsById.get(hit.id));
  }
  const mouseMove = event => { if (document.pointerLockElement === canvas) look(event.movementX, event.movementY); };
  const pointerLockChange = () => { if (document.pointerLockElement !== canvas) stop(); };
  const cancelPointer = () => { pointer = null; setHover(null); };
  const visibility = () => { if (document.hidden) { stop(); cancelAnimationFrame(frame); frame = 0; } else invalidate(); };
  const contextLost = event => { event.preventDefault(); delete host.dataset.computer; unavailable = true; stop(); cancelAnimationFrame(frame); frame = 0; onUnavailable(); };
  const blur = () => { focused = false; stop(); }, regainFocus = () => { focused = true; invalidate(); };
  const events = [
    [canvas, 'pointerdown', pointerDown], [canvas, 'pointermove', pointerMove], [canvas, 'pointerup', pointerUp],
    [canvas, 'pointercancel', cancelPointer], [canvas, 'pointerleave', () => setHover(null)],
    [canvas, 'webglcontextlost', contextLost],
    [window, 'keydown', keydown], [window, 'keyup', keyup], [window, 'blur', blur], [window, 'focus', regainFocus],
    [document, 'mousemove', mouseMove], [document, 'pointerlockchange', pointerLockChange],
    [document, 'visibilitychange', visibility],
  ];
  events.forEach(([target, name, fn]) => target.addEventListener(name, fn));
  resize();
  // A deep link only needs its destination. Build the street on first exit.
  const initial = shopsById.get(initialService);
  if (initial?.count) {
    enter(initial, false);
  } else if (initial) {
    visit(initial.id);
    queueMicrotask(() => { if (!disposed) onLeave(); });
  } else if (initialCategory && streets.some(street => street.id === initialCategory)) {
    visitStreet(initialCategory);
  } else {
    guide.reset(playerPosition());
    stream(true);
    updateCamera();
  }
  queueMicrotask(() => { if (!disposed) publish(true); }); invalidate();
  function callGuide() { if (inside) leave(); stop(); guide.call(playerPosition()); publish(true); focus(); invalidate(); }
  return {
    focus, visit, visitStreet, leave, interact, callGuide, viewComputer, setDaylight, setInventory, filterScreens, showQuest,
    showSky(value) { skyShow = value; invalidate(); },
    rotateQuest(delta) { questScene?.rotate(delta); },
    guideTo(id) { if (inside) leave(); stop(); guide.guideTo(id, playerPosition()); publish(true); focus(); invalidate(); },
    cancelGuide() { guide.cancel(); publish(true); invalidate(); },
    move(direction, pressed) { if (paused && pressed) return; if (pressed) movement.add(direction); else movement.delete(direction); invalidate(); },
    pause(value) { if (paused === value) return; paused = value; stop(); if (value && document.pointerLockElement === canvas) document.exitPointerLock(); invalidate(); },
    setService(id) { if ((inside?.id || '') === (id || '')) return; const shop = shopsById.get(id); if (shop?.count) enter(shop, false); else if (inside) leave(false); else if (shop) { visit(id); queueMicrotask(() => { if (!disposed) onLeave(); }); } },
    mouseLook() { focus(); try { const result = canvas.requestPointerLock?.(); result?.catch(() => {}); } catch { /* Drag-to-look remains available. */ } },
    home() { if (inside) leave(); stop(); camera.position.set(WORLD_START.x, EYE_HEIGHT, WORLD_START.z); yaw = WORLD_START.yaw; pitch = .105; guide.reset(playerPosition()); stream(true); publish(true); focus(); invalidate(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      cancelAnimationFrame(frame);
      observer.disconnect();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      events.forEach(([target, name, fn]) => target.removeEventListener(name, fn));

      questScene?.dispose();
      guide.dispose();
      for (const owner of detailed.values()) disposeGroup(owner);
      disposeGroup(room);
      disposeGroup(outside);
      for (const item of [geometry, plane, puff, cylinder, ...rounded.values()]) item.dispose();
      for (const item of [vertexMaterial, glowMaterial, ...materials.values()]) item.dispose();
      sun.shadow.dispose();
      for (const mesh of [distant, distantHeads, distantWindows, stripes]) mesh.dispose();
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      delete host.dataset.computer;
      tooltip.remove();
      canvas.remove();
    },
  };
}
