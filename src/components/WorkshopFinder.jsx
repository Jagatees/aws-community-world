import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftIcon, ArrowRightIcon, BookmarkSimpleIcon, CheckCircleIcon, MagnifyingGlassIcon } from '@phosphor-icons/react';
import catalog from '../data/workshops.json';
import { DEFAULT_WORKSHOP_FILTERS, filterWorkshops, languageName, WORKSHOP_LEVELS } from '../utils/workshops';
import { inLearningOrder, workshopBrief } from '../utils/workshopPlay';

const languages = [...new Set(catalog.workshops.flatMap(item => item.languages))].sort((a, b) => languageName(a).localeCompare(languageName(b)));
const defaults = { level: '', duration: '', language: '', sandbox: false, search: '' };

export default function WorkshopFinder({ service, initial, stock, engine, passport, onPreview, onLeave, onAll }) {
  const [filters, setFilters] = useState(() => ({ ...defaults, ...initial }));
  const set = patch => setFilters(current => ({ ...current, ...patch }));
  const active = Object.keys(defaults).some(key => filters[key]);
  const items = useMemo(() => filterWorkshops(catalog, {
    ...DEFAULT_WORKSHOP_FILTERS, ...filters, level: filters.level === 'starter' ? '' : filters.level, service: service?.id || '',
  }, filters.search).filter(item => filters.level !== 'starter' || ['100', '200'].includes(item.level)).sort(inLearningOrder), [service, filters]);
  const { data } = passport;
  useEffect(() => {
    const world = engine.current;
    if (!service || !world) return;
    world.filterScreens(active ? items.map(item => item.id) : null);
    return () => world.filterScreens(null);
  }, [service, engine, active, items]);
  return <>
    <div className="workshop-search">
      <MagnifyingGlassIcon size={18} />
      <input aria-label="Search workshop titles and topics" value={filters.search} onChange={event => set({ search: event.target.value })} placeholder="Search workshops, topics or services…" />
    </div>
    <div className="finder-shortcuts">
      <button type="button" aria-pressed={filters.level === 'starter'} onClick={() => set({ level: filters.level === 'starter' ? '' : 'starter' })}>Level 100–200</button>
      <button type="button" aria-pressed={filters.duration === 'short'} onClick={() => set({ duration: filters.duration === 'short' ? '' : 'short' })}>Up to 1 hour</button>
      <button type="button" aria-pressed={filters.sandbox} onClick={() => set({ sandbox: !filters.sandbox })}>Sandbox</button>
    </div>
    <div className="finder-selects">
      <label className="workshop-select"><span>Level</span>
        <select value={filters.level} onChange={e => set({ level: e.target.value })}>
          <option value="">Any</option><option value="starter">100–200</option>
          {Object.entries(WORKSHOP_LEVELS).map(([value, label]) => <option value={value} key={value}>{value} · {label}</option>)}
        </select>
      </label>
      <label className="workshop-select"><span>Duration</span>
        <select value={filters.duration} onChange={e => set({ duration: e.target.value })}>
          <option value="">Any</option><option value="short">≤ 1 hour</option><option value="medium">Over 1 to 3 hours</option><option value="long">Over 3 hours</option>
        </select>
      </label>
      <label className="workshop-select"><span>Language</span>
        <select value={filters.language} onChange={e => set({ language: e.target.value })}>
          <option value="">Any</option>{languages.map(code => <option key={code} value={code}>{languageName(code)}</option>)}
        </select>
      </label>
    </div>
    <div className="finder-count"><span role="status">{items.length} {items.length === 1 ? 'workshop' : 'workshops'} · Easiest first</span>
      {active && <button className="world-text-button" type="button" onClick={() => setFilters(defaults)}>Clear filters</button>}
    </div>
    {service && <div className="shop-links">
      <button type="button" className="world-text-button" onClick={onLeave}><ArrowLeftIcon /> Back outside</button>
      <button type="button" className="world-text-button" onClick={() => onAll(filters)}>Search all workshops <ArrowRightIcon /></button>
    </div>}
    {!items.length && <p className="world-panel-note">No workshops match. Try removing a filter or searching for a different service.</p>}
    <div className="world-directory-items finder-results">
      {items.map(item => <button type="button" key={item.id} data-workshop-item={item.id} onClick={() => onPreview(item)}>
        {service && <b>{String(stock.findIndex(entry => entry.id === item.id) + 1).padStart(2, '0')}</b>}
        <span><strong>{item.title}</strong><small>{workshopBrief(item)}</small></span>
        {data.completed.includes(item.id) ? <CheckCircleIcon weight="fill" aria-label="Completed" />
          : data.saved.includes(item.id) ? <BookmarkSimpleIcon weight="fill" aria-label="Saved" /> : <ArrowRightIcon />}
      </button>)}
    </div>
  </>;
}
