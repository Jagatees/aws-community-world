import { geoNaturalEarth1 } from 'd3-geo';
import { isValidCoordinate } from './mapCoordinates.js';

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 540;
export const MAX_ZOOM = 26;
const FOCUS_ZOOM = 2.2;
const PADDING = 28;
const sphere = { type: 'Sphere' };

export function buildProjection(zoom = 1) {
  const projection = geoNaturalEarth1().fitExtent(
    [[PADDING, PADDING], [MAP_WIDTH - PADDING, MAP_HEIGHT - PADDING]],
    sphere
  );
  return projection.scale(projection.scale() * zoom);
}

const world = buildProjection();
const clamp = (value, limit) => Math.min(limit, Math.max(-limit, value));

// Keep the center inside the curved edge of the projected world. At 1x the
// whole world is visible, so no previous pan or search offset can survive.
function boundedView(zoom, x, y) {
  const extent = Math.min(1, (zoom - 1) / (FOCUS_ZOOM - 1));
  const maxY = (MAP_HEIGHT / 2 - world([0, 90])[1]) * zoom * extent;
  y = clamp(y, maxY);
  const [, latitude] = world.invert([MAP_WIDTH / 2, MAP_HEIGHT / 2 - y / zoom]);
  const maxX = (world([180, latitude])[0] - MAP_WIDTH / 2) * zoom * extent;
  return { zoom, x: clamp(x, maxX), y };
}

export function initialView(target) {
  if (!isValidCoordinate(target)) return { zoom: 1, x: 0, y: 0 };
  const [x, y] = world([target.lng, target.lat]);
  return boundedView(FOCUS_ZOOM, (MAP_WIDTH / 2 - x) * FOCUS_ZOOM, (MAP_HEIGHT / 2 - y) * FOCUS_ZOOM);
}

export function changeView(view, nextZoom, from = { x: 0, y: 0 }, to = from) {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, nextZoom));
  const ratio = zoom / view.zoom;
  return boundedView(zoom, to.x + (view.x - from.x) * ratio, to.y + (view.y - from.y) * ratio);
}

export function focusMarker(view, marker) {
  if (!marker.isApproximate) {
    const zoom = marker.count > 1 && view.zoom < 4.5 ? 4.5 : Math.max(view.zoom, FOCUS_ZOOM);
    const [x, y] = world([marker.lng, marker.lat]);
    return boundedView(zoom, (MAP_WIDTH / 2 - x) * zoom, (MAP_HEIGHT / 2 - y) * zoom);
  }
  const points = marker.members.map(member => world([member.lng, member.lat]));
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const fit = Math.min(MAP_WIDTH * 0.72 / Math.max(1, maxX - minX), MAP_HEIGHT * 0.72 / Math.max(1, maxY - minY));
  const zoom = Math.min(MAX_ZOOM, Math.max(FOCUS_ZOOM, view.zoom * 1.35, fit));
  return boundedView(zoom, (MAP_WIDTH - minX - maxX) / 2 * zoom, (MAP_HEIGHT - minY - maxY) / 2 * zoom);
}
