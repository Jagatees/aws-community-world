import archive from '../data/recap-2026.json' with { type: 'json' };

const { world, countries, catalog } = archive;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const nameOf = code => ({ HK: 'Hong Kong', CD: 'DR Congo', CG: 'Republic of the Congo', PS: 'Palestine' }[code] || names.of(code));
export const regions = Object.keys(countries).map(code => [code, nameOf(code)])
  .sort((a, b) => a[1].localeCompare(b[1], 'en'));
const sum = values => values.reduce((a, b) => a + b, 0);
const number = n => n.toLocaleString('en-US');
const signed = n => (n > 0 ? '+' : '') + number(n);
const percent = (count, total) => {
  const tenths = Math.round(1000 * count / total);
  return count && !tenths ? 'less than 0.1%' : number(tenths / 10) + '%';
};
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
  function add(headline, title, copy, caption, rows, date = 'December 27', note) {
    result.push({
      date: area + ' · ' + date, headline, title, copy, caption, rows, note,
      art: 'chart', colors: palette[result.length % palette.length],
    });
  }

  if (local) {
    add('2026', area, 'Four directory snapshots trace local coverage from March to December. Compare the numbers, then switch countries above.',
      'Listings across four directories', labelRows(dates, series), 'March — December');
  } else {
    add(number(rankedCountries.length), 'Countries & territories', number(assigned) + ' year-end listings had a country or territory. The other ' + number(sum(totals) - assigned) + ' count toward the global total only.',
      'Most listings in December', rankedCountries.slice(0, 5));
  }
  const changes = end.map((n, i) => n - counts[0][i]);
  const difference = last - first;
  const trend = first ? 'From ' + number(first) + ' to ' + number(last) + ' listings (' + signed(Math.round(difference * 1000 / first) / 10) + '%).' :
    'The March snapshot had no entries here. By December there were ' + number(last) + '.';
  add(signed(difference), 'Net change', trend + ' Changes can reflect edits, removals or newly mapped locations.',
    'March → December · net listings', labelRows(labels, changes).map(([label, n]) => [label, signed(n)]), 'March — December');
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
    const worldwide = world.topics.find(([name]) => name === topic)[1];
    const lead = shortTopic(topic) + ' accounted for ' + count + ' of ' + number(end[1]) + ' Builder profiles';
    add(percent(count, end[1]), 'Builder specialties', lead + (local ? ' here. Globally, it accounted for ' + number(worldwide) + ' of ' + number(totals[1]) + ' (' + percent(worldwide, totals[1]) + ').' : '. Each profile has one recorded specialty.'),
      'Top specialties · profiles', topics.slice(0, 5).map(([name, n]) => [shortTopic(name), n]));
    if (topics.length > 5) {
      add(number(topics.length), 'Technical breadth', 'The remaining specialties account for ' + number(sum(topics.slice(5).map(([, n]) => n))) + ' Community Builders. These labels describe the work people share with the community.',
        'More Builder specialties', topics.slice(5).map(([name, n]) => [shortTopic(name), n]));
    }
  }
  if (heroes.length) {
    add(number(end[0]), 'AWS Heroes', number(heroes.length) + (heroes.length === 1 ? ' category was' : ' categories were') + ' represented. Hero designations and Builder specialties are separate programs and can overlap.',
      'Hero profiles by category', heroes);
  }
  if (cities.length) {
    const groups = end[2] + end[3];
    add(number(groups), 'Local groups', number(end[2]) + ' user groups and ' + number(end[3]) + ' student groups appeared in December. The chart uses the location labels in their listings.',
      'Leading group locations', cities);
  }
  if (events.length) {
    const months = new Map();
    for (const [, date] of events) {
      const month = new Date(date).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
      months.set(month, (months.get(month) || 0) + 1);
    }
    const entries = local ? events.map(([place, date]) => [place, eventDate.format(new Date(date))]) : [...months];
    add(number(events.length), 'Community calendar', 'Community Days and summits listed in the 2026 calendar. Each entry represents a scheduled event, including separate listings in the same city.',
      local ? 'Dates on the calendar' : 'Calendar entries by month', entries, '2026');
  }
  if (sum(other)) {
    add(number(sum(other)), 'Beyond the core four', 'These recognition programs are tracked separately. A person can appear in multiple directories.' + (local ? ' Only profiles with a matching location count here.' : ''),
      'Additional profile listings', labelRows(['AWS Ambassadors', 'Golden Jackets', 'Kiro Ambassadors'], other));
  }
  if (!local) {
    add(number(catalog.sandbox), 'Workshops with a sandbox', 'Of ' + catalog.total + ' workshops, ' + catalog.levels[2][1] + ' were advanced and ' + catalog.levels[3][1] + ' were expert level. The sandbox count comes from the catalog’s availability flag.',
      'Workshops by level', labelRows(['100 · Foundational', '200 · Intermediate', '300 · Advanced', '400 · Expert'], catalog.levels.map(([, n]) => n)), 'November 23');
    add(number(catalog.topics[0][1]), 'Generative AI labs', 'Generative AI was the most common workshop topic. A lab can cover several topics, so the bars overlap.',
      'Workshop topic tags', catalog.topics.map(([key, n]) => [key.replace(' (ML/AI)', ''), n]), 'November 23');
  } else {
    const share = last ? 'This was ' + percent(last, sum(totals)) + ' of ' + number(sum(totals)) + ' global listings across four directories.' :
      'No entries were assigned here in the last snapshot. Earlier listings remain in the story.';
    add(number(last), 'Year-end listings', share, 'December · directory breakdown', labelRows(labels, end), 'December 27',
      'Counts reflect listings, not unique members. Choose another country above or return to Global.');
  }
  return result;
}
