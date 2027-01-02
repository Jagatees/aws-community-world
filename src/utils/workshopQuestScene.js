import * as THREE from 'three';

// A separate scene uses the world's renderer, resource cache and animation frame.
// Resize the lens around the HTML model area so the controls never cover the build.
export function createQuestScene(kit, canvas, invalidate, motion) {
  const { group, roundBox, drum, sphere, box, batchStaticGeometry, resource, disposeGroup, textTexture, sign } = kit;
  const scene = new THREE.Scene();
  const lens = new THREE.OrthographicCamera(-4, 4, 4, -4, .1, 80);
  lens.position.set(0, 4.45, 14); lens.lookAt(0, 0, 0);
  const navy = '#182644', cream = '#fff4d9', red = '#fa605c', brass = '#ffb748', sea = '#19b5aa';
  const stage = group(scene);
  const pedestal = group(stage, [0, -1.52, 0]);
  const spot = new THREE.DirectionalLight('#fff3d1', 3.2); spot.position.set(-3, 5, 6);
  const edge = new THREE.DirectionalLight('#c1faff', 3.5); edge.position.set(4, 2, -4);
  scene.add(spot, edge, new THREE.HemisphereLight('#f6f3ff', '#a4aee7', 1.9));
  const backdrop = resource(scene, new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { origin: { value: new THREE.Vector2() }, scale: { value: new THREE.Vector2() }, accent: { value: new THREE.Color() } },
    vertexShader: `varying vec2 screen;
      void main() { screen=uv; gl_Position=vec4(position.xy,1.,1.); }`,
    fragmentShader: `varying vec2 screen;
      uniform vec2 origin, scale;
      uniform vec3 accent;
      void main() {
        vec2 pos=(screen-origin)*scale;
        float r=length(pos);
        vec3 col=mix(vec3(.008,.014,.045),vec3(.025,.058,.129)+accent*.118,exp(-r*r*4.8));
        vec2 dotPos=fract(pos*24.)-.5;
        col+=.078*(1.-smoothstep(.017,.056,length(dotPos)))*smoothstep(.34,.84,r);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  }));
  const background = new THREE.Mesh(resource(scene, new THREE.PlaneGeometry(2, 2)), backdrop);
  background.frustumCulled = false; background.renderOrder = -1; scene.add(background);
  for (const [y, r, h, c] of [[-.07, 2.24, .21, navy], [.045, 2.26, .05, '#88fbe4'], [.15, 2.24, .19, '#42537c'], [.26, 2.16, .08, navy], [.316, 1.97, .052, '#546894']]) {
    const plate = new THREE.Mesh(resource(scene, new THREE.CylinderGeometry(r, r, h, 64)), kit.material(c, h === .05));
    plate.position.y = y; pedestal.add(plate);
  }
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24;
    box(pedestal, [2.045 * Math.sin(a), .31, 2.045 * Math.cos(a)], [.05, .025, .115], i % 4 ? '#8998ad' : cream, i % 4 === 0).rotation.y = a;
  }
  batchStaticGeometry(pedestal);
  const shade = new THREE.Mesh(resource(scene, new THREE.PlaneGeometry(4.15, 2.6)), resource(scene, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `varying vec2 vUv;
      void main() { vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec2 vUv;
      void main() {
        vec2 q=abs(vUv-.5)*2.;
        float d=length(max(q-vec2(.58,.37),0.));
        gl_FragColor=vec4(.03,.06,.15,.59*(1.-smoothstep(.05,.48,d)));
      }`,
  })));
  shade.rotation.x = -Math.PI / 2; shade.position.y = -1.17; stage.add(shade);

  function badge(parent, title, x, y, z, size = 1) {
    sign(parent, parent, [x, y, z], [size, size * .26], textTexture(parent, title, '', null, true));
  }
  function lensRing(parent, x, y, z, radius, depth, color, glow = false) {
    const circle = new THREE.Mesh(resource(parent, new THREE.CylinderGeometry(radius, radius, depth, 48)), kit.material(color, glow));
    circle.position.set(x, y, z); circle.rotation.x = Math.PI / 2; parent.add(circle);
  }
  function camera([body, storage, compute]) {
    roundBox(body, [0, .022, 0], [3.32, 1.283, 1.36], cream, .23);
    roundBox(body, [0, -.823, 0], [3.32, .71, 1.36], sea, .17);
    roundBox(body, [0, -.542, 0], [3.31, .11, 1.35], navy, .054);
    roundBox(body, [-.78, .72, 0], [1.16, .47, .92], navy, .13);
    roundBox(body, [-.78, .72, .41], [.91, .32, .18], '#93dce5', .08);
    for (let i = -2; i <= 2; i++) box(body, [-.78 + i * .15, .72, .515], [.04, .2, .04], cream, true);
    drum(body, [1.08, .7, .06], [.31, .15, .31], brass);
    drum(body, [1.08, .81, .06], [.25, .11, .25], red);
    for (const [radius, depth, color] of [[.88, .7, navy], [.79, .8, brass], [.704, .9, '#324c6d'], [.58, 1, navy], [.47, 1.1, '#27628a']]) {
      lensRing(body, -.12, -.19, depth, radius, .18, color);
    }
    lensRing(body, -.12, -.19, 1.19, .38, .04, '#134466');
    lensRing(body, -.12, -.19, 1.216, .25, .035, '#16223e');
    sphere(body, [-.27, -.046, 1.25], [.102, .102, .039], '#a7f6ff', true);
    sphere(body, [.042, -.328, 1.25], [.045, .045, .022], '#8edffe', true);
    lensRing(body, -1.15, .25, .72, .12, .1, red);
    roundBox(body, [.13, .65, -.47], [1.86, .18, .34], navy, .08);
    // The object card rises as the upload lands, then the lens lights up.
    roundBox(storage, [1.22, -.28, .74], [.47, .84, .16], navy, .06);
    for (let i = 0; i < 3; i++) box(storage, [1.22, -.49 + i * .21, .835], [.28, .08, .035], '#5ff9cd', true);
    for (let i = 0; i < 18; i++) {
      const a = i * Math.PI / 9;
      sphere(compute, [-.12 + .647 * Math.cos(a), -.19 + .647 * Math.sin(a), 1.032], [.039, .039, .028], '#83fff7', true);
    }
  }

  function printPhoto(result, { label }) {
    const photo = group(result, [.164, 1.52, -.46]); photo.rotation.z = -.045;
    roundBox(photo, [0, 0, 0], [1.57, 1.67, .11], cream, .046);
    box(photo, [0, .1, .062], [1.4, 1.21, .04], '#6294d6');
    for (const s of [-1, 1]) sphere(photo, [.36 * s, -.29, .096], [.36, .16, .035], '#f5ecf6');
    if (label === 'Balloon') {
      sphere(photo, [0, .258, .125], [.36, .4, .052], red);
      sphere(photo, [0, .258, .157], [.168, .39, .04], brass);
      box(photo, [0, -.215, .15], [.24, .16, .04], '#9e5529');
    } else if (label === 'Cloud') {
      for (const [x, y, r] of [[-.32, .12, .22], [.28, .15, .26], [-.06, .26, .34]]) sphere(photo, [x, y, .12], [r, r, .07], cream);
      roundBox(photo, [0, .06, .12], [.83, .33, .11], cream, .055);
    } else {
      const shape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const angle = Math.PI * i / 5, r = i % 2 ? .212 : .482;
        shape[i ? 'lineTo' : 'moveTo'](r * Math.sin(angle), r * Math.cos(angle));
      }
      const star = new THREE.Mesh(resource(result, new THREE.ShapeGeometry(shape)), kit.material(brass, true));
      star.position.set(0, .195, .18); photo.add(star);
    }
    roundBox(photo, [0, -.624, .089], [1.21, .234, .08], navy, .035);
    badge(photo, label.toUpperCase(), 0, -.624, .14, 1.07);
  }

  function ticketOffice([body, gateway, compute]) {
    roundBox(body, [0, -.13, 0], [2.95, 2.12, 1.62], red, .26);
    roundBox(body, [0, -.93, 0], [3.13, .5, 1.77], cream, .11);
    roundBox(body, [0, .04, .805], [2.51, 1.35, .16], '#822d44', .08);
    roundBox(body, [0, .04, .89], [2.25, 1.18, .1], navy, .048);
    for (let i = -4; i <= 4; i++) {
      const hue = i % 2 ? red : cream;
      roundBox(body, [i * .38, 1.12, .03], [.386, .16, 2.15], hue, .06).rotation.x = .21;
      roundBox(body, [i * .38, .86, 1.09], [.385, .34, .13], hue, .06);
    }
    roundBox(body, [0, 1.54, .14], [2.81, .71, .38], brass, .17);
    roundBox(body, [0, 1.54, .33], [2.69, .59, .12], navy, .055);
    badge(body, 'TICKETS', 0, 1.54, .403, 2.16);
    for (const x of [-1.245, 1.245]) for (let i = 0; i < 3; i++) sphere(gateway, [x, 1.38 + i * .16, .446], [.047, .047, .045], '#fff594', true);
    for (let i = -2; i <= 2; i++) {
      const y = .32 - .087 * Math.abs(i);
      roundBox(gateway, [i * .34, y, .966], [.21, .09, .055], '#8cf3d5', .02, true);
    }
    for (const x of [-.76, .76]) lensRing(compute, x, -.21, .97, .175, .1, '#f8be49', true);
    roundBox(compute, [0, -.23, .967], [1.05, .22, .09], '#41547a', .043);
    box(compute, [0, -.23, 1.025], [.9, .08, .02], '#101926');
  }

  function printTicket(result, { ticket: id, scan }) {
    const ticket = group(result, [0, -.51, 1.336]); ticket.rotation.x = .79;
    roundBox(ticket, [0, 0, 0], [.86, .053, .91], scan === 2 ? '#ffa68c' : '#ffe397', .026);
    for (let i = -3; i <= 3; i++) box(ticket, [i * .095, .032, .19], [.056, .013, .23], navy);
    for (const z of [-.18, -.09]) box(ticket, [0, .032, z], [.66, .013, .036], red);
    for (const x of [-.76, .76]) lensRing(result, x, -.21, 1.025, .13, .03, [brass, '#52eabb', red][scan], true);
    badge(result, [id, 'ADMIT ONE', 'USED'][scan], 0, .057, 1.014, 1.37);
  }

  function counter([body, store, catalog]) {
    for (const side of [-1, 1]) drum(body, [side * 1.18, -.69, -.12], [.155, 1.05, .155], brass);
    roundBox(body, [0, .41, 0], [3.85, 2.39, .8], '#8175e3', .32);
    roundBox(body, [0, .42, .39], [3.58, 2.1, .3], navy, .14);
    for (let i = 0; i < 4; i++) box(body, [0, -.243 + i * .42, .546], [2.97, .024, .022], '#405477');
    roundBox(body, [0, 1.7, 0], [2.3, .45, .47], '#354973', .19);
    badge(body, 'RIDE LOGS', 0, 1.69, .25, 1.72);
    for (let i = 0; i < 3; i++) {
      drum(store, [-1.32, -1.04 + i * .18, .8], [.354, .154, .354], i % 2 ? sea : '#86f4cd');
      roundBox(catalog, [1.26, -.993 + i * .16, .8], [.78, .134, .59], [brass, red, cream][i], .048);
    }
  }

  function chart(result, { counts }) {
    counts.forEach((n, i) => {
      const h = n / 88, x = i * .74 - 1.11;
      roundBox(result, [x, -.238 + h / 2, .66], [.46, h, .22], n === Math.max(...counts) ? brass : '#5deacb', .074);
      badge(result, String(n), x, h - .077, .759, .84);
    });
  }

  function updateResult(sample) {
    if (parts[3]) disposeGroup(parts[3]);
    parts[3] = group(device);
    const create = { camera: printPhoto, tickets: printTicket, stats: chart }[questId];
    create(parts[3], sample);
    batchStaticGeometry(parts[3]);
    currentSample = sample;
  }

  let device, parts, questId, currentSample, count = 0, elapsed = 0, angle = 0, animation = 0, area;
  const observer = new ResizeObserver(resize);
  function resize() {
    if (!area) return;
    const bounds = canvas.getBoundingClientRect(), zone = area.getBoundingClientRect();
    const size = Math.min(zone.height, zone.width);
    if (!size || !bounds.height) return;
    const scale = 5.4 / size;
    const x = zone.x - bounds.x + zone.width / 2, y = zone.y - bounds.y + zone.height / 2;
    lens.left = -x * scale; lens.right = (bounds.width - x) * scale;
    lens.top = y * scale; lens.bottom = (y - bounds.height) * scale;
    lens.updateProjectionMatrix();
    backdrop.uniforms.origin.value.set(x / bounds.width, 1 - y / bounds.height);
    backdrop.uniforms.scale.value.set(bounds.width / size, bounds.height / size);
    invalidate();
  }
  function setup(quest, progress, node, sample) {
    if (area !== node) { observer.disconnect(); area = node; observer.observe(node); }
    if (questId !== quest.id) {
      if (device) disposeGroup(device);
      questId = quest.id; angle = -.23;
      device = group(stage);
      parts = Array.from({ length: 3 }, () => group(device));
      const construct = { camera, tickets: ticketOffice, stats: counter }[questId];
      construct(parts);
      parts.forEach(batchStaticGeometry);
      currentSample = null;
      backdrop.uniforms.accent.value.set(quest.color);
    }
    if (progress === 3 && currentSample !== sample) updateResult(sample);
    count = progress;
    animation = motion.matches ? 1 : 0;
    resize(); invalidate();
  }
  const sparkle = new THREE.InstancedMesh(kit.geometry, kit.material('#fff3bd', true), 54);
  scene.add(sparkle);
  const matrix = new THREE.Object3D(), color = new THREE.Color();
  for (let i = 0; i < 54; i++) sparkle.setColorAt(i, color.set([red, brass, sea, cream][i % 4]));
  function render(renderer, delta) {
    animation = motion.matches ? 1 : Math.min(1, animation + delta * 1.18);
    elapsed += delta;
    stage.rotation.y = angle + (motion.matches ? 0 : .125 * Math.sin(elapsed * .91));
    const t = Math.min(animation * 1.9, 1);
    parts.forEach((part, i) => {
      part.visible = i <= count;
      part.position.y = i === count ? (1 - t) ** 3 * .63 : 0;
      part.scale.setScalar(i === count ? 1 + Math.sin(t * Math.PI) * .065 : 1);
    });
    sparkle.visible = count === 3 && animation < 1;
    if (sparkle.visible) {
      for (let i = 0; i < 54; i++) {
        const a = i * 2.4, r = 1.4 + animation * (1.35 + i % 3 * .28);
        matrix.position.set(Math.cos(a) * r, .2 + (6 + i % 5) * animation - 10 * animation ** 2, Math.sin(a) * r);
        matrix.rotation.set(i, a + animation * 5, i + animation * 9);
        matrix.scale.set(.064, .16, .035).multiplyScalar(1 - animation ** 4);
        matrix.updateMatrix(); sparkle.setMatrixAt(i, matrix.matrix);
      }
      sparkle.instanceMatrix.needsUpdate = true;
    }
    renderer.render(scene, lens);
    return !motion.matches;
  }
  return {
    setup, render, resize,
    rotate(delta) { angle += delta; invalidate(); },
    dispose() { observer.disconnect(); sparkle.dispose(); disposeGroup(scene); },
  };
}
