import { useEffect, useRef } from 'react';
import { geoContains, geoPath, geoTransform } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/countries-110m.json';
import { getRepresentedMemberCount } from '../utils/memberCounts';
import { buildProjection, MAP_WIDTH, MAP_HEIGHT } from '../utils/flatMapCamera';
import './MapLayers.css';

export const countries = feature(atlas, atlas.objects.countries).features;

export function MapLayerControls({ layer, onChange }) {
  return (
    <div className="map-layers" data-map-control="true" role="group" aria-label="Map layers">
      {['Heatmap', 'Night'].map(name => (
        <button key={name} type="button" aria-pressed={layer === name}
          onClick={() => onChange(layer === name ? null : name)}>{name}</button>
      ))}
      {layer === 'Heatmap' && <span className="map-density">Low <i /> High</span>}
      {layer === 'Night' && <a href="/textures/credits.txt" target="_blank" rel="noreferrer">Solar System Scope</a>}
    </div>
  );
}

// Both flat projections have horizontal parallels. Project each latitude
// strip independently so the night raster follows the curved SVG world.
function paintNight(ctx, image, project, width, height, repeat) {
  ctx.fillStyle = '#040e1b';
  ctx.fillRect(0, 0, width, height);
  const rows = image.height;
  let top = project(0, 90).y;
  for (let row = 0; row < rows; row++) {
    const lat = 90 - (row + 1) * 180 / rows;
    const left = project(-180, lat);
    const right = project(180, lat);
    const span = right.x - left.x;
    if (left.y > 0 && top < height && span > 0) {
      const first = repeat ? Math.floor(-left.x / span) : 0;
      const last = repeat ? Math.ceil((width - right.x) / span) : 0;
      for (let copy = first; copy <= last; copy++) {
        ctx.drawImage(image, 0, row, image.width, 1, left.x + span * copy, top, span, left.y - top + 0.7);
      }
    }
    top = left.y;
  }
}

function paintDensity(ctx, points, project, width, height) {
  const radius = Math.max(16, Math.min(36, width / 42));
  for (const { lat, lng, members } of points) {
    const { x, y } = project(lng, lat);
    if (x < -radius || x > width + radius || y < -radius || y > height + radius) continue;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const intensity = Math.min(.95, .23 * Math.sqrt(getRepresentedMemberCount(members)));
    gradient.addColorStop(0, 'rgba(255,255,255,' + intensity + ')');
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const pixels = ctx.getImageData(0, 0, width, height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const v = data[i + 3] / 255;
    data[i] = 510 * (v - .22);
    data[i + 1] = 164 + 80 * Math.sin(v * 4.9);
    data[i + 2] = 420 * (.82 - v);
    data[i + 3] = Math.min(238, data[i + 3] * 3);
  }
  ctx.putImageData(pixels, 0, 0);
}

export function MapLayerCanvas({ map, pan, locations, layer }) {
  const ref = useRef(null);
  const night = useRef(null);
  useEffect(() => {
    if (!layer || (!pan && !map)) return;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: layer === 'Heatmap' });
    const projection = pan && buildProjection(pan.zoom);
    const project = (lng, lat) => {
      if (map) return map.project([lng, lat]);
      const [x, y] = projection([lng, lat]);
      return { x: x + pan.x, y: y + pan.y };
    };
    let frame;
    function paint() {
      frame = null;
      const width = map ? canvas.clientWidth : MAP_WIDTH;
      const height = map ? canvas.clientHeight : MAP_HEIGHT;
      if (!width || !height) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      if (layer === 'Heatmap') paintDensity(ctx, locations, project, width, height);
      else if (night.current?.naturalWidth) paintNight(ctx, night.current, project, width, height, !!map);
    }
    const schedule = () => { frame ??= requestAnimationFrame(paint); };
    if (layer === 'Night') {
      if (!night.current) {
        night.current = new Image();
        night.current.src = '/textures/earth-night.jpg';
      }
      night.current.onload = schedule;
    }
    schedule();
    map?.on('move', schedule);
    map?.on('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      if (night.current) night.current.onload = null;
      map?.off('move', schedule);
      map?.off('resize', schedule);
    };
  }, [map, pan, locations, layer]);
  return layer && <canvas ref={ref} data-layer={layer} className="map-layer-canvas" aria-hidden="true" />;
}

export function MapboxBorders({ map }) {
  const path = useRef(null);
  useEffect(() => {
    if (!map) return;
    const outline = path.current;
    let selected;
    const clear = () => { selected = null; outline.removeAttribute('d'); };
    const trace = event => {
      if (map.isMoving()) return;
      const { lng, lat } = event.lngLat.wrap();
      const point = [lng, lat];
      if (selected && geoContains(selected, point)) return;
      clear();
      selected = countries.find(country => geoContains(country, point));
      if (!selected) return;
      // Keep each ring continuous at the date line, including in a repeated world.
      let previousLongitude;
      const projection = geoTransform({
        lineStart() {
          previousLongitude = event.lngLat.lng;
          this.stream.lineStart();
        },
        point(x, y) {
          previousLongitude = x + 360 * Math.round((previousLongitude - x) / 360);
          const p = map.project([previousLongitude, y]);
          this.stream.point(p.x, p.y);
        },
      });
      outline.setAttribute('d', geoPath(projection)(selected));
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        outline.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 650 });
      }
    };
    map.on('mousemove', trace);
    map.on('mouseout', clear);
    map.on('movestart', clear);
    map.on('resize', clear);
    return () => {
      map.off('mousemove', trace);
      map.off('mouseout', clear);
      map.off('movestart', clear);
      map.off('resize', clear);
    };
  }, [map]);
  return <svg className="map-layer-canvas" aria-hidden="true"><path ref={path} pathLength="1" className="map-outline" /></svg>;
}
