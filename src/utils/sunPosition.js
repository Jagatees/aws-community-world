// Approximate subsolar point from the UTC day and hour, including the equation of time.
export function sunPosition(date) {
  const day = (date.getTime() - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000;
  const phase = 2 * Math.PI * (day - 0.5) / 365.2425;
  const declination = 0.006918 - 0.399912 * Math.cos(phase) + 0.070257 * Math.sin(phase)
    - 0.006758 * Math.cos(2 * phase) + 0.000907 * Math.sin(2 * phase)
    - 0.002697 * Math.cos(3 * phase) + 0.00148 * Math.sin(3 * phase);
  const minutes = 229.18 * (0.000075 + 0.001868 * Math.cos(phase) - 0.032077 * Math.sin(phase)
    - 0.014615 * Math.cos(2 * phase) - 0.040849 * Math.sin(2 * phase));
  const longitude = Math.PI * (1 - 2 * (day % 1) - minutes / 720);
  return [Math.cos(declination) * Math.sin(longitude), Math.sin(declination),
    Math.cos(declination) * Math.cos(longitude)];
}
