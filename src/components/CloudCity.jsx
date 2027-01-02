import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ArrowCounterClockwiseIcon, ArrowLeftIcon, ArrowRightIcon, ArrowSquareOutIcon, LightbulbIcon, LockSimpleIcon,
  MapTrifoldIcon, PathIcon, PlayIcon, StarIcon, TrashIcon, XIcon,
} from '@phosphor-icons/react';
import catalog from '../data/workshops.json';
import serviceIcons from '../data/aws-service-icons.json';
import { LEVELS, SERVICES } from '../city/levels';
import {
  CITY_KEY, createGame, isUnlocked, place, readProgress, recordWin, remove, run, takeHint, tick, toggleLink, visiblePads,
} from '../city/sim';
import { createCityScene } from '../city/scene';
import './CloudCity.css';

const LANDMARKS = { photo: 'amazon-rekognition', tickets: 'amazon-api-gateway', crowd: 'amazon-athena' };

function loadProgress() {
  let raw = null;
  try { raw = window.localStorage.getItem(CITY_KEY); } catch { /* storage blocked */ }
  return readProgress(raw);
}

function relatedWorkshops(level, used) {
  return catalog.workshops
    .map(workshop => ({
      workshop,
      shared: used.filter(id => workshop.serviceIds.includes(id)).length,
      topical: level.topics.test(workshop.title),
    }))
    .filter(entry => entry.shared)
    .sort((a, b) => b.topical - a.topical || b.shared - a.shared || a.workshop.title.localeCompare(b.workshop.title))
    .slice(0, 3)
    .map(entry => entry.workshop);
}

function inFlowOrder(links) {
  const depth = new Map([['users', 0]]);
  for (const [at, level] of depth) {
    for (const [from, to] of links) if (from === at && !depth.has(to)) depth.set(to, level + 1);
  }
  return [...links].sort((a, b) => (depth.get(a[0]) ?? 99) - (depth.get(b[0]) ?? 99));
}

function Stars({ count = 0 }) {
  return <span className="cc-stars" role="img" aria-label={`${count} of 3 stars`}>
    {[0, 1, 2].map(i => <StarIcon key={i} weight={i < count ? 'fill' : 'regular'} data-on={i < count} />)}
  </span>;
}

function ServiceIcon({ id }) {
  const icon = serviceIcons[id];
  return icon ? <img src={icon.src} alt="" width="34" height="34" /> : <span className="cc-initials" aria-hidden="true">{SERVICES[id]?.short?.slice(0, 2)}</span>;
}

export default function CloudCity({ darkMode, district = '', onDistrict, onExit }) {
  const [progress, setProgress] = useState(loadProgress);
  const [game, setGame] = useState(() => district && isUnlocked(loadProgress(), district) ? createGame(district) : null);
  const [shownDistrict, setShownDistrict] = useState(district);
  const [sceneKey, setSceneKey] = useState(0);
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(null); // { pad } or { service }
  const [linking, setLinking] = useState(null); // { from } while road mode is on
  const [note, setNote] = useState(null); // { text, tone } local feedback over Kiro's last message
  const [unavailable, setUnavailable] = useState(false);
  const host = useRef(null), overlay = useRef(null), engine = useRef(null), sheet = useRef(null), heading = useRef(null);

  const level = game && LEVELS.find(entry => entry.id === game.levelId);
  const won = game?.phase === 'won';
  const saved = won ? recordWin(progress, game.levelId, game.stars) : progress;
  const pads = game ? visiblePads(game) : [];
  const incident = !won && pads.some(pad => pad.stage === 'incident');
  const nodeIds = ['users', ...pads.map(pad => pad.id)];
  const past = history.filter(state => state.stage === game?.stage);
  const selectedPad = selected?.pad && pads.find(pad => pad.id === selected.pad);

  const nameOf = id => {
    if (id === 'users') return 'Visitors';
    const service = game?.placed[id];
    const label = pads.find(pad => pad.id === id)?.label || id;
    if (!service) return label;
    const twins = Object.values(game.placed).filter(other => other === service).length > 1;
    return twins ? `${SERVICES[service].short} (${label})` : SERVICES[service].short;
  };

  const say = (text, tone = 'info') => setNote({ text, tone, phase: game?.phase });
  const reset = () => { setHistory([]); setSelected(null); setLinking(null); setNote(null); };

  function act(next, { keepSelection } = {}) {
    if (next === game) return false;
    setHistory(list => [...list.slice(-30), game]);
    setGame(next);
    setNote(null);
    if (!keepSelection) setSelected(null);
    return true;
  }
  const busy = () => {
    // Optional chaining matters: the React compiler reads closure dependencies during render.
    if (game?.phase !== 'running') return false;
    say('Visitors are on the move. Watch where they stop, then make changes.');
    return true;
  };
  function link(from, to) {
    if (busy() || act(toggleLink(game, from, to), { keepSelection: true })) return;
    const empty = [from, to].some(id => id !== 'users' && !game?.placed[id]);
    say(empty ? 'Put a building on both pads before you join them.' : 'Roads carry requests away from Visitors, never back to the gate.', 'bad');
  }
  function pickNode(id) {
    if (!game || won || busy()) return;
    if (linking) {
      if (!linking.from) { setLinking({ from: id }); setNote(null); }
      else if (linking.from === id) setLinking({ from: null });
      else { link(linking.from, id); setLinking({ from: null }); }
    } else if (id === 'users') {
      say('Visitors start here. Press Roads, then choose Visitors and the building they should reach first.');
    } else if (selected?.service) {
      act(place(game, id, selected.service));
    } else {
      setSelected(selected?.pad === id ? null : { pad: id });
      setNote(null);
    }
  }
  function pickService(id) {
    if (busy()) return;
    setLinking(null);
    if (selected?.pad) act(place(game, selected.pad, id));
    else {
      setSelected(selected?.service === id ? null : { service: id });
      setNote(null);
    }
  }
  function startTraffic() {
    const next = run(game);
    if (next === game) return;
    setSelected(null);
    setLinking(null);
    setNote(null);
    setGame(next);
  }
  function undo() {
    // Undo never refunds a hint.
    setGame({ ...past.at(-1), hintsUsed: game?.hintsUsed, failedRuns: game?.failedRuns });
    setHistory(past.slice(0, -1));
    setSelected(null);
    setNote(null);
  }
  function openLevel(id) {
    if (!isUnlocked(saved, id)) return;
    setProgress(saved);
    reset();
    setGame(createGame(id));
    setShownDistrict(id);
    onDistrict?.(id);
  }
  function openMap() {
    setProgress(saved);
    reset();
    setGame(null);
    setShownDistrict('');
    onDistrict?.('');
  }
  // Browser Back and Forward change the district from outside.
  if (district !== shownDistrict) {
    setShownDistrict(district);
    if (district !== (game?.levelId || '')) {
      setProgress(saved);
      reset();
      setGame(district && isUnlocked(saved, district) ? createGame(district) : null);
    }
  }

  const onPick = useEffectEvent(id => { if (game) pickNode(id); else openLevel(id); });

  useEffect(() => {
    const scene = createCityScene(host.current, overlay.current, { onPick: id => onPick(id), onUnavailable: () => setUnavailable(true),
      onRestored: () => { setUnavailable(false); setSceneKey(key => key + 1); },
    });
    engine.current = scene;
    // Reported from a timer so the effect body itself does not set state.
    const report = scene ? 0 : setTimeout(() => setUnavailable(true), 0);
    return () => { clearTimeout(report); scene?.dispose(); engine.current = null; };
  }, [sceneKey]);

  useEffect(() => {
    engine.current?.sync(game ? {
      mode: 'level', levelId: game.levelId, dark: darkMode, users: level.users, pads, frameNodes: [level.users, ...level.pads],
      placed: game.placed, links: game.links, requests: game.requests, jam: game.jam, incident, won,
      selected: selected?.pad, arming: selected?.service, linkMode: Boolean(linking), linkFrom: linking?.from,
      kiroAt: game.jam?.at || selected?.pad || linking?.from || pads.find(pad => !game.placed[pad.id])?.id || 'users',
    } : {
      mode: 'map', dark: darkMode, pads: [], placed: {}, links: [], requests: [],
      districts: LEVELS.map(entry => ({ id: entry.id, locked: !isUnlocked(saved, entry.id), landmark: LANDMARKS[entry.id] })),
    });
  });

  const playing = Boolean(game) && !won;
  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!document.hidden) setGame(state => state && tick(state, seconds));
    }, 50);
    return () => clearInterval(timer);
  }, [playing]);

  const stored = JSON.stringify(saved);
  useEffect(() => {
    try {
      const merged = Object.entries(JSON.parse(stored).stars)
        .reduce((all, [id, stars]) => recordWin(all, id, stars), loadProgress());
      window.localStorage.setItem(CITY_KEY, JSON.stringify(merged));
    } catch { /* storage blocked */ }
  }, [stored]);

  // Bring Kiro and the Run button back into view whenever the situation changes.
  const screen = game ? `${game.levelId}:${game.phase}` : 'map';
  useEffect(() => { if (sheet.current) sheet.current.scrollTop = 0; }, [screen]);
  const view = game ? `${game.levelId}:${won ? 'won' : 'play'}` : 'map';
  const lastView = useRef(view);
  useEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    heading.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    const synced = event => {
      if (event.key !== CITY_KEY) return;
      setProgress(current => Object.entries(readProgress(event.newValue).stars)
        .reduce((all, [id, stars]) => recordWin(all, id, stars), current));
    };
    window.addEventListener('storage', synced);
    return () => window.removeEventListener('storage', synced);
  }, []);

  const onKey = useEffectEvent(event => {
    if (event.key !== 'Escape' || !game) return;
    setSelected(null); setLinking(null); setNote(null);
  });
  useEffect(() => {
    const listener = event => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const message = (note?.phase === game?.phase && note) || game?.message || { text: 'Pick a district. Each one is a small AWS system you build as a living city.', tone: 'info' };
  const next = level && LEVELS[LEVELS.indexOf(level) + 1];
  const used = won ? [...new Set(Object.values(game.placed))] : [];
  let prompt = 'Choose a service, then a pad. Or choose a pad first.';
  if (linking) prompt = linking.from ? `Road from ${nameOf(linking.from)}. Now choose where requests go next.` : 'Road mode: choose where requests start, then where they go.';
  else if (selectedPad) prompt = `${selectedPad.label} is selected. Choose a service for it.`;
  else if (selected?.service) prompt = `${SERVICES[selected.service].short} is ready. Choose a pad.`;

  return <main className="cc" data-theme={darkMode ? 'dark' : 'light'} data-sky={incident ? 'storm' : darkMode ? 'night' : 'day'} aria-label="Cloud City">
    <header className="cc-top">
      {game
        ? <button type="button" className="cc-btn cc-back" onClick={openMap}><MapTrifoldIcon size={18} /> <span>Map</span></button>
        : <button type="button" className="cc-btn cc-back" onClick={onExit}><ArrowLeftIcon size={18} /> <span>Workshops</span></button>}
      <h1 ref={heading} tabIndex={-1}>{level ? level.title : 'Cloud City'}</h1>
      {game && <div className="cc-hud">
        <div className="cc-health" data-low={game.health < 40}>
          <span>City health</span>
          <meter min="0" max="100" low="40" value={game.health} aria-label="City health">{game.health}</meter>
          <b>{Math.round(game.health)}%</b>
        </div>
        <div><span>Served</span><b>{game.served}/{game.target}</b></div>
        <div data-low={game.dropped > 0}><span>Dropped</span><b>{game.dropped}</b></div>
      </div>}
    </header>

    <div className="cc-body">
      <div className="cc-stage">
        <div ref={host} className="cc-canvas" />
        <div ref={overlay} className="cc-overlay" hidden={unavailable}>
          {!game && LEVELS.map(entry => {
            const open = isUnlocked(saved, entry.id);
            return <button type="button" key={entry.id} className="cc-district" data-anchor={`district:${entry.id}`} data-locked={!open} disabled={!open} tabIndex={-1} aria-hidden="true" onClick={() => openLevel(entry.id)}>
              <strong>{!open && <LockSimpleIcon weight="fill" />}{entry.title}</strong>
              <Stars count={saved.stars[entry.id] || 0} />
            </button>;
          })}
          {game && nodeIds.map(id => <button type="button" key={`${level.id}-${id}`} className="cc-label" data-anchor={`node:${id}`} tabIndex={-1} aria-hidden="true"
            data-empty={id !== 'users' && !game.placed[id]} data-jam={game.jam?.at === id} data-on={selected?.pad === id || linking?.from === id} onClick={() => pickNode(id)}>
            {id !== 'users' && !game.placed[id] && <i>+</i>}{game.placed[id] || id === 'users' ? nameOf(id) : nameOf(id).replace(/ plot$/, '')}
          </button>)}
          {game?.jam && !won && <div key={`${level.id}-${game.jam.at}`} className="cc-bubble" data-anchor={`top:${game.jam.at}`}><span><em className="cc-bubble-full">{game.jam.reason}</em><em className="cc-bubble-short">Jammed!</em></span></div>}
        </div>
        {unavailable && <p className="cc-no3d" role="status">The 3D view isn't available on this device. The game controls still play the whole game.</p>}
        {incident && game.phase === 'incident' && game.failedRuns === game.failedBefore && <div key={level.id} className="cc-alarm" role="alert">Incident! The city needs a design change.</div>}
      </div>

      <div className="cc-sheet" ref={sheet}>
        <div className="cc-kiro" data-tone={message.tone}>
          <span className="cc-face" aria-hidden="true" />
          <div aria-live="polite"><b>Kiro</b><p>{message.text}</p></div>
        </div>

        {!game && <ul className="cc-districts">
          {LEVELS.map((entry, index) => {
            const open = isUnlocked(saved, entry.id);
            return <li key={entry.id}>
              <button type="button" disabled={!open} onClick={() => openLevel(entry.id)}>
                <span className="cc-number">{open ? index + 1 : <LockSimpleIcon weight="fill" />}</span>
                <span><strong>{entry.title}</strong><small>{open ? entry.goal : `Win ${LEVELS[index - 1]?.title} to unlock.`}</small></span>
                <Stars count={saved.stars[entry.id] || 0} />
              </button>
            </li>;
          })}
        </ul>}

        {playing && <>
          <p className="cc-goal"><b>Goal</b> {level.goal}</p>
          <div className="cc-actions" role="group" aria-label="City actions">
            <button type="button" className="cc-btn cc-run" onClick={startTraffic} disabled={game.phase === 'running'}><PlayIcon weight="fill" /> {game.phase === 'running' ? 'Running' : game.failedRuns ? 'Retry' : 'Run'}</button>
            <button type="button" className="cc-btn" disabled={game.phase === 'running'} aria-pressed={Boolean(linking)} onClick={() => { setLinking(linking ? null : { from: null }); setSelected(null); setNote(null); }}><PathIcon /> Roads</button>
            <button type="button" className="cc-btn" title="Using a hint costs a star" disabled={game.phase === 'running'} onClick={() => { setNote(null); setGame(takeHint(game)); }}><LightbulbIcon /> Hint</button>
            <button type="button" className="cc-btn" onClick={undo} disabled={!past.length || game.phase === 'running'}><ArrowCounterClockwiseIcon /> Undo</button>
          </div>
          <div className="cc-prompt">
            <p role="status">{prompt}</p>
            {selectedPad && game.placed[selectedPad.id] && <button type="button" className="cc-btn" onClick={() => act(remove(game, selectedPad.id))}><TrashIcon /> Remove</button>}
            {(selected || linking) && <button type="button" className="cc-btn" onClick={() => { setSelected(null); setLinking(null); }}>Done</button>}
          </div>

          <h2>Services <small className="cc-swipe">{level.palette.length} · swipe for more</small></h2>
          <ul className="cc-palette">
            {level.palette.map(id => <li key={id}>
              <button type="button" aria-pressed={selected?.service === id} onClick={() => pickService(id)}>
                <ServiceIcon id={id} />
                <span><strong>{SERVICES[id].short}</strong><small>{SERVICES[id].does}</small></span>
              </button>
            </li>)}
          </ul>

          <h2>{linking ? 'Connect' : 'Pads'}</h2>
          <ul className="cc-nodes">
            {nodeIds.map(id => {
              const pad = pads.find(entry => entry.id === id);
              return <li key={id}>
                <button type="button" aria-pressed={selected?.pad === id || linking?.from === id} data-jam={game.jam?.at === id} onClick={() => pickNode(id)}>
                  <strong>{pad ? pad.label : 'Visitors'}</strong>
                  <small>{id === 'users' ? 'Entry gate' : game.placed[id] ? SERVICES[game.placed[id]].name : 'Empty'}{game.jam?.at === id ? ', jammed' : ''}</small>
                </button>
              </li>;
            })}
          </ul>

          <h2>Roads</h2>
          {game.links.length ? <ul className="cc-roads">
            {game.links.map(([from, to]) => <li key={`${from}>${to}`}>
              <span>{nameOf(from)} <ArrowRightIcon aria-label="to" /> {nameOf(to)}</span>
              <button type="button" aria-label={`Remove road from ${nameOf(from)} to ${nameOf(to)}`} onClick={() => link(from, to)}><XIcon /></button>
            </li>)}
          </ul> : <p className="cc-empty">No roads yet. Press Roads to connect two places.</p>}
        </>}

        {won && <section className="cc-win" aria-label="District complete">
          <h2>District complete</h2>
          <Stars count={game.stars} />
          <h3>What you built and why</h3>
          <p>{level.recap}</p>
          <ul className="cc-built">
            {used.map(id => <li key={id}><ServiceIcon id={id} /><span><strong>{SERVICES[id].name}</strong><small>{SERVICES[id].does}</small></span></li>)}
          </ul>
          <ol className="cc-flow" aria-label="Request flow">
            {inFlowOrder(game.links).map(([from, to]) => <li key={`${from}>${to}`}>{nameOf(from)} <ArrowRightIcon aria-label="to" /> {nameOf(to)}</li>)}
          </ol>
          <p><a href={level.source} target="_blank" rel="noopener noreferrer">AWS documentation for this design <ArrowSquareOutIcon /></a></p>
          <h3>Build it for real</h3>
          <ul className="cc-workshops">
            {relatedWorkshops(level, used).map(workshop => <li key={workshop.id}>
              <a href={workshop.url} target="_blank" rel="noopener noreferrer">{workshop.title} <ArrowSquareOutIcon /></a>
            </li>)}
          </ul>
          <div className="cc-actions">
            {next && <button type="button" className="cc-btn cc-run" onClick={() => openLevel(next.id)}>Next district <ArrowRightIcon /></button>}
            <button type="button" className="cc-btn" onClick={() => openLevel(level.id)}><ArrowCounterClockwiseIcon /> Play again</button>
            <button type="button" className="cc-btn" onClick={openMap}><MapTrifoldIcon /> Island map</button>
          </div>
        </section>}
      </div>
    </div>
  </main>;
}
