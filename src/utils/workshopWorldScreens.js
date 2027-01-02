import * as THREE from 'three';
import { LEVEL_COLORS } from './workshopPlay.js';

// The cabinet is also the index. A player can read level, time and sandbox
// without opening the workshop or having to tell the colour bands apart.
export function createCabinetFace(owner, item, resource) {
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const texture = resource(owner, new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const accent = LEVEL_COLORS[item.level] || '#bec9e4';
  let last;
  function paint({ saved, completed, match, active }) {
    const key = [saved, completed, match, active].join('/');
    if (last === key) return;
    last = key;
    const gradient = ctx.createLinearGradient(0, 0, 570, 380);
    gradient.addColorStop(0, '#263858'); gradient.addColorStop(1, '#111b32');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 640, 384);
    ctx.fillStyle = accent; ctx.fillRect(0, 0, 640, 76);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = '#122338'; ctx.font = '800 44px "Segoe UI", sans-serif';
    ctx.fillText(item.level ? 'LEVEL ' + item.level : 'WORKSHOP', 26, 37);
    ctx.textAlign = 'right'; ctx.font = '700 42px "Segoe UI", sans-serif';
    ctx.fillText(item.durationHours > 0 ? item.durationHours + ' HR' : '', 615, 37);
    let lines;
    for (let font = 50; font >= 32; font -= 3) {
      ctx.font = '700 ' + font + 'px "Segoe UI", sans-serif';
      let line = ''; lines = [];
      for (const word of item.title.split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > 582) { lines.push(line); line = word; }
        else line = next;
      }
      if (line) lines.push(line);
      if (lines.length <= 4 && font * 1.14 * lines.length < 225) break;
    }
    ctx.textAlign = 'center'; ctx.fillStyle = '#fffdf5';
    const visible = lines.slice(0, 5);
    const step = Math.min(56, 220 / visible.length);
    visible.forEach((line, i) => ctx.fillText(line + (i === 4 && lines.length > 5 ? '…' : ''), 320, 195 + (i - (visible.length - 1) / 2) * step, 588));
    ctx.fillStyle = '#10203a'; ctx.fillRect(0, 312, 640, 72);
    ctx.fillStyle = accent; ctx.font = '700 33px "Segoe UI", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('#' + String(item.number).padStart(2, '0'), 24, 347);
    const label = completed ? '✓  DONE' : saved ? '★  SAVED' : active ? '▶  PREVIEW' : item.number === 1 ? 'START HERE' : '';
    ctx.fillText(label, 121, 347, 215);
    ctx.textAlign = 'right'; ctx.fillStyle = '#b0ffe0';
    if (item.sandboxAvailable) ctx.fillText('SANDBOX', 614, 347);
    if (!match) { ctx.fillStyle = '#10182db8'; ctx.fillRect(0, 0, 640, 384); }
    if (active) { ctx.lineWidth = 18; ctx.strokeStyle = '#fff8c7'; ctx.strokeRect(0, 0, 640, 384); }
    texture.needsUpdate = true;
  }
  return { texture, paint };
}

export function createPrize({ group, drum, sphere, box, roundBox, batchStaticGeometry, resource, sign, textTexture, halo }, parent) {
  const prize = group(parent);
  prize.userData.dynamic = true;
  const disc = group(prize, [0, .18, 0]); disc.rotation.z = -.12;
  for (const [radius, z, color] of [[.62, 0, '#d77b1b'], [.58, .065, '#ffda68'], [.5, .1, '#f39c1d'], [.45, .12, '#ffb432']]) {
    drum(disc, [0, 0, z], [radius, .13, radius], color).rotation.x = Math.PI / 2;
  }
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5, r = i % 2 ? .201 : .374;
    shape[i ? 'lineTo' : 'moveTo'](r * Math.sin(a), r * Math.cos(a));
  }
  shape.closePath();
  const star = new THREE.Mesh(resource(prize, new THREE.ExtrudeGeometry(shape, {
    depth: .06, bevelSize: .024, bevelThickness: .025, bevelSegments: 3,
  })), resource(prize, new THREE.MeshStandardMaterial({ color: '#fff8a1', emissive: '#ffe689', emissiveIntensity: .5 })));
  star.position.z = .19; disc.add(star);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    sphere(disc, [.544 * Math.cos(a), .544 * Math.sin(a), .142], [.025, .025, .022], '#fffdd7', true);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      roundBox(disc, [s * (.68 + .03 * i), -.17 + i * .16, -.02], [.34 + .12 * i, .15, .13], i === 0 ? '#fda44e' : '#ffebad', .07).rotation.z = s * .21;
    }
    for (const angle of [0, Math.PI / 2]) box(disc, [s * .68, .51, .14], [.032, .19, .04], '#fff3a9', true).rotation.z = angle;
    halo(disc, [s * .68, .51, .15], .65, '#ffdc71', .64);
  }
  roundBox(prize, [0, -.63, .08], [1.94, .49, .18], '#ffc044', .09);
  roundBox(prize, [0, -.63, .16], [1.87, .43, .09], '#182440', .04);
  sign(prize, prize, [0, -.63, .21], [1.75, .49], textTexture(prize, 'PLAY A QUEST', '', null, true));
  batchStaticGeometry(prize);
  return { prize, targets: [star, ...prize.children.filter(child => child.isMesh)] };
}
