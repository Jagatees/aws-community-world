// Fireworks sit over the 3D skyline. Share small, pre-lit sprites between
// launches and stop requesting frames when the last trail has burned out.
const TAU = 2 * Math.PI;
const themes = [['#fff59a', '#ffa03c'], ['#ff93be', '#ff607e'], ['#75faee', '#70b8ff']];
function sprite(color) {
  const image = document.createElement('canvas');
  image.width = image.height = 40;
  const ctx = image.getContext('2d');
  const gradient = ctx.createRadialGradient(20, 20, 0, 20, 20, 20);
  gradient.addColorStop(0, 'white'); gradient.addColorStop(.13, color);
  gradient.addColorStop(.33, color + '67'); gradient.addColorStop(1, color + '00');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 40, 40);
  return image;
}

function sparks(kind) {
  const palette = themes[kind].map(sprite);
  return Array.from({ length: 204 }, (_, i) => {
    const a = i < 132 ? TAU * i / 132 : i * 2.4, sin = Math.sin(a), cos = Math.cos(a);
    let x, y, z = Math.random() * .1;
    if (i >= 132) {
      // Shell around the central pattern. Project its depth as the sparks fly out.
      const r = .73 + .72 * Math.random();
      z = 2 * Math.random() - 1;
      x = r * Math.sqrt(1 - z * z) * sin; y = r * Math.sqrt(1 - z * z) * cos;
    } else if (kind === 0) {
      const t = i * 10 / 132, n = Math.floor(t), mix = t - n;
      const from = n % 2 ? .47 : 1, to = n % 2 ? 1 : .47;
      x = (1 - mix) * from * Math.sin(n * TAU / 10) + mix * to * Math.sin((n + 1) * TAU / 10);
      y = (1 - mix) * from * Math.cos(n * TAU / 10) + mix * to * Math.cos((n + 1) * TAU / 10);
    } else if (kind === 1) {
      x = sin ** 3;
      y = (13 * cos - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2) / 16;
    } else {
      const ring = i % 2 ? .36 : 1;
      x = sin * .9 - cos * ring * .35; y = sin * .35 + cos * ring * .9;
    }
    return { x, y, z, shine: palette[i % 2], shell: i >= 132, duration: 1.8 + Math.random() * 1.2 };
  });
}

export function createFireworks(canvas) {
  const ctx = canvas.getContext('2d');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const patterns = themes.map((_, i) => sparks(i));
  let width, height, frame = 0, launches = [];
  function paint(now) {
    frame = 0;
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    const unit = Math.min(width, height), point = Math.max(unit * .017, 8);
    for (const shoot of launches) {
      const age = motion.matches ? .98 : (now - shoot.at) / 1000;
      if (age < 0) continue;
      const x = shoot.x * width, y = shoot.y * height, radius = shoot.radius * unit;
      if (age < .45) {
        for (let i = 0; i < 19; i++) {
          const t = Math.max(0, (age - .009 * i) / .45);
          ctx.globalAlpha = (1 - i / 19) * .9;
          ctx.drawImage(shoot.pattern[0].shine, x - point / 2, y + (.76 * height - y) * (1 - t) ** 1.45, point, point);
        }
        continue;
      }
      for (const part of shoot.pattern) {
        const t = age - .45;
        if (t > part.duration) continue;
        const depth = 1 / (1 - part.z * .22);
        const intensity = 1 - (t / part.duration) ** 1.35;
        const size = point * depth * (part.shell ? .74 : 1.24);
        for (let trail = 0; trail < (motion.matches ? 1 : 4); trail++) {
          const dt = Math.max(0, t - .032 * trail);
          const spread = radius * (1 - Math.exp(-dt * 4.1)) * depth;
          const gravity = radius * .16 * dt * dt;
          ctx.globalAlpha = intensity * (part.shell ? .65 : 1) * (1 - trail / 4);
          ctx.drawImage(part.shine, x + part.x * spread - size / 2, y - part.y * spread + gravity - size / 2, size, size);
        }
      }
    }
    if (motion.matches) return;
    launches = launches.filter(shoot => now - shoot.at < 3500);
    if (launches.length && !document.hidden) frame = requestAnimationFrame(paint);
  }
  function draw() { if (!frame) frame = requestAnimationFrame(paint); }
  function launch(kind, x, y, delay = 0, radius = .16) {
    launches.push({ pattern: patterns[kind], at: performance.now() + delay, x, y, radius });
    if (launches.length > (motion.matches ? 3 : 6)) launches.shift();
    draw();
  }
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = width * ratio; canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }
  function opening() {
    launches = [];
    launch(0, .5, .34, 160, .17);
    launch(1, .208, .445, 0, .128);
    launch(2, .8, .41, 330, .144);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  motion.addEventListener('change', opening);
  resize(); opening();
  return {
    launch,
    dispose() { cancelAnimationFrame(frame); observer.disconnect(); motion.removeEventListener('change', opening); },
  };
}
