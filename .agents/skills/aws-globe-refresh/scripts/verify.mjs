import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32_000_000 }).trim();
const ref = process.argv[2] || process.env.COMMUNITY_DATA_BASELINE_REF;
if (!ref) throw new Error('Supply the original pre-refresh commit.');
const base = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
const files = ['heroes', 'community-builders', 'user-groups', 'cloud-clubs',
  'kiro-ambassadors', 'golden-jackets', 'aws-ambassadors'];
const issues = [];
const rows = [];
const mapped = r => Number.isFinite(r.lat) && Number.isFinite(r.lng) &&
  Math.abs(r.lat) <= 90 && Math.abs(r.lng) <= 180 && (r.lat !== 0 || r.lng !== 0);

function index(records, label) {
  if (!Array.isArray(records) || !records.length) throw new Error(label + ' is empty or invalid');
  const result = new Map();
  for (const record of records) {
    if (!record.id || result.has(record.id)) issues.push(label + ' missing or duplicate ID ' + record.id);
    result.set(record.id, record);
  }
  return result;
}

for (const name of files) {
  const file = 'src/data/' + name + '.json';
  const before = index(JSON.parse(git('show', base + ':' + file)), name + ' baseline');
  const after = index(JSON.parse(readFileSync(file, 'utf8')), name);
  let added = 0, badges = 0, removed = 0, unmapped = 0, newUnmapped = 0;
  for (const [id, record] of after) {
    const old = before.get(id);
    const fail = msg => issues.push(name + ' ' + id + ' ' + msg);
    if (!old) added++;
    if (record.isNew === true) badges++;
    if ((record.isNew ?? false) !== !old) fail('wrong NEW flag');
    if (!mapped(record)) {
      unmapped++;
      if (!old) newUnmapped++;
      if (old && mapped(old)) fail('lost coordinates');
      const unknown = (record.lat == null && record.lng == null) || (record.lat === 0 && record.lng === 0);
      if (!unknown) fail('invalid coordinates');
    }
    if (old && mapped(old) && old.location === record.location && old.country === record.country &&
        (record.lat !== old.lat || record.lng !== old.lng)) fail('coordinates changed at unchanged location');
  }
  for (const id of before.keys()) {
    if (!after.has(id)) { removed++; issues.push(name + ' missing previous ID ' + id); }
  }
  rows.push({ name, before: before.size, after: after.size, added, badges, removed, unmapped, newUnmapped });
}
console.log('Baseline', base);
console.table(rows);
console.log('Listings', rows.reduce((n, r) => n + r.after, 0), 'Arrivals', rows.reduce((n, r) => n + r.added, 0));
if (issues.length) {
  console.error(issues.length + ' issues', issues.slice(0, 20));
  process.exitCode = 1;
}
