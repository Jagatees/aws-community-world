import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import icons from '../data/aws-service-icons.json';
import { createKiroGuide } from './kiroWorldGuide';
import { BLOCK_SPACING, DISPLAY_HALF_DEPTH, DISPLAY_HALF_WIDTH, LANE_CENTERS, ROOM_HALF_WIDTH, WORLD_START, blockedByShop, buildStreetLayout, interiorLayout, shopEntrance, shopLocalPosition, streetAtPosition, streetEntrance } from './workshopWorldLayout';

const shortName = name => name.replace(/^(Amazon|AWS)\s+/, '');
const EYE_HEIGHT = 1.72;
const KEY_MOVES = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'backward', ArrowDown: 'backward', KeyA: 'left', KeyD: 'right', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ShiftLeft: 'run', ShiftRight: 'run' };

// One persistent first-person world. Nearby storefronts are streamed while distant
// buildings use instancing. Crossing a doorway loads that shop's complete interior.
export function createWorkshopWorld(host, { services, workshops, counts, darkMode, initialService, initialCategory, onEnter, onLeave, onItem, onClosed, onStatus, onUnavailable, onGuideReady }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
  catch { queueMicrotask(onUnavailable); return null; }
  let disposed = false, unavailable = false, paused = false, focused = true, frame = 0, lastTime = 0;
  let yaw = WORLD_START.yaw, pitch = 0, inside = null, room = null, roomData = null, nearby = null;
  let lastStatus = '', lastPublish = 0, streamKey = '', pointer = null, returnShop = null;
  let slowFrames = 0, economical = false;
  const movement = new Set(), keys = new Set();
  const world = buildStreetLayout(services, counts);
  const { shops: layout, streets, maxRows, bounds } = world;
  const shopsById = new Map(layout.map(shop => [shop.id, shop]));
  const stock = new Map(layout.map(shop => [shop.id, workshops.filter(item => item.serviceIds.includes(shop.id)).sort((a, b) => a.title.localeCompare(b.title))]));
  const scene = new THREE.Scene();
  const sky = darkMode ? '#ae6799' : '#ff9e88';
  const fog = new THREE.Fog(sky, 24, 95);
  scene.background = new THREE.Color(sky); scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(68, 1, .08, 180);
  camera.rotation.order = 'YXZ'; camera.position.set(WORLD_START.x, EYE_HEIGHT, WORLD_START.z);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  // Only nearby streamed buildings cast shadows, and idle frames reuse the map.
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Walk through the workshop world. W A S D to move, arrow keys to turn, drag to look, E to interact.');
  host.appendChild(canvas);
  host.dataset.computer = 'idle';
  const outside = new THREE.Group(); scene.add(outside);
  const geometry = new THREE.BoxGeometry(1, 1, 1), plane = new THREE.PlaneGeometry(1, 1), puff = new THREE.SphereGeometry(1, 16, 10);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
  const rounded = new Map(), batchable = new Set([geometry, puff, cylinder]);
  const materials = new Map();
  const vertexMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .52, metalness: .08 });
  const glowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });
  const detailed = new Map();
  const doors = new Map();
  const targets = [];
  const raycaster = new THREE.Raycaster(), cursor = new THREE.Vector2();
  const { minX, maxX, minZ, maxZ } = bounds;
  const centerX = (minX + maxX) / 2, worldWidth = maxX - minX;
  const sun = new THREE.DirectionalLight('#ffdab8', 2.15);
  sun.position.set(-16, 30, -15); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = .12; sun.shadow.bias = -.0005;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 75 });
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#cfbcff', '#a176ab', 1.55));

  function invalidate() { if (!disposed && !unavailable && !frame) frame = requestAnimationFrame(render); }
  function material(color, glow = false) {
    const key = color + glow;
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: .52, metalness: .08, ...(glow ? { emissive: color, emissiveIntensity: .65 } : {}) }));
    return materials.get(key);
  }
  function box(parent, pos, scale, color, glow = false) {
    const mesh = new THREE.Mesh(geometry, material(color, glow)); mesh.position.set(...pos); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  }
  function sphere(parent, pos, scale, color) {
    const mesh = new THREE.Mesh(puff, material(color)); mesh.position.set(...pos); mesh.scale.set(...scale); parent.add(mesh); return mesh;
  }
  function roundBox(parent, pos, size, color, radius = .12, glow = false) {
    const key = [...size, radius].join(':');
    if (!rounded.has(key)) {
      const source = new RoundedBoxGeometry(...size, radius >= .15 ? 2 : 1, radius);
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
    ctx.fillStyle = '#f6f2e9'; ctx.font = `600 ${wide ? 64 : 43}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = []; let line = '';
    for (const word of title.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width - 64) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    const maxLines = wide ? 2 : 4, shown = lines.slice(0, maxLines);
    const leading = wide ? 64 : 52, top = (wide ? 76 : subtitle ? 175 : 200) - (shown.length - 1) * leading / 2;
    shown.forEach((value, index) => ctx.fillText(value + (index === maxLines - 1 && lines.length > maxLines ? '…' : ''), width / 2, top + index * leading, width - 64));
    if (subtitle) { ctx.font = `500 ${wide ? 25 : 28}px system-ui, sans-serif`; ctx.fillStyle = '#ffce86'; ctx.fillText(subtitle, width / 2, height - 32, width - 64); }
    const texture = resource(owner, new THREE.CanvasTexture(element)); texture.colorSpace = THREE.SRGBColorSpace; return texture;
  }
  function sign(owner, parent, position, size, texture) {
    const mat = resource(owner, new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, toneMapped: false }));
    const mesh = new THREE.Mesh(plane, mat); mesh.position.set(...position); mesh.scale.set(size[0], size[1], 1); parent.add(mesh); return mesh;
  }
  function icon(owner, parent, position, size, shop) {
    const entry = icons[shop.id];
    if (!entry) return;
    const texture = resource(owner, new THREE.TextureLoader().load(entry.src, value => {
      if (disposed || owner.userData.disposed) { value.dispose(); return; }
      value.colorSpace = THREE.SRGBColorSpace; invalidate();
    }, undefined, () => {}));
    texture.colorSpace = THREE.SRGBColorSpace; sign(owner, parent, position, [size, size], texture);
  }
  // Flatten the underside so the head clears the entrance and the vestibule.
  const headShape = new THREE.SphereGeometry(1, 32, 20);
  const vertices = headShape.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) < 0) vertices.setY(i, vertices.getY(i) * .42);
  }
  headShape.computeVertexNormals();
  batchable.add(headShape);
  const coats = ['#ff725c', '#69dcca', '#ffbd35', '#b987ff', '#61aaff', '#ff7bae'];
  const toyVariant = shop => (shop.block * 2 + shop.avenue + Number(shop.rotation < 0)) % coats.length;
  // Each tent is a giant toy animal. All feet and windows sit inside the shop footprint.
  function toyHouse(root, shop, open) {
    const variant = toyVariant(shop);
    const coat = coats[variant];
    const cream = '#fff0cb', ink = '#311c44';
    const head = group(root, [0, 5.52, -.4]);
    const face = new THREE.Mesh(headShape, material(coat));
    face.scale.set(4.95, 3.44, 4.72);
    head.add(face);
    for (const side of [-1, 1]) {
      const ear = group(head, [side * 2.75, 2.94, .95]);
      ear.rotation.z = -side * .32;
      const height = [1.46, 2.94, 1.25, 1.8, 2.45, 1.1][variant];
      sphere(ear, [0, 0, 0], [1.25, height, 1.05], coat);
      sphere(ear, [0, .02, .42], [.9, height * .78, .77], '#ff7593');
      sphere(head, [side * 1.47, 1.61, 3.82], [.34, .47, .29], ink);
      sphere(head, [side * 1.56, 1.76, 4.08], [.095, .11, .07], cream);
      sphere(head, [side * 2.38, .92, 3.59], [.56, .23, .21], '#ff547b');
      sphere(head, [side * .42, 1.1, 4.14], [.58, .42, .31], cream);
      roundBox(root, [side * 3.16, 2.1, -.15], [3.72, 4.2, 8.72], coat, .72);
      const window = group(root, [side * 3.22, 1.98, 4.22]);
      for (const [radius, z, color] of [[1.38, 0, ink], [1.28, .1, cream], [1.15, .2, open ? '#ffad46' : '#574572']]) {
        drum(window, [0, 0, z], [radius, .17, radius], color, open && z === .2).rotation.x = Math.PI / 2;
      }
      for (const angle of [0, Math.PI / 2]) box(window, [0, 0, .32], [.11, 2.36, .11], ink).rotation.z = angle;
      for (let j = -1; j <= 1; j++) sphere(window, [j * .53, -1.55, .1], [.44, .48, .46], cream);
      for (let j = 0; j < 3; j++) {
        const flower = group(root, [side * 4.63, 0, 4.35 - j * .6]);
        const h = 1.12 + j * .48;
        drum(flower, [0, h / 2, 0], [.043, h, .043], '#3e9a77');
        sphere(flower, [0, h, 0], [.36, .36, .36], candy[(variant + j) % 4]);
        sphere(flower, [-.1, h + .14, .28], [.09, .09, .09], cream);
      }
    }
    sphere(head, [0, 1.38, 4.39], [.25, .18, .16], ink);
    roundBox(root, [0, 4.64, 4.21], [8.52, 2.27, .65], '#ffc052', .31);
    roundBox(root, [0, 4.64, 4.54], [8.18, 1.95, .15], ink, .16);
    icon(root, root, [-3.14, 4.65, 4.64], 1.4, shop);
    sign(root, root, [.78, 4.65, 4.64], [6.14, 1.65], textTexture(root, shortName(shop.name), open ? `${shop.count} WORKSHOPS` : 'NO WORKSHOPS YET', null, true));
    for (let i = -7; i <= 7; i++) {
      const color = i % 2 ? coat : cream;
      box(root, [i * .59, 3.49, 4.69], [.59, .12, 1.04], color).rotation.x = .22;
      roundBox(root, [i * .59, 3.29, 5.18], [.59, .32, .14], color, .1);
      for (const y of [3.64, 5.65]) box(root, [i * .54, y, 4.55], [.11, .11, .08], cream, true);
    }
  }
  function storefront(shop) {
    const root = group(outside, [shop.x, 0, shop.z]); root.rotation.y = shop.rotation;
    root.scale.y = .85;
    root.userData.castShadow = true;
    const open = Boolean(shop.count);
    toyHouse(root, shop, open);
    for (const x of [-1.32, 1.32]) {
      roundBox(root, [x, 1.75, 4.55], [.25, 3.5, .48], '#e3c89e', .1);
      box(root, [x * .92, 1.75, 4.81], [.04, 3.1, .03], '#ffe2ab', open);
    }
    roundBox(root, [0, 3.5, 4.55], [2.9, .28, .48], '#e3c89e', .12);
    box(root, [0, 3.45, 4.81], [2.4, .045, .03], '#ffe2ab', open);
    if (open) {
      // A visible, warm vestibule behind doors that slide clear of the entrance.
      box(root, [0, 1.75, -1.75], [2.6, 3.5, .12], '#eec99e', true);
      for (const x of [-1.45, 1.45]) box(root, [x, 1.75, 1.35], [.12, 3.5, 6.1], '#efcfaa');
      roundBox(root, [0, .85, -.65], [2.6, 1.65, 1], '#c4966c', .1);
      roundBox(root, [0, 1.73, -.65], [2.9, .16, 1.15], '#f2ddbd', .07);
      roundBox(root, [0, 2.3, -.8], [1.7, .95, .15], '#304d67', .1);
      icon(root, root, [0, 2.3, -.7], .7, shop);

      const door = group(root, [0, 0, 4.63]); door.userData.dynamic = true; door.userData.open = 0;
      const glass = resource(root, new THREE.MeshStandardMaterial({ color: '#c8e5eb', transparent: true, opacity: .14, roughness: .18, depthWrite: false }));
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
      box(root, [0, 1.7, 4.7], [2.4, 3.3, .14], '#81909e');
      for (let i = 0; i < 15; i++) box(root, [0, .18 + i * .22, 4.79], [2.35, .04, .04], '#5b697b');
      sign(root, root, [0, 1.75, 4.84], [2.15, 1], textTexture(root, 'CLOSED', 'No workshops yet'));
    }
    // Hang the lights between buildings, above the walkable area.
    if (shop.rotation > 0) {
      const strand = group(root, [0, 0, 9.5]);
      for (let i = -6; i <= 6; i++) {
        const y = 7.2 + .03 * i * i;
        box(strand, [0, y, i * .77], [.035, .04, .8], '#412550').rotation.x = -i * .062;
        drum(strand, [0, y - .12, i * .77], [.05, .24, .05], '#49234e');
        drum(strand, [0, y - .37, i * .77], [.14, .35, .14], i % 2 ? '#ff5277' : '#ffcf59', true);
        drum(strand, [0, y - .37, i * .77], [.145, .065, .145], '#fff4b2', true);
      }
    }
    batchStaticGeometry(root);
    return root;
  }

  function tiledFloor(owner, parent, x, z, width, depth, warm = false, y = .015) {
    const element = document.createElement('canvas'); element.width = element.height = 512;
    const ctx = element.getContext('2d');
    ctx.fillStyle = warm ? '#a49281' : '#291d49'; ctx.fillRect(0, 0, 512, 512);
    const palette = warm ? ['#573987', '#302150', '#573987', '#302150'] : ['#493665', '#483868', '#423264', '#453568'];
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      const px = col * 128, py = row * 128;
      ctx.fillStyle = palette[(row * 3 + col) % palette.length]; ctx.fillRect(px + 1, py + 1, 125, 125);
      ctx.fillStyle = '#ffffff38'; ctx.fillRect(px + 2, py + 2, 123, 1); ctx.fillRect(px + 2, py + 2, 1, 123);
      ctx.fillStyle = '#13274618'; ctx.fillRect(px + 2, py + 125, 123, 1);
    }
    // Scatter printed confetti over the midway without adding draw calls.
    for (let i = 1; i <= 74; i++) {
      ctx.save();
      ctx.translate(8 + (i * 137 % 496), 8 + (i * i * 53 % 496));
      ctx.rotate(i * 2.4);
      ctx.fillStyle = ['#ff7388', '#ffce64', '#75efdb', '#bb85ff'][i % 4];
      ctx.fillRect(-2, -5, 4, 10);
      ctx.restore();
    }
    const map = resource(owner, new THREE.CanvasTexture(element)); map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(width / 6.4, depth / 6.4);
    map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const mat = resource(owner, new THREE.MeshStandardMaterial({ map, roughness: .66, metalness: .05 }));
    const mesh = new THREE.Mesh(plane, mat); mesh.position.set(x, y, z); mesh.rotation.x = -Math.PI / 2; mesh.scale.set(width, depth, 1); mesh.receiveShadow = true; parent.add(mesh);
  }

  const candy = ['#ff477b', '#ffac24', '#23e0cd', '#a473ff'];
  // A connected cloud deck: compact lanes and circuit traces, with no falling gaps.
  box(outside, [centerX, -.3, (maxZ + minZ - 1) / 2], [worldWidth + 1, .55, maxZ - minZ + 1], '#d7d4e1');
  tiledFloor(outside, outside, centerX, (maxZ + minZ) / 2, worldWidth + 1, maxZ - minZ, false);
  for (const x of LANE_CENTERS) {
    for (const side of [-1, 1]) {
      box(outside, [x + side * 3.6, .032, (maxZ - 12) / 2], [.12, .02, maxZ + 12], '#ff637f', true);
      box(outside, [x + side * 3.35, .032, (maxZ - 12) / 2], [.035, .02, maxZ + 12], '#ffd568', true);
    }
  }
  const paint = [];
  for (let row = 0; row <= maxRows; row++) {
    const z = row * BLOCK_SPACING - BLOCK_SPACING / 2;
    box(outside, [centerX, .031, z], [worldWidth, .012, .07], '#d6fff5', true);
    for (const x of LANE_CENTERS) {
      for (const side of [-1, 1]) {
        const arrow = box(outside, [x + side * .19, .052, z + side * .19], [.07, .015, .55], '#defff8', true); arrow.rotation.y = side * Math.PI / 4;
      }
      paint.push([x, .052, z + 3, .12, .02, 1.1]);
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
  // A twilight dome follows the viewer, while the attractions stay in world space.
  const dome = new THREE.Mesh(resource(outside, new THREE.SphereGeometry(150, 48, 32)),
    resource(outside, new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 dir;
        void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec3 dir;
        void main(){
          vec3 d = normalize(dir);
          vec3 sky = mix(vec3(1.,.38,.26), vec3(.24,.095,.48), smoothstep(.01,.38,d.y));
          sky = mix(sky, vec3(.014,.018,.14), smoothstep(.26,.86,d.y));
          vec3 p = d * 92.;
          float seed = fract(sin(dot(floor(p),vec3(13.,71.,31.)))*4231.);
          float star = (1.-smoothstep(.02,.16,length(fract(p)-.5))) * step(.80,seed);
          gl_FragColor = vec4(sky + star * smoothstep(.12,.42,d.y),1.);
          #include <colorspace_fragment>
        }`,
    })));
  outside.add(dome);
  const wheel = group(outside, [0, 16, 43]);
  wheel.userData.dynamic = true;
  const cabins = [];
  for (const radius of [8.5, 9, 2]) {
    const rim = new THREE.Mesh(resource(wheel, new THREE.TorusGeometry(radius, .095, 6, 96)),
      material(radius === 9 ? '#ff577c' : '#ffcf66', true));
    wheel.add(rim);
  }
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8;
    const arm = group(wheel); arm.rotation.z = angle;
    box(arm, [0, 4.5, 0], [.105, 9, .14], '#ffd194', true);
    box(arm, [1.62, 8.16, 0], [.11, 3.36, .11], '#ff87b2', true).rotation.z = 1.37;
    const cabin = group(wheel, [-9 * Math.sin(angle), 9 * Math.cos(angle), -.55]);
    cabin.userData.dynamic = true;
    roundBox(cabin, [0, -.62, 0], [1.55, .85, 1.1], candy[i % 4], .25, true);
    roundBox(cabin, [0, .07, 0], [1.32, .65, .95], '#492b73', .13);
    roundBox(cabin, [0, .46, 0], [1.59, .2, 1.1], '#ffe296', .1, true);
    batchStaticGeometry(cabin); cabins.push(cabin);
  }
  drum(wheel, [0, 0, 0], [1.68, 1.4, 1.68], '#fc557a', true).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) box(wheel, [0, 0, -.75], [.25, 2.6, .1], '#fff4ac', true).rotation.z = i * Math.PI / 4;
  batchStaticGeometry(wheel);
  for (const side of [-1, 1]) {
    box(outside, [side * 2.25, 11, 44], [.62, 11.5, .65], '#662f79').rotation.z = side * .42;
    cloud(outside, side * 4.5, 6, 44, 1.8);
  }
  const balloons = [];
  for (let i = 0; i < 12; i++) {
    const balloon = group(outside, [(i % 3) * 32 + (i % 2 ? -14 : 9), 11 + i % 4 * 2, 12 + i * 10]);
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
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let festivalTime = 0;
  function updateFestival(delta) {
    dome.position.copy(camera.position);
    if (motion.matches || paused || !focused || document.hidden) return;
    festivalTime += delta;
    wheel.rotation.z = festivalTime * .16;
    for (const cabin of cabins) cabin.rotation.z = -wheel.rotation.z;
    balloons.forEach((balloon, i) => {
      balloon.position.y = 11 + i % 4 * 2 + Math.sin(festivalTime * .85 + i) * .65;
      balloon.rotation.z = .09 * Math.sin(festivalTime + i);
    });
  }
  for (let i = 0; i < 12; i++) batchStaticGeometry(cloud(outside, -15 + (i % 4) * 32, 15 + (i % 3) * 5, 30 + Math.floor(i / 4) * 45, 1.7 + i % 2));
  const stripes = new THREE.InstancedMesh(geometry, material('#c9f9ef', true), paint.length);
  const dummy = new THREE.Object3D();
  paint.forEach((p, i) => { dummy.position.set(p[0], p[1], p[2]); dummy.scale.set(p[3], p[4], p[5]); dummy.updateMatrix(); stripes.setMatrixAt(i, dummy.matrix); }); outside.add(stripes);
  const distant = new THREE.InstancedMesh(geometry, material('#ffffff'), layout.length);
  const distantHeads = new THREE.InstancedMesh(puff, distant.material, layout.length);
  function distantMatrix(index, hidden) {
    const shop = layout[index];
    dummy.position.set(shop.x, 1.8, shop.z);
    dummy.scale.set(hidden ? 0 : 8.6, hidden ? 0 : 3.6, hidden ? 0 : 10);
    dummy.updateMatrix();
    distant.setMatrixAt(index, dummy.matrix);
    dummy.position.y = 4.7;
    dummy.scale.set(hidden ? 0 : 4.72, hidden ? 0 : 2.92, hidden ? 0 : 4.95);
    dummy.updateMatrix();
    distantHeads.setMatrixAt(index, dummy.matrix);
  }
  layout.forEach((shop, index) => {
    distantMatrix(index, false);
    const color = new THREE.Color(coats[toyVariant(shop)]);
    distant.setColorAt(index, color);
    distantHeads.setColorAt(index, color);
  });
  outside.add(distant, distantHeads);
  batchStaticGeometry(outside);
  const playerPosition = () => ({ x: camera.position.x, z: camera.position.z, yaw });
  const guide = createKiroGuide({ parent: outside, world, invalidate, onReady: () => { stop(); if (document.pointerLockElement === canvas) document.exitPointerLock(); onGuideReady(); } });
  guide.reset(playerPosition());
  function stream(force = false) {
    if (inside) return;
    const key = `${Math.floor(camera.position.x / 8)}:${Math.floor(camera.position.z / 8)}`;
    if (!force && key === streamKey) return;
    streamKey = key;
    layout.forEach((shop, index) => {
      const distance = Math.hypot(shop.x - camera.position.x, shop.z - camera.position.z);
      if (distance < 38 && !detailed.has(shop.id)) { detailed.set(shop.id, storefront(shop)); distantMatrix(index, true); }
      else if (distance > 48 && detailed.has(shop.id)) { disposeGroup(detailed.get(shop.id)); detailed.delete(shop.id); doors.delete(shop.id); distantMatrix(index, false); }
    });
    distant.instanceMatrix.needsUpdate = distantHeads.instanceMatrix.needsUpdate = true;
    renderer.shadowMap.needsUpdate = true;
  }
  function buildInterior(shop) {
    room = group(scene); roomData = interiorLayout(stock.get(shop.id));
    const depth = roomData.depth, center = 8 - depth / 2, width = ROOM_HALF_WIDTH * 2;

    box(room, [0, -.12, center], [width, .2, depth], '#bfa98d');
    tiledFloor(room, room, 0, center, width, depth, true, 0);
    for (const x of [-1.45, 1.45]) box(room, [x, .015, center], [.075, .02, depth], '#ffe5a7', true);
    box(room, [0, 5.8, center], [width, .2, depth], '#341645');
    for (const x of [-ROOM_HALF_WIDTH, ROOM_HALF_WIDTH]) {
      box(room, [x, 2.9, center], [.2, 5.8, depth], '#361e58');
      box(room, [x * .98, .32, center], [.15, .64, depth], '#9a4b98');
      box(room, [x * .98, 3.3, center], [.15, .09, depth], '#ffdda3', true);
    }
    box(room, [0, 2.9, 8 - depth], [width, 5.8, .2], '#361e58');
    for (const side of [-1, 1]) box(room, [side * (ROOM_HALF_WIDTH + 1.5) / 2, 2.9, 8], [ROOM_HALF_WIDTH - 1.5, 5.8, .2], '#361e58');
    const exitSign = sign(room, room, [0, 3.35, 7.85], [2.7, .7], textTexture(room, 'EXIT', '', '#2b7667')); exitSign.rotation.y = Math.PI;
    const outsideView = sign(room, room, [0, 1.55, 8.15], [3, 3.1], textTexture(room, 'BACK TO', 'THE FAIR', '#91b7e5')); outsideView.rotation.y = Math.PI;
    // The tent opens into a pinball arcade with converging ceiling stripes.
    for (let i = -7; i <= 7; i++) {
      box(room, [i, 5.83 - Math.abs(i) * .19, center], [1.04, .15, depth], i % 2 ? '#673e94' : '#fc586b').rotation.z = -Math.sign(i) * .19;
    }
    for (let z = 5; z > 9 - depth; z -= 3.2) {
      for (const side of [-1, 1]) {
        const x = side * 7.21;
        box(room, [x, 2.2, z], [.14, 4.4, .13], '#ff7196', true);
        drum(room, [x, 2.5, z - 1.6], [1.1, .13, 1.1], '#8a43a8').rotation.z = Math.PI / 2;
        drum(room, [x - side * .1, 2.5, z - 1.6], [.94, .12, .94], '#ffb437', true).rotation.z = Math.PI / 2;
        box(room, [side * 2.8, 4.98, z], [.08, .7, .08], '#2a173d');
        drum(room, [side * 2.8, 4.55, z], [.47, .24, .47], '#ffdc88', true);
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
    const warmLight = new THREE.PointLight('#ffd5a0', 16, 18, 2); warmLight.position.set(0, 3.6, 2); room.add(warmLight);
    roomData.displays.forEach(item => {
      const stand = group(room, [item.x, 0, item.z]);
      const shell = candy[item.number % 4];
      roundBox(stand, [0, .58, -.18], [1.96, 1.16, 1.3], shell, .15);
      roundBox(stand, [0, .55, .48], [1.6, .8, .1], '#30204b', .09);
      for (const x of [-.2, .2]) box(stand, [x, .7, .54], [.13, .29, .06], '#ffbc56', true);
      roundBox(stand, [0, 1.11, .36], [2.08, .17, 1.12], '#472967', .07);
      drum(stand, [-.56, 1.29, .75], [.045, .22, .045], '#c6b1e4');
      sphere(stand, [-.56, 1.41, .75], [.12, .12, .12], '#ff385a');
      for (let j = 0; j < 3; j++) drum(stand, [.16 + j * .25, 1.23, .68], [.103, .07, .103], candy[j], true);
      roundBox(stand, [0, 2.05, -.47], [2.12, 1.75, .7], shell, .14);
      box(stand, [0, 2.76, -.1], [1.8, .12, .1], '#ffdb76', true);
      const kit = roundBox(stand, [0, 1.98, -.18], [1.98, 1.3, .2], '#311748', .12);
      roundBox(stand, [0, 2, -.065], [1.79, 1.1, .045], '#221937', .055);
      const cover = sign(room, stand, [0, 2, -.035], [1.68, .99], textTexture(room, item.title, `${String(item.number).padStart(2, '0')}  ·  ${item.level || 'SELF-PACED'}`, '#221937'));
      kit.userData.itemId = item.id; cover.userData.itemId = item.id;
      item.cover = cover;
      targets.push(kit, cover);
    });
    // Only the monitor and its screen remain separate for item raycasting.
    batchStaticGeometry(room);
  }
  function updateCamera() { camera.rotation.set(pitch, yaw, 0, 'YXZ'); camera.updateMatrixWorld(); }
  function stop() { movement.clear(); keys.clear(); pointer = null; }
  function focus() { focused = true; canvas.focus({ preventScroll: true }); }
  function enter(shop, notify = true) {
    if (!shop.count) { onClosed(shop.id); return; }
    stop(); guide.cancel(); disposeGroup(room); targets.length = 0;
    inside = shop; returnShop = shop; outside.visible = false; scene.fog = null; sun.castShadow = false; buildInterior(shop);
    camera.position.set(0, EYE_HEIGHT, 4.8); yaw = 0; pitch = 0; nearby = null;
    if (notify) onEnter(shop.id);
    updateCamera(); publish(true); focus(); invalidate();
  }
  function leave(notify = true) {
    if (!inside) return;
    const shop = returnShop || inside; inside = null; disposeGroup(room); room = null; roomData = null; targets.length = 0;
    outside.visible = true; scene.fog = fog; sun.castShadow = !economical; renderer.shadowMap.needsUpdate = true; stop();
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
    const point = streetEntrance(street); camera.position.set(point.x, EYE_HEIGHT, point.z); yaw = point.yaw; pitch = 0;
    guide.reset(playerPosition());
    stream(true); updateCamera(); publish(true); focus(); invalidate();
  }
  function findNearby() {
    if (inside) {
      if (Math.hypot(camera.position.x, camera.position.z - 8) < 2.8 && Math.cos(yaw) < -.3) return { type: 'exit', id: 'exit', label: 'Back to the cloud', hint: 'Walk through the door or press E' };
      let best, min = 4.3;
      for (const item of roomData.displays) {
        const dx = item.x - camera.position.x, dz = item.z - camera.position.z, distance = Math.hypot(dx, dz);
        if (distance < min && (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / Math.max(.01, distance) > .05) { best = item; min = distance; }
      }
      return best ? { type: 'item', id: best.id, label: best.title, hint: 'Explore workshop · E or tap' } : null;
    }
    let best, min = 3.9;
    for (const shop of layout) {
      const local = shopLocalPosition(shop, camera.position.x, camera.position.z);
      const distance = Math.hypot(local.x, local.z - 4.65);
      if (local.z > 4 && distance < min) { best = shop; min = distance; }
    }
    if (best) return { type: best.count ? 'door' : 'closed', id: best.id, label: best.count ? `Enter ${best.name}` : `${best.name} is closed`, hint: best.count ? `${best.count} workshops · Walk through the door or press E` : 'No workshops in this catalog yet' };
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
  let display = null, zoom = 0;
  function viewComputer(id) {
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
  function render(now) {
    frame = 0; if (disposed || unavailable) return;
    const elapsed = Math.max(0, lastTime ? (now - lastTime) / 1000 : 1 / 60);
    const delta = Math.min(.25, elapsed); lastTime = now;
    if (inside && display) { renderComputer(delta); return; }
    // Keep walking speed stable on slower GPUs, with small collision-safe steps.
    // Keep a walking step below 8 cm so repeated contact with shutters stays stable.
    const steps = Math.max(1, Math.ceil(delta / .022)); let moving = false;
    for (let i = 0; i < steps; i++) moving = step(delta / steps) || moving;
    if (!economical && elapsed > .065) slowFrames++; else slowFrames = Math.max(0, slowFrames - 1);
    if (!economical && slowFrames >= 8) {
      economical = true; sun.castShadow = false; renderer.shadowMap.enabled = false;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, .85)); resize();
    }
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
  function resize() { if (!host.clientWidth || !host.clientHeight) return; renderer.setSize(host.clientWidth, host.clientHeight); camera.aspect = host.clientWidth / host.clientHeight; camera.updateProjectionMatrix(); invalidate(); }
  const observer = new ResizeObserver(resize); observer.observe(host);
  function keydown(event) {
    if (event.code === 'Escape') { stop(); if (document.pointerLockElement === canvas) document.exitPointerLock(); return; }
    if (paused || event.target instanceof HTMLElement && event.target.closest('input,select,textarea,button,a')) return;
    if (KEY_MOVES[event.code]) { event.preventDefault(); keys.add(event.code); invalidate(); }
    if (event.code === 'KeyE' && !event.repeat) { event.preventDefault(); interact(); }
  }
  function keyup(event) { keys.delete(event.code); }
  function look(dx, dy) { if (paused) return; yaw -= dx * .003; pitch = THREE.MathUtils.clamp(pitch - dy * .003, -1.15, 1.15); invalidate(); }
  function pointerDown(event) { if (paused) return; focus(); pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, dragged: false }; canvas.setPointerCapture(event.pointerId); }
  function pointerMove(event) {
    if (document.pointerLockElement === canvas) return;
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 5) pointer.dragged = true;
    look(dx, dy); pointer.x = event.clientX; pointer.y = event.clientY;
  }
  function pointerUp(event) {
    if (pointer && pointer.id === event.pointerId && !pointer.dragged && !paused) {
      const rect = canvas.getBoundingClientRect(); cursor.set((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1); raycaster.setFromCamera(cursor, camera);
      if (inside) { const hit = raycaster.intersectObjects(targets)[0]; if (hit && hit.distance <= 4.5) { stop(); onItem(inside.id, hit.object.userData.itemId); } }
      else if (guide.canTalk(playerPosition()) && raycaster.intersectObjects(guide.model.targets)[0]) callGuide();
    }
    pointer = null;
  }
  const mouseMove = event => { if (document.pointerLockElement === canvas) look(event.movementX, event.movementY); };
  const pointerLockChange = () => { if (document.pointerLockElement !== canvas) stop(); };
  const cancelPointer = () => { pointer = null; };
  const visibility = () => { if (document.hidden) { stop(); cancelAnimationFrame(frame); frame = 0; } else invalidate(); };
  const contextLost = event => { event.preventDefault(); delete host.dataset.computer; unavailable = true; stop(); cancelAnimationFrame(frame); frame = 0; onUnavailable(); };
  const blur = () => { focused = false; stop(); }, regainFocus = () => { focused = true; invalidate(); };
  const events = [[canvas, 'pointerdown', pointerDown], [canvas, 'pointermove', pointerMove], [canvas, 'pointerup', pointerUp], [canvas, 'pointercancel', cancelPointer], [canvas, 'webglcontextlost', contextLost], [window, 'keydown', keydown], [window, 'keyup', keyup], [window, 'blur', blur], [window, 'focus', regainFocus], [document, 'mousemove', mouseMove], [document, 'pointerlockchange', pointerLockChange], [document, 'visibilitychange', visibility]];
  events.forEach(([target, name, fn]) => target.addEventListener(name, fn));
  resize(); stream(true); updateCamera();
  const initial = shopsById.get(initialService);
  if (initial?.count) enter(initial, false); else if (initial) { visit(initial.id); queueMicrotask(() => { if (!disposed) onLeave(); }); }
  else if (initialCategory) visitStreet(initialCategory);
  queueMicrotask(() => { if (!disposed) publish(true); }); invalidate();
  function callGuide() { if (inside) leave(); stop(); guide.call(playerPosition()); publish(true); focus(); invalidate(); }
  return {
    focus, visit, visitStreet, leave, interact, callGuide, viewComputer,
    guideTo(id) { if (inside) leave(); stop(); guide.guideTo(id, playerPosition()); publish(true); focus(); invalidate(); },
    cancelGuide() { guide.cancel(); publish(true); invalidate(); },
    move(direction, pressed) { if (paused && pressed) return; if (pressed) movement.add(direction); else movement.delete(direction); invalidate(); },
    pause(value) { if (paused === value) return; paused = value; stop(); if (value && document.pointerLockElement === canvas) document.exitPointerLock(); invalidate(); },
    setService(id) { if ((inside?.id || '') === (id || '')) return; const shop = shopsById.get(id); if (shop?.count) enter(shop, false); else if (inside) leave(false); else if (shop) { visit(id); queueMicrotask(() => { if (!disposed) onLeave(); }); } },
    mouseLook() { focus(); try { const result = canvas.requestPointerLock?.(); result?.catch(() => {}); } catch { /* Drag-to-look remains available. */ } },
    home() { if (inside) leave(); stop(); camera.position.set(WORLD_START.x, EYE_HEIGHT, WORLD_START.z); yaw = WORLD_START.yaw; pitch = 0; guide.reset(playerPosition()); stream(true); publish(true); focus(); invalidate(); },
    dispose() { disposed = true; stop(); cancelAnimationFrame(frame); observer.disconnect(); if (document.pointerLockElement === canvas) document.exitPointerLock(); events.forEach(([target, name, fn]) => target.removeEventListener(name, fn)); guide.dispose(); for (const owner of detailed.values()) disposeGroup(owner); disposeGroup(room); disposeGroup(outside); geometry.dispose(); plane.dispose(); puff.dispose(); headShape.dispose(); cylinder.dispose(); for (const value of rounded.values()) value.dispose(); vertexMaterial.dispose(); glowMaterial.dispose(); for (const value of materials.values()) value.dispose(); sun.shadow.dispose(); distant.dispose(); distantHeads.dispose(); stripes.dispose(); scene.clear(); renderer.dispose(); renderer.forceContextLoss(); delete host.dataset.computer; canvas.remove(); },
  };
}
