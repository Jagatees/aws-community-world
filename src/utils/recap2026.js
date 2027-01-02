import archive from '../data/recap-2026.json' with { type: 'json' };

const { world, countries, catalog } = archive;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const nameOf = code => ({ HK: 'Hong Kong', CD: 'DR Congo', CG: 'Republic of the Congo', PS: 'Palestine' }[code] || names.of(code));
export const regions = Object.keys(countries).map(code => [code, nameOf(code)])
  .sort((a, b) => a[1].localeCompare(b[1], 'en'));
const sum = values => values.reduce((a, b) => a + b, 0);
const number = n => n.toLocaleString('en-US');
const quantity = (n, noun) => number(n) + ' ' + noun + (n === 1 ? '' : 's');
const labels = ['AWS Heroes', 'Community Builders', 'User Groups', 'Student Builder Groups'];
const dates = ['Mar 29', 'Jun 4', 'Sep 2', 'Dec 27'];
const labelRows = (keys, values) => keys.map((key, i) => [key, values[i]]);
const totals = world.counts.at(-1);
export const directories = labels.map((name, i) => [name, world.counts[0][i], totals[i]]);
const rankedCountries = regions.map(([code, name]) => [name, sum(countries[code].counts.at(-1))])
  .filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
const assigned = sum(rankedCountries.map(([, n]) => n));
const palette = [
  ['#072f38', '#a1ffbc', '#ffe55a'], ['#a994ff', '#190f3b', '#e2ff55'],
  ['#16225c', '#70f3fe', '#ffab68'], ['#ffae40', '#191337', '#ffecbf'],
  ['#291357', '#e2ff55', '#ff89ba'], ['#fce8b5', '#371560', '#ff795e'],
];
const unassigned = world.counts.map((row, i) =>
  sum(row) - sum(Object.values(countries).map(scope => sum(scope.counts[i]))));
const shortTopic = s => s === 'Networking and Content Delivery' ? 'Networking & delivery' : s;
const eventDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function buildInsights(code = '') {
  const local = Boolean(code);
  const scope = local ? countries[code] : world;
  const { counts, topics, heroes, cities, events, other } = scope;
  const series = counts.map(sum);
  const first = series[0];
  const last = series.at(-1);
  const end = counts.at(-1);
  const area = local ? nameOf(code) : 'Worldwide';
  const result = [];
  function add(headline, title, copy, caption, rows, date = 'December 27', note, columns) {
    result.push({
      date: area + ' · ' + date, headline, title, copy, caption, rows, note, columns,
      art: 'chart', colors: palette[result.length % palette.length],
    });
  }

  if (local) {
    const history = counts.map(([heroes, builders, users, students], i) =>
      [dates[i], heroes + builders, users + students, series[i]]);
    add('2026', area,
      'We counted AWS Hero and Community Builder profiles, plus local user and student groups.',
      'Profiles + groups = total', history, 'March – December',
      'One person can have a profile in both programs.',
      ['Date', 'Profiles', 'Groups', 'Total']);
  } else {
    add(number(rankedCountries.length), 'Countries & territories', number(assigned) + ' year-end listings had a country or territory. The other ' + number(unassigned.at(-1)) + ' count toward the global total only.',
      'Most listings in December', rankedCountries.slice(0, 5));
  }
  const difference = last - first;
  const comparison = labels.map((label, i) => [label, counts[0][i], end[i]]);
  const changed = comparison.filter(([, start, finish]) => start !== finish);
  const amount = Math.abs(difference);
  const change = difference ? number(amount) + (difference > 0 ? ' more' : ' fewer') : 'Same total';
  const nouns = ['AWS Hero profile', 'Community Builder profile', 'User Group', 'Student Builder Group'];
  const single = changed.length === 1;
  const noun = single ? nouns[labels.indexOf(changed[0][0])] : 'listing';
  const title = difference ? noun + (amount === 1 ? '' : 's') : 'in March and December';
  const summary = single
    ? 'The ' + changed[0][0] + ' list went from ' + number(changed[0][1]) + ' to ' + number(changed[0][2]) +
      '. The other three counts stayed the same.'
    : difference ? 'We counted ' + quantity(first, 'listing') + ' in March and ' + number(last) + ' in December.'
    : 'We counted ' + quantity(last, 'listing') + ' on both dates.' + (changed.length ? ' Some categories changed.' : '');
  add(change, title, summary, 'What changed?', comparison, 'Mar 29 – Dec 27, 2026',
    'We count profiles and groups. A change of location can affect these numbers.',
    ['Category', 'Mar 29', 'Dec 27']);
  if (!local) {
    add(number(series[1]), 'The June snapshot', 'Community Builders went from 3,546 profiles in June to 3,036 in September. These snapshots measure directory coverage, so a drop doesn’t imply that people left AWS.',
      'Four-directory totals', labelRows(dates, series), 'March — December');
    add(number(unassigned.at(-1)), 'Missing locations', 'Global totals include entries without a country. Country recaps omit them. A location edit alone can change a local count.',
      'Unassigned listings', labelRows(dates, unassigned), 'March — December');
  } else if (!last) {
    const peak = series.indexOf(Math.max(...series));
    add(number(series[peak]), 'Earlier coverage', 'The largest local count among the four snapshots was on ' + dates[peak] + '. These are the directories represented on that date.',
      'Listings at the peak', labelRows(labels, counts[peak]), dates[peak]);
  }
  if (topics.length) {
    const [topic, count] = topics[0];
    const profileRows = topics.map(([name, n]) => [shortTopic(name), n]);
    const columns = ['Topic', 'Builders'];
    const focus = count === 1 ? 'Builder focuses on ' : 'Builders focus on ';
    add(count === 1 ? '1' : number(count) + ' of ' + number(end[1]), focus + shortTopic(topic),
      count === 1 ? 'We counted one main topic per profile across ' + quantity(end[1], 'AWS Community Builder') + '.' :
        'We counted the main topic on each AWS Community Builder profile.',
      topics.length > 5 ? 'Top 5 topics' : 'Topics on Builder profiles', profileRows.slice(0, 5), 'December 27',
      undefined, columns);
    if (topics.length > 5) {
      const rest = profileRows.slice(5);
      add(number(rest.length), rest.length === 1 ? 'Other topic' : 'Other topics',
        'Across all profiles, ' + number(end[1]) + ' Builders cover ' + quantity(topics.length, 'topic') + '.',
        'Other topics', rest, 'December 27', undefined, columns);
    }
  }
  if (heroes.length) {
    add(number(end[0]), end[0] === 1 ? 'AWS Hero' : 'AWS Heroes', 'AWS recognizes Heroes for sharing their knowledge. Each profile lists a category.',
      'Hero profiles by category', heroes);
  }
  if (cities.length) {
    const groups = end[2] + end[3];
    add(number(groups), groups === 1 ? 'Local group' : 'Local groups', number(end[2]) + (end[2] === 1 ? ' User Group' : ' User Groups') + ' and ' +
      number(end[3]) + (end[3] === 1 ? ' Student Builder Group.' : ' Student Builder Groups.') + ' We count groups, not their members.',
      'Groups by location' + (sum(cities.map(([, n]) => n)) < groups ? ' · top 5' : ''), cities);
  }
  if (events.length) {
    const months = new Map();
    for (const [, date] of events) {
      const month = new Date(date).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
      months.set(month, (months.get(month) || 0) + 1);
    }
    const entries = local ? events.map(([place, date]) => [place, eventDate.format(new Date(date))]) : [...months];
    add(number(events.length), events.length === 1 ? 'Community event' : 'Community events', 'We counted Community Days and summits on the 2026 calendar.',
      local ? 'Dates on the calendar' : 'Calendar entries by month', entries, '2026');
  }
  if (sum(other)) {
    add(number(sum(other)), sum(other) === 1 ? 'Other profile' : 'Other profiles', 'We track these programs separately. The first card leaves them out.',
      'Additional profile listings', labelRows(['AWS Ambassadors', 'Golden Jackets', 'Kiro Ambassadors'], other));
  }
  if (!local) {
    add(number(catalog.sandbox), 'Workshops with a sandbox', 'Of ' + catalog.total + ' workshops, ' + catalog.levels[2][1] + ' were advanced and ' + catalog.levels[3][1] + ' were expert level. The sandbox count comes from the catalog’s availability flag.',
      'Workshops by level', labelRows(['100 · Foundational', '200 · Intermediate', '300 · Advanced', '400 · Expert'], catalog.levels.map(([, n]) => n)), 'November 23');
    add(number(catalog.topics[0][1]), 'Generative AI labs', 'Generative AI was the most common workshop topic. A lab can cover several topics, so the bars overlap.',
      'Workshop topic tags', catalog.topics.map(([key, n]) => [key.replace(' (ML/AI)', ''), n]), 'November 23');
  } else {
    const recap = last ? quantity(end[0] + end[1], 'profile') + ' and ' + quantity(end[2] + end[3], 'group') + ' on December 27.' :
      'No profiles or groups listed this location on December 27.';
    add(number(last), last === 1 ? 'Listing in December' : 'Listings in December', recap,
      'What we counted', labelRows(labels, end), 'December 27');
  }
  return result;
}
