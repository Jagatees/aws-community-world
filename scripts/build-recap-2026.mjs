// Run once from a full checkout with node scripts/build-recap-2026.mjs.
// Freeze aggregates, never names, contact details or the live directory.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { getCountryCode } from '../src/utils/countryFlags.js';

const revisions = ['d28ebac', 'a3130ac', '49ccac1', '6bad112'];
const directories = ['heroes', 'community-builders', 'user-groups', 'cloud-clubs'];
const last = revisions.at(-1);
function read(name, revision = last) {
  return JSON.parse(execFileSync('git', ['show', revision + ':src/data/' + name + '.json'], { maxBuffer: 20_000_000 }));
}

const aliases = new Map(Object.entries({
  'Hong Kong SAR': 'HK', Korea: 'KR', 'Congo (DRC)': 'CD', 'Palestinian Authority': 'PS',
  'United Kingdom of Great Britain and Northern Ireland': 'GB', 'Mexico City': 'MX',
  'West Lafayette, Indiana': 'US', Columbia: 'CO', 'FL,': 'US',
}));
function getCode({ country, location }) {
  const value = (country || location || '').trim();
  if (!value) return null;
  const parts = value.split(', ');
  const suffix = parts.at(-1);
  if (['Republic of', 'Kingdom of the', 'State of'].includes(suffix)) parts.pop();
  const name = parts.at(-1);
  const code = aliases.get(value) || aliases.get(name) || getCountryCode(name);
  if (!code) throw new Error('Unrecognized location ' + value);
  // Intl.DisplayNames also accepts obsolete aliases such as UK, FX and ZR.
  return new Intl.Locale('en-' + code).region;
}
function blank() {
  return {
    counts: revisions.map(() => directories.map(() => 0)),
    topics: {}, heroes: {}, cities: {}, events: [], other: [0, 0, 0],
  };
}
const world = blank();
const countries = {};
function scopes(row) {
  const code = getCode(row);
  if (!code) return [world];
  countries[code] ??= blank();
  return [world, countries[code]];
}
function add(record, key) {
  if (key) record[key] = (record[key] || 0) + 1;
}
function ranked(record) {
  return Object.entries(record).sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'en'));
}

for (const [i, rev] of revisions.entries()) {
  for (const [j, name] of directories.entries()) {
    for (const row of read(name, rev)) {
      for (const scope of scopes(row)) {
        scope.counts[i][j]++;
        if (rev !== last) continue;
        if (j === 0) add(scope.heroes, row.hero_type?.replace(/ Hero$/, ''));
        if (j === 1) add(scope.topics, row.specialization);
        if (j >= 2 && scope !== world) add(scope.cities, row.location.split(',')[0].trim());
      }
    }
  }
}
for (const [i, name] of ['aws-ambassadors', 'golden-jackets', 'kiro-ambassadors'].entries()) {
  for (const row of read(name)) for (const scope of scopes(row)) scope.other[i]++;
}
const calendar = [...read('community-days'), ...read('community-days-2026-supplement')];
for (const row of calendar.sort((a, b) => a.date.localeCompare(b.date))) {
  if (!row.date.startsWith('2026-')) continue;
  for (const scope of scopes(row)) scope.events.push([row.location.split(',')[0], row.date]);
}
for (const scope of [world, ...Object.values(countries)]) {
  scope.topics = ranked(scope.topics);
  scope.heroes = ranked(scope.heroes);
  scope.cities = ranked(scope.cities).slice(0, 5);
}

const { workshops } = read('workshops');
const topics = {};
const levels = {};
for (const lab of workshops) {
  add(levels, lab.level);
  for (const topic of lab.topics) add(topics, topic);
}
const catalog = {
  total: workshops.length, hours: workshops.reduce((sum, lab) => sum + lab.durationHours, 0),
  sandbox: workshops.filter(lab => lab.sandboxAvailable).length,
  levels: Object.entries(levels), topics: ranked(topics).slice(0, 5),
};
writeFileSync('src/data/recap-2026.json', JSON.stringify({ world, countries, catalog }) + '\n');
