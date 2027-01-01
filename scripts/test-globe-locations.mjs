import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { sunPosition } from '../src/utils/sunPosition.js';
import { buildProjection, changeView, focusMarker, initialView, MAP_HEIGHT, MAP_WIDTH, MAX_ZOOM } from '../src/utils/flatMapCamera.js';
import { buildEarthClusterLevels, buildMinimalClusterLevels } from '../src/utils/globeClusters.js';
import { builderLocationKey, clusterMembersByCoordinates, getLocationCenter, hasMappedLocation, isValidCoordinate } from '../src/utils/mapCoordinates.js';
import { getRepresentedMemberCount } from '../src/utils/memberCounts.js';
import { getPortraitGroupMembers } from '../src/utils/portraitGroupMarker.js';
import { markerSelection } from '../src/utils/markerSelection.js';
import { clusterScreenLocations } from '../src/utils/screenMapClusters.js';
import { canReuseCoordinates, createCoordinateLookup } from './community-coordinates.mjs';
import { HOME_COMMUNITY_MARKERS } from '../src/data/home-community-markers.js';

test('invalid positions cannot turn into markers or camera targets', () => {
  const invalid = [null, {}, { lat: 1 }, { lat: '3', lng: 1 }, { lat: null, lng: 1 },
    { lat: 90.1, lng: 20 }, { lat: -91, lng: 0 }, { lat: 0, lng: 181 }, { lat: 0, lng: -181 },
    { lat: NaN, lng: 1 }, { lat: 1, lng: Infinity, forceSeparateMarker: true }];
  assert.ok(invalid.every(value => !isValidCoordinate(value)));
  assert.deepEqual(clusterMembersByCoordinates(invalid), []);
  assert.equal(getLocationCenter(invalid), null);
  for (const value of [{ lat: 0, lng: -180 }, { lat: -90, lng: 0 }, { lat: 90, lng: 180 }]) {
    assert.ok(hasMappedLocation(value));
  }
  assert.equal(hasMappedLocation({ lat: 0, lng: 0 }), false, 'the directory uses 0,0 for missing positions');
  assert.equal(isValidCoordinate({ lat: 0, lng: 0 }), true, 'a camera can be positioned at 0,0');
});

test('a selection spanning the date line stays near the Pacific', () => {
  const center = getLocationCenter([{ lat: 8, lng: 179 }, { lat: 4, lng: -179 }, { lat: 0, lng: 0 }]);
  assert.equal(center.lat, 6);
  assert.equal(Math.abs(center.lng), 180);
});

test('featured home pins use distinct locations and match their directory records', async () => {
  assert.equal(clusterMembersByCoordinates(HOME_COMMUNITY_MARKERS).length, HOME_COMMUNITY_MARKERS.length);
  for (const category of new Set(HOME_COMMUNITY_MARKERS.map(member => member.category))) {
    const records = JSON.parse(await readFile(new URL(`../src/data/${category}.json`, import.meta.url), 'utf8'));
    for (const member of HOME_COMMUNITY_MARKERS.filter(entry => entry.category === category)) {
      assert.ok(records.some(record => record.lat === member.lat && record.lng === member.lng), member.name);
    }
  }
});

test('directory refresh retries missing coordinates and preserves city precision and aliases', () => {
  const india = { lat: 22.3511148, lng: 78.6677428 };
  const singapore = { lat: 1.357107, lng: 103.8194992 };
  const city = { lat: 19.076, lng: 72.8777, location: 'Mumbai, India' };
  const lookup = createCoordinateLookup({
    india, singapore, 'mumbai, india': city, 'singapore, singapore': singapore,
    'boston, united states': { lat: 42.36, lng: -71.06 },
    usa: { lat: 39.8, lng: -98.6 },
  });
  assert.ok(canReuseCoordinates({ location: 'India' }, city));
  assert.equal(canReuseCoordinates({ location: 'Singapore' }, city), false);
  assert.equal(canReuseCoordinates(city, { ...city, lat: 0, lng: 0 }), false);
  assert.equal(canReuseCoordinates(city, { ...city, lng: 190 }), false);
  assert.deepEqual(lookup({ location: 'Singapore, Singapore', ...india }), singapore);
  assert.deepEqual(lookup({ location: 'India', lat: 0, lng: 0 }), india);
  assert.deepEqual(lookup({ location: 'Mumbai, India', ...india }), city);
  const neighborhood = { location: 'Mumbai, India', lat: 19.07, lng: 72.89 };
  assert.equal(lookup(neighborhood), neighborhood);
  assert.equal(lookup({ location: 'Unknown', lat: 0, lng: 0 }), null);
  const precise = { ...city, location: 'India' };
  assert.equal(lookup(precise), precise);
  const alias = { location: 'USA', lat: 42.36, lng: -71.06 };
  assert.equal(lookup(alias), alias);
  const unlabeled = { location: '', ...india };
  assert.equal(lookup(unlabeled), unlabeled);
  const unrecognized = { location: 'India', lat: 21, lng: 80 };
  assert.equal(lookup(unrecognized), unrecognized);
  // A bad cache entry cannot move a point to a second unrelated country.
  const wrong = { location: 'Singapore', ...india };
  assert.equal(createCoordinateLookup({ india, singapore: { lat: 39.8, lng: -98.6 } })(wrong), wrong);
});

test('verified cities replace shared fallback points while keeping precise campus locations', () => {
  const fallback = { lat: 19.73892300179776, lng: 77.45938785640445 };
  const city = { lat: 9.58692, lng: 76.52132, geonameId: 1265911 };
  const first = { location: 'Kottayam, India', ...fallback };
  const second = { location: 'Chennai, India', ...fallback };
  const campus = { location: first.location, lat: 9.589, lng: 76.53 };
  const cache = { 'kottayam, india': city };
  assert.equal(createCoordinateLookup(cache, [first])(first), first);
  const lookup = createCoordinateLookup(cache, [first, second, campus]);
  assert.equal(lookup(first), city);
  assert.equal(lookup(second), second);
  assert.equal(lookup(campus), campus);
  const georgia = { location: 'Georgia', lat: 32.3293809, lng: -83.1137366 };
  const corrected = { lat: 42.17334, lng: 43.52391, supersedes: georgia };
  assert.equal(createCoordinateLookup({ georgia: corrected })(georgia), corrected);
});

test('mapped directories agree with unambiguous cached locations', async () => {
  const cache = JSON.parse(await readFile(new URL('./.geo-cache.json', import.meta.url), 'utf8'));
  for (const category of ['community-builders', 'heroes', 'cloud-clubs', 'user-groups']) {
    const records = JSON.parse(await readFile(new URL(`../src/data/${category}.json`, import.meta.url), 'utf8'));
    const lookup = createCoordinateLookup(cache, records);
    for (const member of records) {
      const point = lookup(member);
      if (point) assert.deepEqual([member.lat, member.lng], [point.lat, point.lng], `${category}: ${member.location}`);
    }
  }
});

test('every Builder summary opens its own profiles and all renderers conserve counts', async () => {
  const load = async name => JSON.parse(await readFile(new URL(`../src/data/community-builders${name}.json`, import.meta.url), 'utf8'));
  const [members, summaries, meta] = await Promise.all(['', '-clusters', '-meta'].map(load));
  const mapped = members.filter(hasMappedLocation);
  assert.equal(new Set(summaries.map(summary => summary.id)).size, summaries.length);
  assert.equal(members.length, meta.total);
  assert.equal(mapped.length, meta.mappedTotal);
  const counts = new Map();
  for (const member of mapped) {
    const key = builderLocationKey(member);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const summary of summaries) {
    const key = builderLocationKey(summary);
    assert.equal(counts.get(key), summary.builderCount, key);
    counts.delete(key);
  }
  assert.equal(counts.size, 0, 'every mapped profile belongs to exactly one summary');
  const locations = clusterMembersByCoordinates(summaries);
  const earth = buildEarthClusterLevels(summaries);
  const minimal = buildMinimalClusterLevels(summaries);
  for (const levels of [earth, minimal]) {
    assert.ok(levels[0].length < locations.length, 'dense overview should group summaries');
    assert.equal(levels.at(-1).length, locations.length);
  }
  const screen = [48, 18, 0].map(radius => clusterScreenLocations(locations, buildProjection(), radius));
  for (const level of [...earth, ...minimal, ...screen]) {
    const records = level.flatMap(cluster => cluster.members);
    assert.equal(records.length, summaries.length);
    assert.equal(new Set(records).size, summaries.length);
    assert.equal(getRepresentedMemberCount(records), mapped.length);
  }
});

test('multiple summary rows at one point preview real people', () => {
  const members = ['Amina', 'Sam'].map((name, id) => ({
    id, name: 'Summary', builderCount: 10, clusterOnly: true, ledBy: [{ name, imageUrl: `/${id}.jpg` }],
  }));
  assert.deepEqual(getPortraitGroupMembers({ members }).map(m => m.name), ['Amina', 'Sam']);
});

test('overlapping pins offer all hit locations without mixing summaries, separate markers or outgoing pins', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => ({ id, category: 'cloud-clubs' }));
  const primary = { members: [a] };
  const other = { members: [b, c] };
  assert.equal(markerSelection(primary), a);
  assert.deepEqual(markerSelection(primary, [primary, other, other]), [a, b, c]);
  assert.deepEqual(markerSelection(other, [primary, { members: [d], exiting: true }]), [b, c, a]);
  for (const hit of [
    { members: [b], isApproximate: true }, { members: [c], forceSeparateMarker: true },
    { members: [{ ...d, clusterOnly: true }] }, { members: [{ ...b, category: 'heroes' }] },
  ]) {
    assert.equal(markerSelection(primary, [hit]), a);
    assert.equal(markerSelection(hit, [primary]), hit.members[0]);
  }
});

test('dense country searches expand from areas to the original cities', () => {
  const cities = Array.from({ length: 40 }, (_, i) => ({ lat: 35 + i / 50, lng: 137 + i / 25, id: i }));
  for (const levels of [buildEarthClusterLevels(cities), buildMinimalClusterLevels(cities)]) {
    assert.equal(levels[0].length, 1);
    assert.deepEqual(levels[0][0].members, cities);
    assert.equal(levels.at(-1).length, cities.length);
  }
});

test('backup map centers extreme targets and zooming out cannot strand the camera', () => {
  for (const lat of [-90, -60, 0, 60, 90]) {
    for (const lng of [-180, -120, 0, 120, 180]) {
      const target = { lat, lng };
      for (const view of [initialView(target), focusMarker(initialView(), { ...target, count: 2 })]) {
        const [x, y] = buildProjection(view.zoom)([lng, lat]);
        assert.ok(Math.abs(x + view.x - MAP_WIDTH / 2) < 0.01);
        assert.ok(Math.abs(y + view.y - MAP_HEIGHT / 2) < 0.01);
        const zoomed = changeView(view, 100);
        assert.equal(zoomed.zoom, MAX_ZOOM);
        const dragged = changeView(zoomed, zoomed.zoom, { x: 0, y: 0 }, { x: 1e6, y: -1e6 });
        assert.ok(Number.isFinite(dragged.x) && Number.isFinite(dragged.y));
        const reset = changeView(dragged, 0);
        assert.equal(reset.zoom, 1);
        assert.ok(!reset.x && !reset.y);
      }
    }
  }
});

test('pinch keeps the location under the fingers while their midpoint moves', () => {
  const from = { x: 45, y: -12 };
  const to = { x: 20, y: 10 };
  const view = changeView(initialView(), 3, from, to);
  assert.equal(from.x * view.zoom + view.x, to.x);
  assert.equal(from.y * view.zoom + view.y, to.y);
});

test('Earth daylight follows UTC longitude, the seasons and the date line', () => {
  const noon = sunPosition(new Date('2026-03-20T12:00:00Z'));
  const midnight = sunPosition(new Date('2026-03-20T00:00:00Z'));
  assert.ok(noon[2] > 0.99 && midnight[2] < -0.99);
  assert.ok(sunPosition(new Date('2026-03-20T06:00:00Z'))[0] > 0.99);
  assert.ok(sunPosition(new Date('2026-06-21T12:00:00Z'))[1] > 0.39);
  assert.ok(sunPosition(new Date('2026-12-21T12:00:00Z'))[1] < -0.39);
  const before = sunPosition(new Date('2026-03-19T23:59:00Z'));
  assert.ok(Math.hypot(...before.map((v, i) => v - midnight[i])) < 0.005);
});
