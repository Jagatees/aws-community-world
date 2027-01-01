import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasMappedLocation } from '../src/utils/mapCoordinates.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const directories = new Set(['kiro-ambassadors', 'golden-jackets', 'aws-ambassadors']);

export function readDirectoryBaseline(directory, ref = process.env.COMMUNITY_DATA_BASELINE_REF) {
  if (!directories.has(directory)) throw new Error('Unknown recognition directory');
  const file = `src/data/${directory}.json`;
  const contents = ref
    ? execFileSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    : readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  return JSON.parse(contents.replace(/^\uFEFF/, ''));
}

const normalized = text => String(text ?? '').trim().normalize('NFKD')
  .replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function personalProfile(record) {
  // Directory pages and AWS partner links can be shared by many people.
  const link = record.socialLinks?.linkedin || record.profileUrl || '';
  const slug = link.match(/^https?:\/\/(?:[\w-]+\.)?linkedin\.com\/in\/([^/?#]+)/i)?.[1];
  return slug ? slug.toLowerCase() : '';
}

function uniqueIndex(rows, key) {
  const index = new Map();
  for (const row of rows) {
    const value = key(row);
    if (value) index.set(value, index.has(value) ? null : row);
  }
  return index;
}

export function mergeDirectory(directory, candidates, baseline = readDirectoryBaseline(directory)) {
  if (!directories.has(directory) || !Array.isArray(candidates) || !candidates.length) {
    throw new Error(`${directory}: empty or invalid source`);
  }
  const ids = new Map(baseline.map(row => [row.id, row]));
  const names = uniqueIndex(baseline, row => normalized(row.name));
  const incoming = uniqueIndex(candidates, row => normalized(row.name));
  const profiles = uniqueIndex(baseline, personalProfile);
  const used = new Set();
  const seenProfiles = new Set();
  const result = candidates.map(row => {
    if (!row.id || !row.name?.trim()) throw new Error(`${directory}: missing identity`);
    const name = normalized(row.name);
    const profile = personalProfile(row);
    const previous = ids.get(row.id) || profiles.get(profile) || (incoming.get(name) && names.get(name));
    const id = previous?.id || row.id;
    if (used.has(id) || (profile && seenProfiles.has(profile))) throw new Error(`${directory}: duplicate ${row.name}`);
    if (previous && profile && personalProfile(previous) && profile !== personalProfile(previous) && previous.id !== row.id) {
      throw new Error(`${directory}: review conflicting profiles for ${row.name}`);
    }
    used.add(id);
    if (profile) seenProfiles.add(profile);
    const merged = { ...previous, ...row, id, isNew: !previous };
    if (!previous) return merged;
    for (const [key, value] of Object.entries(previous)) {
      if (row[key] === '' || row[key] === null) merged[key] = value;
    }
    if (previous.sourceUrl && merged.sourceUrl !== previous.sourceUrl) {
      merged.previousSourceUrls = [...new Set([...(previous.previousSourceUrls || []), previous.sourceUrl])]
        .filter(url => url !== merged.sourceUrl);
    }
    if (previous.socialLinks || row.socialLinks) merged.socialLinks = { ...previous.socialLinks, ...row.socialLinks };
    const sameLocation = !row.location || normalized(row.location) === normalized(previous.location);
    const lessPrecise = previous.coordinatePrecision === 'city' && row.coordinatePrecision === 'country'
      && previous.country && normalized(previous.country) === normalized(row.country);
    if (hasMappedLocation(previous) && (sameLocation || lessPrecise)) {
      for (const key of ['location', 'country', 'lat', 'lng', 'coordinatePrecision', 'locationSource', 'locationSourceUrl']) {
        if (previous[key] != null) merged[key] = previous[key];
      }
    }
    return merged;
  });
  // A missing listing alone is insufficient evidence of a departure.
  const missing = baseline.filter(row => !used.has(row.id));
  if (missing.length) console.log(`${directory}: retaining ${missing.length} prior entries absent from this source`);
  result.push(...missing.map(row => ({ ...row, isNew: false })));
  return result.sort((a, b) => a.name.localeCompare(b.name, 'en'));
}
