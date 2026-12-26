import { createRequire } from 'node:module';
import { geoContains, geoDistance } from 'd3-geo';
import { feature } from 'topojson-client';
import { getCountryCode } from '../src/utils/countryFlags.js';
import { hasMappedLocation } from '../src/utils/mapCoordinates.js';

export function normalizedGeocodeLocation(location) {
  const parts = String(location || '').split(',').map(part => part.trim()).filter(Boolean);
  return parts.length > 1 && parts.every(part => part.toLowerCase() === parts[0].toLowerCase())
    ? parts[0]
    : String(location || '').trim();
}

export function canReuseCoordinates(current, previous) {
  if (!hasMappedLocation(previous)) return false;
  const next = normalizedGeocodeLocation(current.location).toLowerCase();
  const old = normalizedGeocodeLocation(previous.location).toLowerCase();
  if (!next || next === old) return true;
  // A country-only value can retain previously known city precision.
  return !next.includes(',') && next === old.split(',').at(-1).trim();
}

const coordinateKey = point => `${point.lat}:${point.lng}`;
const countryName = location => location.split(',').at(-1).trim();

// Older imports sometimes reused one point across unrelated cities. Only
// replace these with a confirmed city match, preserving nearby campus pins.
function sharedPositions(records) {
  const positions = new Map();
  const shared = new Set();
  for (const record of records) {
    if (!hasMappedLocation(record)) continue;
    const key = coordinateKey(record);
    const location = normalizedGeocodeLocation(record.location).toLowerCase();
    if (positions.has(key) && positions.get(key) !== location) shared.add(key);
    else positions.set(key, location);
  }
  return shared;
}

let boundaries;

// Run only during directory refresh, never ship the high-resolution atlas
// to the globe. Never snap arbitrary city pins to the cache just because
// they fall outside a polygon along the coast.
export function createCoordinateLookup(cache, records = []) {
  const shared = sharedPositions(records);
  const byPoint = new Map();
  for (const [label, point] of Object.entries(cache)) {
    const code = getCountryCode(countryName(label));
    if (!code || !hasMappedLocation(point)) continue;
    const key = coordinateKey(point);
    if (!byPoint.has(key)) byPoint.set(key, new Set());
    byPoint.get(key).add(code);
  }
  return record => {
    const location = normalizedGeocodeLocation(record.location).toLowerCase();
    const exact = cache[location];
    if (!hasMappedLocation(record)) return hasMappedLocation(exact) ? exact : null;
    const key = coordinateKey(record);
    const codes = byPoint.get(key);
    const country = countryName(location);
    const code = getCountryCode(country);
    if (!code) return record;
    const center = cache[country];
    const isCountryCenter = location !== country && hasMappedLocation(center) && key === coordinateKey(center);
    // After replacing a homonym in the cache, its original coordinates
    // may no longer occur in the reverse lookup.
    const retired = hasMappedLocation(exact?.supersedes) && key === coordinateKey(exact.supersedes);
    const staleCity = location !== country && !codes && shared.has(key)
      && exact?.geonameId && hasMappedLocation(exact)
      && geoDistance([record.lng, record.lat], [exact.lng, exact.lat]) * 6371 > 50;
    if (!isCountryCenter && !staleCity && !retired && (!codes || codes.has(code))) return record;
    const target = hasMappedLocation(exact) ? exact : center;
    if (!hasMappedLocation(target) || coordinateKey(target) === key) return record;

    if (!boundaries) {
      const atlas = createRequire(import.meta.url)('world-atlas/countries-10m.json');
      const shapes = feature(atlas, atlas.objects.countries).features;
      boundaries = new Map(shapes.map(shape => [getCountryCode(shape.properties.name), shape]));
    }
    const shape = boundaries.get(code);
    return shape && (isCountryCenter || staleCity || !geoContains(shape, [record.lng, record.lat])) && geoContains(shape, [target.lng, target.lat])
      ? target : record;
  };
}
