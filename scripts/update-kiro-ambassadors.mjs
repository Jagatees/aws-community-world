// Kiro publishes a program page, not a complete roster. Only explicit role
// statements count. Event participation and search relevance alone never do.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { mergeDirectory, readDirectoryBaseline } from './directory-refresh.mjs';

const directory = 'kiro-ambassadors';
const output = new URL('../src/data/kiro-ambassadors.json', import.meta.url);
const launchUrl = 'https://kiro.dev/blog/introducing-kiro-ambassadors/';
const builder = 'https://builder.aws.com/community/@';
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

// The official launch quotes use shorter names than the public profiles.
const launchProfiles = [
  ['James Gabriele', 'jamesgabriele', 'James Gabriele Torzar'],
  ['Asad Mohiuddin', 'asadmohiuddin', 'Asad Mohiuddin'],
];

export function declaresKiroRole({ headline, bio }) {
  // Look for a standalone designation, not "aspiring Kiro Ambassador",
  // a reference to a colleague, or an application to the program.
  return [headline, bio].some(text => typeof text === 'string' && text.split(/[|\n•·]/)
    .some(part => /^(?:i am (?:a |an )?|i['’]m (?:a |an )?)?kiro ambassador[.\s\p{Extended_Pictographic}\uFE0F]*$/iu.test(part.trim())));
}

async function request(url, body) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw new Error('Kiro evidence request failed at ' + url + ' (' + response.status + ')');
  return response.headers.get('content-type')?.includes('application/json') ? response.json() : response.text();
}

export async function discoverAliases(load) {
  const aliases = new Set();
  const tokens = new Set();
  let nextToken;
  do {
    const result = await load('https://api.builder.aws.com/cs/search', {
      locale: 'en', search: 'Kiro Ambassador', categories: [{ category: 'USER', pageSize: 50, nextToken }],
    });
    const page = result.categories?.USER;
    if (!Array.isArray(page?.feedContents) || !page.feedContents.length
      || page.resultsSize !== page.feedContents.length || !page.maxResults) {
      throw new Error('Incomplete AWS Builder Center search results for Kiro Ambassadors');
    }
    for (const profile of page.feedContents) {
      if (declaresKiroRole(profile) && profile.alias) aliases.add(profile.alias);
    }
    if (!page.nextToken && Number(nextToken || 0) + page.resultsSize < page.maxResults) {
      throw new Error('AWS Builder Center pagination ended early');
    }
    nextToken = page.nextToken;
    if (nextToken && (tokens.has(nextToken) || tokens.size >= 100)) throw new Error('Stalled Kiro search pagination');
    tokens.add(nextToken);
  } while (nextToken);
  return aliases;
}

function fromProfile(profile, cache, official) {
  const info = profile.basicInfo;
  const alias = info.alias;
  const source = builder + encodeURIComponent(alias);
  const code = profile.location?.displayLocation?.countryRegion;
  const country = /^[A-Z]{2}$/.test(code) ? regionNames.of(code) : '';
  const coords = cache[country.toLowerCase()];
  const linkedin = profile.socials?.linkedIn;
  const personal = /^https:\/\/(?:[a-z]+\.)?linkedin\.com\/in\/[\w%-]+\/?$/i.test(linkedin || '');
  return {
    id: 'kiro-ambassador-builder-' + alias,
    name: official?.[2] || info.name,
    avatarUrl: info.avatar?.startsWith('https://avatars.builderprofile.aws.dev/') ? info.avatar : '',
    profileUrl: personal ? linkedin : source,
    builderProfileUrl: source,
    ...(personal ? { socialLinks: { linkedin } } : {}),
    country, location: country,
    lat: coords?.lat ?? 0, lng: coords?.lng ?? 0, coordinatePrecision: coords ? 'country' : null,
    ...(country ? { locationSourceUrl: source } : {}),
    sourceUrl: official ? launchUrl : source,
    sourceLabel: official ? 'Kiro launch article' : 'AWS Builder Center profile',
  };
}

export async function fetchKiroAmbassadors(load = request) {
  const cache = JSON.parse(await readFile(new URL('./.geo-cache.json', import.meta.url), 'utf8'));
  const article = await load(launchUrl);
  const aliases = await discoverAliases(load);
  const quotes = launchProfiles.filter(([name]) => article.includes('— ' + name + ', Kiro Ambassador'));
  if (!quotes.length) throw new Error('Review missing Kiro launch article attributions');
  for (const [, alias] of quotes) aliases.add(alias);
  const candidates = [];
  for (const alias of aliases) {
    const { profile } = await load('https://api.builder.aws.com/ums/getProfileByAlias', { alias });
    if (profile?.basicInfo?.alias !== alias) throw new Error('Unexpected Kiro profile for ' + alias);
    // Confirm the live profile too. Search results can lag edits.
    if (!declaresKiroRole(profile.basicInfo)) continue;
    candidates.push(fromProfile(profile, cache, quotes.find(row => row[1] === alias)));
  }

  // Reviewed first-person disclosure outside Builder Center. Require the
  // original author and current disclosure, not simply a mention of Kiro.
  const post = await load('https://dev.to/api/articles/5137269');
  if (post.user?.user_id === 3201672 && post.user.username === 'robert_willson' && post.user.name === 'Robert Willson'
    && post.url?.startsWith('https://dev.to/robert_willson/')
    && /\*\*Disclosure:\*\* I['’]m a Kiro Ambassador,/i.test(post.body_markdown)) {
    // Reviewed location on the public Kiro Ambassador profile, which also
    // credits the Faxi project shown at https://kiro.dev/showcase/.
    const tokyo = cache['tokyo, japan'];
    candidates.push({
      id: 'kiro-ambassador-dev-' + post.user.user_id, name: post.user.name,
      // The DEV avatar is a generated initial, not a profile photo.
      avatarUrl: '',
      profileUrl: 'https://dev.to/' + post.user.username,
      location: 'Tokyo, Japan', country: 'Japan', coordinatePrecision: 'city',
      lat: tokyo.lat, lng: tokyo.lng, locationSourceUrl: 'https://jp.linkedin.com/in/robertwillson',
      socialLinks: { linkedin: 'https://www.linkedin.com/in/robertwillson/' },
      sourceUrl: post.url, sourceLabel: 'Author disclosure on DEV',
    });
  }
  if (!candidates.length) throw new Error('No verified Kiro Ambassador candidates');
  const verifiedAt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(new Date());
  return candidates.map(row => ({ ...row, verifiedAt }));
}

export function mergeKiroAmbassadors(candidates, baseline) {
  const previous = new Map(baseline.map(row => [row.id, row]));
  const rows = mergeDirectory(directory, candidates, baseline);
  for (const row of rows) {
    const old = previous.get(row.id);
    // Keep an existing direct profile when AWS offers only its own fallback.
    if (old?.profileUrl && (row.profileUrl === row.builderProfileUrl
      || old.profileUrl.replace(/\/$/, '') === row.profileUrl.replace(/\/$/, ''))) {
      row.profileUrl = old.profileUrl;
    }
  }
  return rows;
}

async function main() {
  const baseline = readDirectoryBaseline(directory);
  const candidates = await fetchKiroAmbassadors();
  const rows = mergeKiroAmbassadors(candidates, baseline);
  const temp = new URL(output.href + '.tmp');
  await writeFile(temp, JSON.stringify(rows, null, 2) + '\n');
  await rename(temp, output);
  console.log('Kiro Ambassadors (partial public coverage): ' + candidates.length
    + ' confirmed, ' + rows.length + ' saved, ' + rows.filter(row => row.isNew).length + ' new');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
