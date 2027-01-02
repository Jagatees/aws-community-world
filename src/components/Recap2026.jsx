import { useEffect, useMemo, useRef, useState } from 'react';
import { geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/land-110m.json';
import './Recap2026.css';

import { SpeakerHighIcon, SpeakerSlashIcon } from '@phosphor-icons/react';
import { buildInsights, directories, regions } from '../utils/recap2026';

const number = n => n.toLocaleString('en-US');
const total = column => directories.reduce((sum, row) => sum + row[column], 0);
const opening = total(1);
const closing = total(2);
const globalChapters = [
  {
    date: 'March — December', headline: '2026', title: 'AWS Globe Recap',
    copy: 'Our first year, from launch to year-end. Pick a country above for its own story.',
    colors: ['#23115c', '#e2ff55', '#ff719e'], art: 'world',
  },
  {
    date: 'March 28–29', headline: number(opening), title: 'Listings at launch',
    copy: 'AWS Globe began on March 28. By the next day, four directories shared one map.',
    colors: ['#ffae40', '#191337', '#ffecbf'], art: 'start',
  },
  {
    date: 'May 10 → June 4', headline: 'Kiro', title: 'A new community',
    copy: 'Two Kiro Ambassador profiles landed in May. In June, the new Kiro events feed opened with 17 listings.',
    colors: ['#a994ff', '#190f3b', '#e2ff55'], art: 'kiro',
  },
  {
    date: 'August 22', headline: '5 cities', title: 'One Saturday',
    copy: 'Five AWS Community Days shared a date, from the Philippines to Brazil.',
    colors: ['#fd6685', '#200e40', '#ffedb1'], art: 'ticket',
  },
  {
    date: 'September 2', headline: '3,036', title: 'Community Builders',
    copy: 'The directory had grown by 542 profiles since March. The new Insights dashboard let everyone explore the numbers.',
    colors: ['#072f38', '#a1ffbc', '#ffe55a'], art: 'builders',
  },
  {
    date: 'October 22', headline: '100', title: 'Stickers to collect',
    copy: 'The community scrapbook opened with AWS and Kiro stickers. Even the coding duck got a spot.',
    colors: ['#fce8b5', '#371560', '#ff795e'], art: 'stickers',
  },
  {
    date: 'November 23', headline: '751 hrs', title: 'Time to learn',
    copy: 'Our catalog listed 207 workshops. Add up their durations and you could learn for 31 days and 7 hours straight.',
    colors: ['#16225c', '#70f3fe', '#ff8c46'], art: 'clock',
  },
  {
    date: 'December', headline: '+1,003', title: 'Student Builder Groups',
    copy: 'The student directory grew from 623 listings in March to 1,626 by December. That’s more than double.',
    colors: ['#dfff59', '#142e25', '#ff825b'], art: 'students',
  },
  ...buildInsights(),
  {
    date: 'December 27', headline: number(closing), title: 'Listings at year-end',
    copy: 'Four directories. ' + number(closing - opening) + ' more listings than in March. Thanks for putting your community on the map.',
    colors: ['#291357', '#e2ff55', '#ff89ba'], art: 'finish',
  },
];
const land = feature(atlas, atlas.objects.land);
const grid = geoGraticule10();
const pad = n => String(n).padStart(2, '0');

function Chart({ caption, rows, columns }) {
  if (columns) return <figure className="recap-chart">
    <table>
      <caption>{caption}</caption>
      <thead><tr>{columns.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(([label, ...values]) => (
        <tr key={label}>
          <th scope="row">{label}</th>
          {values.map((value, i) => <td key={columns[i + 1]}>{typeof value === 'number' ? number(value) : value}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </figure>;
  const max = Math.max(1, ...rows.map(([, n]) => typeof n === 'number' ? n : 0));
  return <figure className="recap-chart">
    <figcaption>{caption}</figcaption>
    <dl>{rows.map(([label, value], i) => (
      <div key={i}>
        <dt>{label}</dt>
        <dd>{typeof value === 'number' ? number(value) : value}</dd>
        {typeof value === 'number' && <i aria-hidden="true" style={{ width: value / max * 100 + '%' }} />}
      </div>
    ))}</dl>
  </figure>;
}

function World({ paused }) {
  const ref = useRef(null);
  const angle = useRef(-35);
  useEffect(() => {
    const ctx = ref.current.getContext('2d');
    if (!ctx) return;
    const projection = geoOrthographic().translate([320, 320]).scale(313);
    const path = geoPath(projection, ctx);
    let frame;
    let last;
    function paint(now) {
      if (!paused) frame = requestAnimationFrame(paint);
      if (last && now - last < 40) return;
      angle.current += Math.min(now - (last ?? now), 80) * .012;
      last = now;
      projection.rotate([angle.current, -14, -18]);
      ctx.clearRect(0, 0, 640, 640);
      ctx.fillStyle = '#20104d';
      ctx.strokeStyle = '#dfff59';
      ctx.lineWidth = 7;
      ctx.beginPath();
      path({ type: 'Sphere' });
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ddff5590';
      ctx.beginPath();
      path(grid);
      ctx.stroke();
      ctx.fillStyle = '#e2ff55';
      ctx.beginPath();
      path(land);
      ctx.fill();
    }
    paint(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [paused]);
  return <canvas ref={ref} width="640" height="640" aria-hidden="true" />;
}

function Burst() {
  return <svg className="recap-burst" viewBox="-100 -100 200 200" aria-hidden="true">
    {Array.from({ length: 24 }, (_, i) => <path key={i} transform={`rotate(${i * 15})`} d="M-1 0 -5 -99 5 -99 1 0Z" />)}
  </svg>;
}

function Artwork({ art, paused }) {
  if (art === 'world') return <div className="recap-world"><Burst /><World paused={paused} /><i>✦</i></div>;
  if (art === 'start' || art === 'finish') return (
    <div className="recap-totals">
      {directories.map(([name, first, last]) => <div key={name}>
        <span>{name}</span><strong>{number(art === 'start' ? first : last)}</strong>
      </div>)}
    </div>
  );
  if (art === 'kiro') return <div className="recap-discs">
    <div><b>02</b>Ambassadors</div><div><b>17</b>Events</div>
  </div>;
  if (art === 'ticket') return <div className="recap-ticket">
    <b>COMMUNITY DAY <span>22 AUG</span></b>
    {['Manila', 'Singapore', 'Ottawa', 'Tulsa', 'Belo Horizonte'].map((city, i) =>
      <div key={city}><small>0{i + 1}</small>{city}</div>)}
    <i />
  </div>;
  if (art === 'stickers') return <div className="recap-stickers" aria-hidden="true">
    <Burst />
    {['space-corgi', 'boba-buddy', 'coding-duck'].map(name =>
      <img key={name} alt="" src={`/scrapbook/stickers/${name}.webp`} />)}
  </div>;
  if (art === 'clock') return <div className="recap-clock" aria-hidden="true"><Burst /><div><i /><b /></div></div>;
  const builders = art === 'builders';
  const values = builders ? [2494, 3036] : [623, 1626];
  return <div className="recap-bars">
    {values.map((v, i) => <div key={v} style={{ height: (v / values[1] * 90) + '%' }}>
      <b>{number(v)}</b><span>{i ? builders ? 'SEP' : 'DEC' : 'MAR'}</span>
    </div>)}
  </div>;
}

export default function Recap2026({ onClose, initialCountry }) {
  const dialog = useRef(null);
  const progress = useRef(null);
  const touch = useRef(null);
  const audio = useRef(null);
  const [music, setMusic] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);
  const [country, setCountry] = useState(regions.some(([code]) => code === initialCountry) ? initialCountry : '');
  const chapters = useMemo(() => country ? buildInsights(country) : globalChapters, [country]);
  const shareUrl = new URL('#recap-2026' + (country ? '/' + country : ''), window.location.origin + window.location.pathname).href;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden, setHidden] = useState(document.hidden);
  const [share, setShare] = useState('');
  const chapter = chapters[index];
  const duration = chapter.rows ? 13000 : 8500;
  const final = index === chapters.length - 1;
  const stopped = paused || hidden || final;
  const [bg, ink, accent] = chapter.colors;
  function changeCountry(event) {
    const code = event.target.value;
    setCountry(code);
    setIndex(0);
    setShare('');
    const url = new URL(window.location.href);
    url.hash = 'recap-2026' + (code ? '/' + code : '');
    window.history.replaceState(window.history.state, '', url);
  }
  useEffect(() => {
    const player = audio.current;
    if (!music || hidden || final) return;
    let active = true;
    player.volume = 0.42;
    player.play().catch(() => {
      if (active) {
        setMusic(false);
        setAudioFailed(true);
      }
    });
    return () => {
      active = false;
      player.pause();
    };
  }, [music, hidden, final]);
  function next() { setIndex(i => (i + 1) % chapters.length); }
  function previous() { setIndex(i => Math.max(0, i - 1)); }
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const reduce = () => { if (motion.matches) setPaused(true); };
    const visibility = () => setHidden(document.hidden);
    motion.addEventListener('change', reduce);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      motion.removeEventListener('change', reduce);
      document.removeEventListener('visibilitychange', visibility);
      node.close();
    };
  }, []);
  useEffect(() => {
    const bar = progress.current;
    if (!bar) return;
    const animation = bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration, fill: 'both' });
    animation.onfinish = () => setIndex(i => Math.min(i + 1, chapters.length - 1));
    return () => { animation.onfinish = null; animation.cancel(); };
  }, [index, chapters, duration]);
  useEffect(() => {
    progress.current?.getAnimations().forEach(a => stopped ? a.pause() : a.play());
  }, [index, stopped, chapters]);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShare('Link copied');
    } catch {
      setShare('manual');
      setPaused(true);
    }
  }
  return (
    <dialog ref={dialog} className="recap26" aria-label="AWS Globe Recap 2026"
      style={{ '--paper': bg, '--ink': ink, '--pop': accent }}
      data-paused={paused || hidden} onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.target.matches('input, select')) return;
        if (event.key === 'ArrowRight' && !final) next();
        if (event.key === 'ArrowLeft') previous();
      }}>
      <nav aria-label="Recap chapters">
        {chapters.map((item, i) =>
          <button key={item.title} type="button" aria-label={item.title} aria-current={i === index ? 'step' : undefined}
            onClick={() => setIndex(i)}><span>{i === index && !final && <i ref={progress} />}</span></button>)}
      </nav>
      <div className="recap-tools">
        <strong>AWS Globe <span> / 2026</span></strong>
        <select aria-label="Recap country or territory" value={country} onChange={changeCountry}>
          <option value="">Global</option>
          {regions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        {share === 'manual' ? <input aria-label="Recap link" readOnly value={shareUrl} onFocus={e => e.target.select()} autoFocus /> :
          <button type="button" onClick={copyLink} aria-live="polite">{share || 'Copy link'}</button>}
        <audio ref={audio} loop preload="none" src="/audio/recap-2026.mp3" />
        {!final && <button type="button" className="recap-sound"
          title={music ? 'Mute music' : 'Play music'} aria-label={music ? 'Mute music' : 'Play music'}
          onClick={() => { setAudioFailed(false); setMusic(!music); }}>
          {music ? <SpeakerHighIcon size={20} /> : <SpeakerSlashIcon size={20} />}
        </button>}
        {audioFailed && <span role="status">Music unavailable</span>}
        {!final && <button type="button" aria-label={paused ? 'Play recap' : 'Pause recap'} onClick={() => setPaused(!paused)}>{paused ? '▶' : 'Ⅱ'}</button>}
        <button type="button" aria-label="Close recap" onClick={onClose}>✕</button>
      </div>
      <div className="recap-stage" key={country + index} data-chart={Boolean(chapter.rows)}
        onTouchStart={e => { touch.current = e.touches[0]; }}
        onTouchEnd={e => {
          if (!touch.current) return;
          const dx = e.changedTouches[0].clientX - touch.current.clientX;
          const dy = e.changedTouches[0].clientY - touch.current.clientY;
          touch.current = null;
          if (Math.abs(dx) < 45 || Math.abs(dx) <= Math.abs(dy)) return;
          if (dx > 0) previous();
          else if (!final) next();
        }}>
        <div className="recap-copy" aria-live="polite">
          <p>{chapter.date}</p>
          <h2><b data-long={chapter.headline.length > 5}>{chapter.headline}</b>{' '}{chapter.title}</h2>
          <p>{chapter.copy}</p>
          {chapter.note && <small>{chapter.note}</small>}
          {final && !country && <small>Counts reflect directory coverage. A new listing can represent an existing person or group.</small>}
        </div>
        <div className="recap-art">{chapter.rows ? <Chart caption={chapter.caption} rows={chapter.rows} columns={chapter.columns} /> : <Artwork art={chapter.art} paused={stopped} />}</div>
      </div>
      <div className="recap-controls">
        <button type="button" aria-label="Previous chapter" disabled={!index} onClick={previous}>←</button>
        <span>{pad(index + 1)} / {pad(chapters.length)}</span>
        <button type="button" onClick={next}>{final ? 'Replay ↻' : 'Next →'}</button>
      </div>
    </dialog>
  );
}
