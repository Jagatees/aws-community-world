const smooth = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function mixRgb(from, to, amount) {
  return from.map((channel, i) => channel + (to[i] - channel) * amount);
}

// Warm markers keep a cool backdrop. Blue and green categories tint the rim directly.
export function minimalTint(rgb) {
  return mixRgb(rgb, [0.16, 0.84, 1], Math.max(0, rgb[0] - rgb[2]));
}

// Keep the displayed colour as the starting point for rapid category changes.
export function createMinimalEffects() {
  let entranceStart;
  let target;
  let from;
  let displayed;
  let changedAt;

  return (now, rgb, reduced, interrupted) => {
    entranceStart ??= now;
    if (target !== rgb) {
      from = displayed ?? rgb;
      target = rgb;
      changedAt = now;
    }
    if (reduced || interrupted) entranceStart = -Infinity;
    if (reduced) from = target;
    const blend = from === target ? 1 : smooth((now - changedAt) / 780);
    displayed = blend === 1 ? target : mixRgb(from, target, blend);
    const wave = smooth((now - entranceStart) / 1850);
    return { wave, rgb: displayed, animating: wave < 1 || blend < 1 };
  };
}

// The marker canvas and COBE use the same drawing-buffer coordinates.
export function drawMinimalLight(context, state, wave, rgb) {
  const { width, height, scale, phi, dark } = state;
  const radius = height * scale * 0.4;
  const entering = wave < 1;
  const center = width / 2 + radius * (entering
    ? (wave - 0.5) * 2.7
    : Math.sin(phi * 7 - 0.65) * 1.22);
  const spread = radius * (entering ? 0.18 : 0.53);
  const tint = entering ? [65, 222, 255] : minimalTint(rgb).map(v => v * 255);
  const opacity = (entering ? 0.62 : 0.21) * (dark ? 1 : 0.58);
  const gradient = context.createLinearGradient(center - spread, height / 2,
    center + spread, height / 2 + (entering ? 0 : radius * 0.38));
  gradient.addColorStop(0, 'transparent');
  gradient.addColorStop(0.5, 'rgba(' + tint.join(',') + ',' + opacity + ')');
  gradient.addColorStop(1, 'transparent');
  context.save();
  context.beginPath();
  context.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
  context.fillStyle = gradient;
  context.fill();
  context.restore();
}
