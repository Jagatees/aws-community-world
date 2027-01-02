import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowSquareOutIcon, ArrowUpIcon, BookmarkSimpleIcon, BookOpenIcon,
  CompassIcon, CubeIcon, DoorOpenIcon, GameControllerIcon, HouseIcon, ListIcon, MagnifyingGlassIcon, MapPinIcon,
  MoonIcon, SquaresFourIcon, StarIcon, StorefrontIcon, SunIcon, XIcon,
} from '@phosphor-icons/react';
import { CHALLENGES, inLearningOrder, nearbyOpenShops, workshopTime } from '../utils/workshopPlay';
import WorkshopFinder from './WorkshopFinder';
import { ProgressButtons, WorkshopAccess, WorkshopLibrary } from './WorkshopProgress';
import catalog from '../data/workshops.json';
import icons from '../data/aws-service-icons.json';
import { DEFAULT_WORKSHOP_FILTERS, filterServices, languageName, serviceInitials, WORKSHOP_LEVELS } from '../utils/workshops';
import { LANE_CENTERS, buildStreetLayout } from '../utils/workshopWorldLayout';
import { createWorkshopWorld } from '../utils/workshopWorldScene';
import './WorkshopWorld.css';

const loadQuest = () => import('./WorkshopQuest');
const WorkshopQuest = lazy(loadQuest);
// The directory, physical cabinets and finder use the same shelf numbers.
const INVENTORY = new Map();
for (const workshop of catalog.workshops) {
  for (const id of new Set(workshop.serviceIds)) {
    if (!INVENTORY.has(id)) INVENTORY.set(id, []);
    INVENTORY.get(id).push(workshop);
  }
}
for (const items of INVENTORY.values()) items.sort(inLearningOrder);
const COUNTS = new Map(Array.from(INVENTORY, ([id, items]) => [id, items.length]));
const WORLD = buildStreetLayout(catalog.services, COUNTS);
const { shops: ADDRESSES, streets: STREETS } = WORLD;
const SERVICES = new Map(catalog.services.map(item => [item.id, item]));
const SHOPS = new Map(ADDRESSES.map(item => [item.id, item]));
const WORKSHOPS = new Map(catalog.workshops.map(item => [item.id, item]));
const CATEGORIES = [...new Set(catalog.services.flatMap(service => service.categories))].sort();

function Icon({ service }) {
  const [failed, setFailed] = useState('');
  const icon = icons[service.id];
  if (!icon || failed === icon.src) return <span aria-hidden="true" className="world-service-initials">{serviceInitials(service.name)}</span>;
  return <img decoding="async" loading="lazy" src={icon.src} alt="" width="32" height="32" onError={() => setFailed(icon.src)} />;
}

function MiniMap({ position, inside, guide, marked, open }) {
  if (!position || inside) return null;
  return <button type="button" className="world-map" aria-label="Explore streets on the map" onClick={open}><svg viewBox={`${position.x - 26} ${position.z - 30} 52 60`} role="img" aria-label="Your position in the workshop world">
    <rect x={position.x - 26} y={position.z - 30} width="52" height="60" fill="#263858" />
    {LANE_CENTERS.map(x => <path key={x} d={`M${x} -50 V1000`} stroke="#738bb8" strokeWidth="8.6" />)}
    {STREETS.filter(street => Math.abs(street.x - position.x) < 32 && street.startZ < position.z + 32 && street.endZ > position.z - 32).map(street => <path key={street.id} d={`M${street.x} ${street.startZ} V${street.endZ}`} stroke={street.color} strokeWidth="3"><title>{street.name}</title></path>)}
    {ADDRESSES.filter(shop => Math.abs(shop.x - position.x) < 36 && Math.abs(shop.z - position.z) < 38).map(shop => <rect key={shop.id} x={shop.x - 4.5} y={shop.z - 5} width="9" height="10" rx="2" fill={shop.count ? shop.streetColor : '#76829e'} />)}
    {ADDRESSES.filter(shop => marked.has(shop.id) && Math.abs(shop.x - position.x) < 34 && Math.abs(shop.z - position.z) < 37).map(shop =>
      <circle key={shop.id} cx={shop.x} cy={shop.z} r="2.1" stroke="#142037" strokeWidth=".6" fill="#ffcc68" data-marked-shop={shop.id}><title>{shop.name} · Saved or completed workshop</title></circle>)}
    {guide?.route?.length > 1 && <polyline data-guide-route="true" points={guide.route.map(point => `${point.x},${point.z}`).join(' ')} fill="none" stroke="#e1bfff" strokeWidth="1" />}
    {guide?.position && <circle data-kiro="true" cx={guide.position.x} cy={guide.position.z} r="1.4" fill="#c5a0ff" stroke="#fff" strokeWidth=".5"><title>Kiro</title></circle>}
    <circle data-player="true" cx={position.x} cy={position.z} r="1.8" fill="#fff" />
    <path d={`M${position.x} ${position.z} l${-Math.sin(position.yaw) * 6} ${-Math.cos(position.yaw) * 6}`} stroke="#fff" strokeWidth="1" />
  </svg><span>Street map</span></button>;
}

function HoldButton({ name, direction, engine, children }) {
  const release = () => engine.current?.move(direction, false);
  return <button type="button" aria-label={name}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      engine.current?.move(direction, true);
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onBlur={release}
    onKeyDown={event => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      engine.current?.move(direction, true);
    }}
    onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') release(); }}>
    {children}
  </button>;
}

function WorkshopComputer({ item, close, passport, onShop, onPlan, currentService, fromQuest }) {
  const [product, setProduct] = useState(null);
  const heading = useRef(null);
  const services = item.serviceIds.map(id => catalog.services.find(service => service.id === id)).filter(Boolean);
  const destination = new URL(item.url);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('article').scrollTo(0, 0);
  }, [product]);

  return <section className="cabinet-browser" role="dialog" aria-modal="true" aria-label="Workshop details">
    <header>
      <button type="button" onClick={product ? () => setProduct(null) : close} aria-label={product ? 'Previous page' : fromQuest ? 'Back to quest result' : 'Back to arcade'}><ArrowLeftIcon /></button>
      <span title={product?.url || item.url}>{product ? product.name : destination.hostname + destination.pathname}</span>
      <button type="button" onClick={close} aria-label="Close computer"><XIcon /></button>
    </header>
    <article tabIndex={0} aria-label="Workshop content">
      <div className="cabinet-label">{product ? 'Service guide' : 'AWS workshop preview'}</div>
      <h2 tabIndex={-1} ref={heading}>{product?.name || item.title}</h2>
      {product ? <>
        <p>{product.description || product.category}</p>
        <div className="cabinet-alternatives">
          {product.id !== currentService && COUNTS.has(product.id) && <button type="button" onClick={() => onShop(product.id)}>Visit {product.name} arcade <ArrowRightIcon /></button>}
          {product.url && <a href={product.url} target="_blank" rel="noopener noreferrer">View service page <ArrowSquareOutIcon /></a>}
        </div>
      </> : <>
        <div className="cabinet-meta">
          <span>{item.level ? `${item.level} · ${WORKSHOP_LEVELS[item.level]}` : 'Level not listed'}</span>
          <span>{workshopTime(item)}</span>
          {item.languages.length > 0 && <span>{item.languages.map(languageName).join(', ')}</span>}
          {item.sandboxAvailable && <span>Sandbox available</span>}
        </div>
        <ProgressButtons item={item} passport={passport} />
        {passport.temporary && <small>Storage unavailable. Changes last until you leave this page.</small>}
        <WorkshopAccess item={item} passport={passport} />
        <p>{item.description}</p>
        {item.topics.length > 0 && <p className="cabinet-topics">{item.topics.join(' · ')}</p>}
        <h3>Services in this workshop</h3>
        <div className="cabinet-links">{services.map(service =>
          <button type="button" key={service.id} onClick={() => setProduct(service)}><Icon service={service} />{service.name}<ArrowRightIcon /></button>
        )}</div>
        <div className="cabinet-alternatives">
          {!currentService && services.length > 0 && <button type="button" onClick={() => onShop(services[0].id)}>Visit {services[0].name} arcade <ArrowRightIcon /></button>}
          <button type="button" onClick={() => onPlan(currentService || services[0]?.id)}>Build My Path <BookOpenIcon /></button>
          <a href={item.url} target="_blank" rel="noopener noreferrer" onClick={() => passport.record('recent', item.id)}>Open workshop in a new tab <ArrowSquareOutIcon /></a>
        </div>
      </>}
    </article>
    <footer>
      <button type="button" onClick={close}>{fromQuest ? 'Back to quest' : currentService ? 'Keep exploring the shop' : 'Back to world'}</button>
      {product ? <button type="button" className="cabinet-action" onClick={() => setProduct(null)}>Back to workshop</button>
        : <a className="cabinet-action" href={item.url} onClick={() => passport.record('recent', item.id)}>Start workshop <ArrowRightIcon /></a>}
    </footer>
  </section>;
}

function CategoryStreets({ activeStreet, visitStreet }) {
  return <>
    <p className="world-panel-note">Pick a street to jump to its first shop.</p>
    <div className="world-street-list">
      {STREETS.map(street => <button type="button" key={street.id} data-street={street.id}
        aria-label={`Visit ${street.name}`} onClick={() => visitStreet(street.id)} style={{ '--street-color': street.color }}>
        <span className="world-street-marker"><CompassIcon size={20} /></span>
        <span><strong>{street.name}</strong><small>{street.category}</small>
          <span>{street.shopCount} services · {street.openCount ? `${street.openCount} open shops` : 'No workshops yet'}{activeStreet?.id === street.id ? ' · You are here' : ''}</span>
        </span>
        <ArrowRightIcon size={16} />
      </button>)}
    </div>
  </>;
}

function ServicePicker({ guided, visit, filters, searchQuery, set, onFind, onPlan }) {
  const [limit, setLimit] = useState(30);
  const [guideSearch, setGuideSearch] = useState(''), [guideCategory, setGuideCategory] = useState('');
  const [guidedOpenOnly, setGuidedOpenOnly] = useState(false);
  const term = guided ? guideSearch : searchQuery;
  const category = guided ? guideCategory : filters.category;
  const services = useMemo(() => filterServices(catalog, guided ? { ...DEFAULT_WORKSHOP_FILTERS, category, withWorkshops: guidedOpenOnly } : filters, term), [guided, filters, category, term, guidedOpenOnly]);
  const reset = () => {
    if (guided) { setGuideSearch(''); setGuideCategory(''); setGuidedOpenOnly(false); }
    else set({ category: '', withWorkshops: false }, { search: '' });
    setLimit(30);
  };
  return <>
    <p className="world-panel-note">{guided ? 'Pick a service and follow my purple trail. I’ll wait if you fall behind.' : 'Jump to a door or tap a storefront on the street to enter.'}</p>
    {guided && <div className="finder-shortcuts">
      <button type="button" onClick={() => onFind({ level: 'starter' })}>Find a starter lab</button>
      <button type="button" onClick={() => onFind({ sandbox: true })}>Find a sandbox</button>
      <button type="button" onClick={() => onPlan('')}>Build My Path</button>
    </div>}
    <div className="workshop-search"><MagnifyingGlassIcon size={18} />
      <input aria-label={guided ? 'Find a service for Kiro' : 'Find a service shop'} placeholder="Search services…" value={term}
        onChange={event => { setLimit(30); if (guided) setGuideSearch(event.target.value); else set({}, { search: event.target.value }); }} />
    </div>
    <label className="workshop-select"><span>Category</span>
      <select aria-label={guided ? 'Kiro service category' : 'Shop category'} value={category}
        onChange={e => { setLimit(30); if (guided) setGuideCategory(e.target.value); else set({ category: e.target.value }); }}>
        <option value="">All categories</option>{CATEGORIES.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    <label className="workshop-check">
      <input type="checkbox" checked={guided ? guidedOpenOnly : filters.withWorkshops} onChange={e => {
        setLimit(30);
        if (guided) setGuidedOpenOnly(e.target.checked); else set({ withWorkshops: e.target.checked });
      }} />Open shops only
    </label>
    <p className="world-panel-note" role="status">{services.length} shops · {catalog.services.length} in the world</p>
    <div className="world-directory-items">
      {services.slice(0, limit).map(shop => {
        const address = SHOPS.get(shop.id);
        return <button type="button" key={shop.id} data-shop={guided ? undefined : shop.id} data-guide-service={guided ? shop.id : undefined} onClick={() => visit(shop.id)}>
          <Icon service={shop} /><span><strong>{shop.name}</strong><small>
            {address.streetName} · {address.count ? `${address.count} workshops` : 'Closed · No workshops yet'}
          </small></span><ArrowRightIcon />
        </button>;
      })}
    </div>
    {!services.length && <><h3>No shops match</h3><button type="button" className="world-text-button" onClick={reset}>Clear filters</button></>}
    {services.length > limit && <button type="button" className="workshop-button secondary" onClick={() => setLimit(value => value + 30)}>
      {guided ? 'Show more services' : 'Show more shops'}
    </button>}
  </>;
}

function ServiceInfo({ shop, onShop, close, onFind }) {
  const alternatives = nearbyOpenShops(shop.id, ADDRESSES);
  return <article className="workshop-world-detail">
    <Icon service={shop} />
    <p>No workshops are listed for this service in the current catalog. The shop is closed, but you can still explore the service.</p>
    {shop.description && <p>{shop.description}</p>}
    {shop.url && <a href={shop.url} target="_blank" rel="noopener noreferrer" className="world-text-button">View service on AWS <ArrowSquareOutIcon /></a>}
    {alternatives.length > 0 && <><h3>Open shops to try</h3><div className="world-directory-items">
      {alternatives.map(item => <button type="button" key={item.id} onClick={() => onShop(item.id)}>
        <Icon service={item} /><span><strong>{item.name}</strong><small>{item.streetName} · {item.count} workshops</small></span><ArrowRightIcon />
      </button>)}
    </div></>}
    <button type="button" className="world-text-button" onClick={() => onFind({})}>Find a workshop <ArrowRightIcon /></button>
    <button type="button" className="workshop-button" onClick={close}>Keep walking</button>
  </article>;
}

function KiroGuide({ helper, summon, cancel, quickTravel }) {
  const message = helper?.error || (helper?.mode === 'coming' ? 'Kiro is on the way…'
    : helper?.mode === 'returning' ? 'Coming back to meet you…'
    : helper?.mode === 'arrived' ? (helper.closed ? 'No workshops here yet. Tap the storefront for alternatives.' : 'Walk in or tap the storefront.')
    : helper?.destination ? (helper.waiting ? 'I’ll wait here. Follow the trail.' : 'Follow the purple trail.')
    : helper?.mode === 'ready' ? 'Where shall we go?' : '');
  return <aside className={`world-kiro ${helper?.destination ? 'is-guiding' : ''}`} aria-label="Kiro guide" data-mode={helper?.mode || 'roaming'} data-waiting={helper?.waiting || false}>
    <button type="button" className="world-call-kiro" aria-label="Call Kiro" onClick={summon}>
      <img decoding="async" src="/aws-service-icons/kiro.svg" alt="" width="30" height="30" />
      <strong>{helper?.destination ? 'Change route' : 'Call Kiro'}</strong>
    </button>
    {message && <div className="world-kiro-progress">
      {helper?.name && <><strong>{helper.name}</strong><small>{helper.mode === 'arrived' ? 'You have arrived' : `${helper.remaining} m to the shop`} · {helper.closed ? 'Closed' : 'Open'}</small></>}
      <p role="status">{message}</p>
      {helper?.destination && helper.mode !== 'arrived' && <button type="button" onClick={() => quickTravel(helper.destination)}>Jump there</button>}
      <button type="button" onClick={cancel}>{helper?.destination ? 'Stop guidance' : 'Let Kiro roam'}</button>
    </div>}
  </aside>;
}

function WalkingControls({ engine }) {
  return <div className="world-walk-controls" role="group" aria-label="Walking controls">
    <div className="world-direction-pad">
      <HoldButton name="Walk forward" direction="forward" engine={engine}><ArrowUpIcon /></HoldButton>
      <HoldButton name="Step left" direction="left" engine={engine}><ArrowLeftIcon /></HoldButton>
      <HoldButton name="Walk backward" direction="backward" engine={engine}><ArrowDownIcon /></HoldButton>
      <HoldButton name="Step right" direction="right" engine={engine}><ArrowRightIcon /></HoldButton>
    </div>
    <div className="world-look-pad">
      <HoldButton name="Turn left" direction="turnLeft" engine={engine}><ArrowLeftIcon /></HoldButton>
      <span>Look</span>
      <HoldButton name="Turn right" direction="turnRight" engine={engine}><ArrowRightIcon /></HoldButton>
    </div>
  </div>;
}

export default function WorkshopWorld({ filters, onChange, searchQuery, darkMode, onThemeChange, passport }) {
  const host = useRef(null), engine = useRef(null), heading = useRef(null);
  const previewOrigin = useRef(null), panelOrigin = useRef(null);
  const [panel, setPanel] = useState(null);
  const [closedId, setClosedId] = useState(''), [selectedId, setSelectedId] = useState('');
  const [finderInitial, setFinderInitial] = useState({});
  const [status, setStatus] = useState({ location: STREETS[0]?.name, nearby: null, position: null });
  const [unavailable, setUnavailable] = useState(false);
  const service = SERVICES.get(filters.service), serviceId = service?.id || '';
  const stock = INVENTORY.get(serviceId) || [];
  const selected = WORKSHOPS.get(selectedId), closed = SERVICES.get(closedId);
  const { data } = passport;
  const marked = useMemo(() => new Set([...data.saved, ...data.completed].flatMap(id => WORKSHOPS.get(id)?.serviceIds || [])), [data]);
  const callbacks = useRef({ filters, darkMode, onChange });
  useEffect(() => { callbacks.current = { filters, darkMode, onChange }; }, [filters, darkMode, onChange]);
  useEffect(() => {
    const notifyService = id => {
      const current = callbacks.current;
      if (current.filters.service !== id) current.onChange({ ...current.filters, service: id }, { navigate: true });
      setSelectedId(''); setPanel(null);
    };
    const initial = callbacks.current;
    const world = createWorkshopWorld(host.current, {
      world: WORLD, shopsById: SHOPS, stock: INVENTORY, darkMode: initial.darkMode,
      initialService: initial.filters.service, initialCategory: initial.filters.category,
      onEnter: notifyService, onLeave: () => notifyService(''), onStatus: setStatus,
      onItem: (_, itemId) => { setSelectedId(itemId); setPanel(null); },
      onClosed: id => { setClosedId(id); setPanel('info'); },
      onUnavailable: () => setUnavailable(true),
      onGuideReady: () => { setSelectedId(''); setPanel('guide'); },
      onPlay: () => setPanel('quest'),
    });
    engine.current = world;
    return () => { world?.dispose(); engine.current = null; };
  }, []);
  useEffect(() => {
    if (!unavailable || !engine.current) return;
    engine.current.dispose();
    engine.current = null;
  }, [unavailable]);
  useEffect(() => { engine.current?.setDaylight(darkMode); }, [darkMode]);
  useEffect(() => { engine.current?.setService(filters.service); }, [filters.service]);
  useEffect(() => { engine.current?.pause(Boolean(panel || selected || unavailable)); }, [panel, selected, unavailable]);
  useEffect(() => { engine.current?.viewComputer(selected?.id); }, [selected, serviceId]);
  useEffect(() => { engine.current?.setInventory(data); }, [data]);
  useEffect(() => {
    const dismiss = () => { setSelectedId(''); setPanel(null); };
    window.addEventListener('popstate', dismiss);
    return () => window.removeEventListener('popstate', dismiss);
  }, []);
  useEffect(() => {
    if (!panel) { panelOrigin.current = null; previewOrigin.current = null; }
    if (panel && !selected) {
      const origin = previewOrigin.current;
      if (origin?.isConnected && !origin.closest('[hidden]')) origin.focus({ preventScroll: true });
      else heading.current?.focus({ preventScroll: true });
      previewOrigin.current = null;
    }
  }, [panel, selected, serviceId]);

  const set = (patch, options) => onChange({ ...filters, ...patch }, options);
  const close = () => {
    if (selected) setSelectedId(''); else setPanel(null);
    if (selected && panel) return;
    const previous = panelOrigin.current;
    panelOrigin.current = null;
    requestAnimationFrame(() => {
      if (previous?.isConnected && !previous.closest('[hidden],[inert]')) previous.focus({ preventScroll: true });
      else if (unavailable) host.current?.parentElement.querySelector('.world-unavailable button')?.focus();
      else engine.current?.focus();
    });
  };
  const rememberTrigger = () => {
    const active = document.activeElement;
    panelOrigin.current = active?.closest('.world-topbar') ? active : null;
  };
  const open = name => {
    rememberTrigger();
    setSelectedId('');
    setPanel(current => current === name ? null : name);
  };
  const find = (initial = {}) => { rememberTrigger(); setFinderInitial(initial); setSelectedId(''); setPanel('labs'); };
  const visit = id => {
    setSelectedId(''); setPanel(null);
    if (unavailable) {
      if (!COUNTS.has(id)) { setClosedId(id); setPanel('info'); return; }
      set({ service: id }, { navigate: true }); setPanel('shops'); return;
    }
    engine.current?.visit(id);
  };
  const enter = id => {
    setSelectedId(''); setPanel(unavailable ? 'shops' : null);
    set({ service: id }, { navigate: true });
  };
  const travel = id => {
    if (unavailable) { set({ service: '', category: id }, { search: '' }); setPanel('shops'); return; }
    setPanel(null); engine.current?.visitStreet(id);
  };
  const leave = () => {
    if (unavailable) set({ service: '' }, { navigate: true }); else engine.current?.leave();
    setPanel(unavailable ? 'shops' : null); setSelectedId('');
  };
  const plan = id => set({ mode: 'plan', service: id || '' }, { search: '', navigate: true });
  const guideTo = id => { if (unavailable) { visit(id); return; } setPanel(null); engine.current?.guideTo(id); };
  const preview = item => {
    previewOrigin.current = document.activeElement;
    setSelectedId(item.id);
  };
  const { nearby, guide } = status;
  const street = STREETS.find(item => item.id === status.streetId);
  const quest = panel === 'quest', modal = Boolean(quest || selected);
  const titles = {
    info: ['Closed shop', closed?.name], streets: ['Category streets', 'Choose a street'],
    guide: ['Kiro service guide', 'Where shall we go?'], labs: ['Workshop finder', 'Find a workshop'],
    shops: ['World directory', service?.name || 'Find a shop'], library: ['Workshop passport', 'My workshops'],
  };
  useEffect(() => {
    const header = document.querySelector('.app-header');
    if (!modal || !header || header.inert) return;
    header.inert = true;
    return () => { header.inert = false; };
  }, [modal]);
  const onKey = useEffectEvent(event => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && (selected || panel)) { event.preventDefault(); close(); }
    if (!modal || event.key !== 'Tab') return;
    const dialog = host.current?.parentElement?.querySelector('[role="dialog"]:not([hidden])');
    if (!dialog) return;
    const focusable = 'a[href],button,input,select,textarea,summary,[tabindex]';
    const nodes = [...dialog.querySelectorAll(focusable)].filter(node => node.tabIndex >= 0
      && !node.matches(':disabled') && !node.closest('[inert],[hidden]') && node.getClientRects().length);
    if (!nodes.length) return;
    const active = document.activeElement;
    const beforeFirst = active === nodes[0] || (active.compareDocumentPosition(nodes[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!dialog.contains(active)) {
      event.preventDefault(); nodes[event.shiftKey ? nodes.length - 1 : 0].focus();
    } else if (event.shiftKey && beforeFirst) {
      event.preventDefault(); nodes[nodes.length - 1].focus();
    } else if (!event.shiftKey && active === nodes[nodes.length - 1]) {
      event.preventDefault(); nodes[0].focus();
    }
  });
  useEffect(() => {
    if (!panel && !selected) return;
    const listener = event => onKey(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [panel, selected]);
  return <main className="workshops-page workshop-world walking-world" data-theme={darkMode ? 'dark' : 'light'} aria-label="Walkable workshop world">
    <header className="world-topbar" inert={modal} hidden={quest}>
      <h1><StorefrontIcon size={22} weight="duotone" /> Workshop world</h1>
      <div className="world-top-actions">
        <button type="button" className="workshop-button world-play" data-short="Quests" onPointerEnter={loadQuest} onFocus={loadQuest} onClick={() => open('quest')} aria-label="Play quests">
          <GameControllerIcon size={20} weight="fill" /><span>Quests</span><b>{data.stamps.length}/{CHALLENGES.length}</b>
        </button>
        <button type="button" className="workshop-button secondary" aria-label="Find a workshop" data-short="Find" title="Find a workshop" onClick={() => panel === 'labs' ? close() : find({ level: filters.level, duration: filters.duration, language: filters.language, sandbox: filters.sandbox })} aria-expanded={panel === 'labs'}>
          <MagnifyingGlassIcon /><span>Find a workshop</span>
        </button>
        <button type="button" className="workshop-button secondary" data-short={service ? 'Labs' : 'Shops'} aria-label={service ? 'Workshops' : 'Find a shop'} title={service ? 'Workshops' : 'Find a shop'} onClick={() => open('shops')} aria-expanded={panel === 'shops'}>
          <StorefrontIcon /><span>{service ? 'Workshops' : 'Find a shop'}</span>
        </button>
        <button type="button" className="workshop-button secondary" aria-label="Streets" data-short="Streets" title="Streets" onClick={() => open('streets')} aria-expanded={panel === 'streets'}>
          <CompassIcon /><span>Streets</span>
        </button>
        <button type="button" className="workshop-button secondary" aria-label="My workshops" data-short="My labs" aria-description={data.cleanup.length ? 'Cleanup pending' : undefined} data-cleanup={data.cleanup.length > 0} title={data.cleanup.length ? 'My workshops · Cleanup pending' : 'My workshops'} onClick={() => open('library')} aria-expanded={panel === 'library'}>
          <BookmarkSimpleIcon weight={data.saved.length ? 'fill' : 'regular'} /><span>My workshops</span>
        </button>
        <button type="button" className="workshop-button secondary" aria-label="Card view" data-short="Cards" title="Card view" onClick={() => set({ mode: 'catalog' }, { navigate: true })}>
          <SquaresFourIcon /><span>Card view</span>
        </button>
        <button type="button" className="workshop-theme" data-short={darkMode ? 'Light' : 'Dark'} onClick={() => onThemeChange(!darkMode)} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} theme`}>
          {darkMode ? <SunIcon size={19} /> : <MoonIcon size={19} />}
        </button>
      </div>
    </header>
    <div className="world-viewport">
      <div ref={host} className="world-canvas" inert={Boolean(panel || selected || unavailable)} />
      {!unavailable && !modal && <div className="world-hud" inert={Boolean(panel)} data-guiding={Boolean(guide?.destination)}>
        <div className="world-location">
          <MapPinIcon weight="fill" style={{ color: street?.color }} />
          <div><h2>{service?.name || status.location}</h2>
            <p>{service ? `${stock.length} workshops · ${street?.name || ''}` : street ? `${street.shopCount} services · ${street.openCount} open shops` : 'Cloud Carnival'}</p>
          </div>
        </div>
        <div className="world-crosshair" aria-hidden="true" />
        <MiniMap position={status.position} inside={Boolean(service)} guide={guide} marked={marked} open={() => open('streets')} />
        {!service && <KiroGuide helper={guide} summon={() => engine.current?.callGuide()} cancel={() => engine.current?.cancelGuide()} quickTravel={visit} />}
        <WalkingControls engine={engine} />
        <div className="world-interaction" aria-live="polite">
          {nearby ? <button type="button" onClick={() => engine.current?.interact()} className={'is-' + nearby.type}>
            <kbd>E</kbd><span><strong>{nearby.label}</strong><small>{nearby.hint}</small></span><ArrowRightIcon size={18} />
          </button> : <p>{service ? 'Tap a cabinet or open Workshops' : 'Tap a storefront to enter'}</p>}
        </div>
        <div className="world-help">
          <span><kbd>W A S D</kbd> Walk · Drag to look · <kbd>E</kbd> Interact · <kbd>Shift</kbd> Run</span>
          <button type="button" onClick={() => engine.current?.mouseLook()}>Mouse look</button><span className="world-escape">Esc releases mouse</span>
        </div>
        {service && <button type="button" className="world-exit" onClick={leave}><DoorOpenIcon size={18} /> Exit shop</button>}
        <button type="button" className="world-home" title="Return to world entrance" aria-label="Return to world entrance" onClick={() => engine.current?.home()}><HouseIcon size={19} /></button>
      </div>}
      {unavailable && !modal && <div className="world-unavailable" inert={Boolean(panel)}>
        <CubeIcon size={38} /><h2>3D is unavailable in this browser</h2>
        <p>Every workshop and quest is still playable from the directory and quest menu.</p>
        <button type="button" className="workshop-button" onClick={() => setPanel('shops')}><ListIcon /> Open directory</button>
      </div>}
      {quest && <Suspense fallback={<div className="world-unavailable">
        <p role="status">Opening the quests…</p><button type="button" className="workshop-button" onClick={close}>Back to world</button>
      </div>}>
        <WorkshopQuest engine={engine} passport={passport} unavailable={unavailable} onClose={close}
          previewing={Boolean(selected)} onPreview={preview} />
      </Suspense>}
      {selected && <WorkshopComputer key={selected.id} item={selected} fromQuest={quest} passport={passport} currentService={selected.serviceIds.includes(serviceId) ? serviceId : ''}
        onShop={enter} onPlan={plan} close={close} />}
      {panel && !quest && <div key={panel} className="world-panel" role="region" aria-label={titles[panel][0]} hidden={Boolean(selected)}>
        <div className="world-panel-top"><span>{titles[panel][0]}</span><button type="button" aria-label="Close panel" onClick={close}><XIcon size={21} /></button></div>
        <h2 ref={heading} tabIndex={-1}>{titles[panel][1]}</h2>
        {panel === 'info' && <ServiceInfo shop={closed} onShop={enter} onFind={find} close={close} />}
        {panel === 'streets' && <CategoryStreets activeStreet={street} visitStreet={travel} />}
        {(panel === 'guide' || (panel === 'shops' && !service)) && <ServicePicker guided={panel === 'guide'} filters={filters} searchQuery={searchQuery} set={set} visit={panel === 'guide' ? guideTo : visit} onFind={find} onPlan={plan} />}
        {(panel === 'labs' || (panel === 'shops' && service)) && <WorkshopFinder key={panel + serviceId} initial={panel === 'labs' ? finderInitial : undefined} service={panel === 'labs' ? null : service}
          stock={stock} engine={engine} passport={passport} onPreview={preview} onLeave={leave} onAll={find} />}
        {panel === 'library' && <>
          <button type="button" className="world-stamps" onClick={() => open('quest')}>
            <span>{CHALLENGES.map(entry => <StarIcon key={entry.id} weight={data.stamps.includes(entry.id) ? 'fill' : 'regular'} />)}</span>
            {data.stamps.length}/{CHALLENGES.length} quest stamps <ArrowRightIcon />
          </button>
          <WorkshopLibrary passport={passport} onPreview={preview} onFind={() => find()} />
        </>}
      </div>}
    </div>
  </main>;
}
