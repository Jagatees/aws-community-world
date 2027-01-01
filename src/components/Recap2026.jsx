import { useEffect, useRef, useState } from 'react';
import { geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/land-110m.json';
import './Recap2026.css';

// Fixed historical figures. Later directory refreshes must not change the recap.
// March 29 and September 2 come from community-growth-history.json. Year-end
// counts use the last 2026 revision (6bad112). Each entry counts one listing.
const directories = [
  ['AWS Heroes', 262, 259],
  ['Community Builders', 2494, 3042],
  ['User Groups', 608, 624],
  ['Student Builder Groups', 623, 1626],
];
const number = n => n.toLocaleString('en-US');
const total = column => directories.reduce((sum, row) => sum + row[column], 0);
const opening = total(1);
const closing = total(2);
const chapters = [
  {
    date: 'March — December', headline: '2026', title: 'AWS Globe Recap',
    copy: 'Our first year, from the first pin to the last update.',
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
  {
    date: 'December 31', headline: number(closing), title: 'Listings at year-end',
    copy: 'Four directories. ' + number(closing - opening) + ' more listings than in March. Thanks for putting your community on the map.',
    colors: ['#291357', '#e2ff55', '#ff89ba'], art: 'finish',
  },
];
const land = feature(atlas, atlas.objects.land);
const grid = geoGraticule10();
const duration = 7500;
const shareUrl = new URL('#recap-2026', window.location.origin + window.location.pathname).href;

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

export default function Recap2026({ onClose }) {
  const dialog = useRef(null);
  const progress = useRef(null);
  const touch = useRef(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden, setHidden] = useState(document.hidden);
  const [share, setShare] = useState('');
  const chapter = chapters[index];
  const final = index === chapters.length - 1;
  const stopped = paused || hidden || final;
  const [bg, ink, accent] = chapter.colors;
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
  }, [index]);
  useEffect(() => {
    progress.current?.getAnimations().forEach(a => stopped ? a.pause() : a.play());
  }, [index, stopped]);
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
        if (event.target.tagName === 'INPUT') return;
        if (event.key === 'ArrowRight' && !final) next();
        if (event.key === 'ArrowLeft') previous();
      }}>
      <nav aria-label="Recap chapters">
        {chapters.map((item, i) =>
          <button key={item.art} type="button" aria-label={item.title} aria-current={i === index ? 'step' : undefined}
            onClick={() => setIndex(i)}><span>{i === index && !final && <i ref={progress} />}</span></button>)}
      </nav>
      <div className="recap-tools">
        <strong>AWS Globe <span> / 2026</span></strong>
        {share === 'manual' ? <input aria-label="Recap link" readOnly value={shareUrl} onFocus={e => e.target.select()} autoFocus /> :
          <button type="button" onClick={copyLink} aria-live="polite">{share || 'Copy link'}</button>}
        {!final && <button type="button" aria-label={paused ? 'Play recap' : 'Pause recap'} onClick={() => setPaused(!paused)}>{paused ? '▶' : 'Ⅱ'}</button>}
        <button type="button" aria-label="Close recap" onClick={onClose}>✕</button>
      </div>
      <div className="recap-stage" key={index}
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
          <h2><b>{chapter.headline}</b>{chapter.title}</h2>
          <p>{chapter.copy}</p>
          {final && <small>Counts reflect directory coverage. A new listing can represent an existing person or group.</small>}
        </div>
        <div className="recap-art"><Artwork art={chapter.art} paused={stopped} /></div>
      </div>
      <div className="recap-controls">
        <button type="button" aria-label="Previous chapter" disabled={!index} onClick={previous}>←</button>
        <span>0{index + 1} / 0{chapters.length}</span>
        <button type="button" onClick={next}>{final ? 'Replay ↻' : 'Next →'}</button>
      </div>
    </dialog>
  );
}
