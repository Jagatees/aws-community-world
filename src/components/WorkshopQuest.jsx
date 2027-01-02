import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwiseIcon, ArrowLeftIcon, ArrowRightIcon, ArrowSquareOutIcon, CameraIcon, ChartBarIcon,
  CheckCircleIcon, CheckIcon, HeartIcon, PlanetIcon, PlayIcon, ShootingStarIcon, StarIcon, TicketIcon, XIcon,
} from '@phosphor-icons/react';
import './WorkshopQuest.css';
import { createQuestScene } from '../utils/workshopQuestScene';
import { createFireworks } from '../utils/workshopFireworks';
import catalog from '../data/workshops.json';
import icons from '../data/aws-service-icons.json';
import { CHALLENGES, challengeWorkshops, practiceRun, workshopBrief } from '../utils/workshopPlay';

const services = new Map(catalog.services.map(s => [s.id, s.name]));
const art = { camera: CameraIcon, tickets: TicketIcon, stats: ChartBarIcon };
const short = id => id === 'amazon-s3' ? 'Amazon S3' : services.get(id) || id;

function Device({ quest, engine, progress, sample, unavailable }) {
  const area = useRef(null), drag = useRef(null);
  const DeviceIcon = art[quest.id];
  useEffect(() => {
    if (!unavailable) engine.current?.showQuest({ createQuestScene, quest, progress, area: area.current, sample });
  }, [quest, engine, progress, sample, unavailable]);
  useEffect(() => {
    const world = engine.current;
    return () => world?.showQuest(null);
  }, [engine]);
  const rotate = angle => engine.current?.rotateQuest(angle);
  return <div className="quest-display">
    <div className="quest-model" ref={area} role="img" aria-label={quest.title + ' model, ' + progress + ' of 3 services connected'}
      onPointerDown={event => {
        if (unavailable) return;
        drag.current = event.clientX;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (drag.current == null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        rotate((event.clientX - drag.current) * .012); drag.current = event.clientX;
      }}
      onLostPointerCapture={() => { drag.current = null; }}>
      {unavailable && <DeviceIcon weight="duotone" />}
    </div>
    {!unavailable && <div className="quest-rotate">
      <button type="button" aria-label="Rotate model left" onClick={() => rotate(-.42)}><ArrowLeftIcon /></button>
      <span>Drag to rotate</span>
      <button type="button" aria-label="Rotate model right" onClick={() => rotate(.42)}><ArrowRightIcon /></button>
    </div>}
    <ol key={sample.title} className="quest-chain" aria-label="Services connected">
      {quest.steps.map(({ answer }, i) => <li key={answer} data-connected={i < progress} aria-current={i === progress ? 'step' : undefined}>
        {i < progress ? <><img src={icons[answer]?.src} width="32" height="32" alt="" /><span>{short(answer)}</span></>
          : <><b>{i + 1}</b><span>{i === progress ? 'Connect next' : 'Next step'}</span></>}
      </li>)}
    </ol>
  </div>;
}

function SkyShow({ engine, unavailable, back }) {
  const canvas = useRef(null), show = useRef(null), heading = useRef(null);
  const [kind, setKind] = useState(0);
  useEffect(() => {
    const world = engine.current;
    world?.showSky(true);
    const fireworks = createFireworks(canvas.current);
    show.current = fireworks;
    heading.current.focus({ preventScroll: true });
    return () => { fireworks.dispose(); world?.showSky(false); };
  }, [engine]);
  const launch = event => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    show.current.launch(kind, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  };
  return <section className={'quest-show' + (unavailable ? ' is-flat' : '')} role="dialog" aria-modal="true" aria-label="Carnival sky show"
    onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); back(); }
    }}>
    <canvas aria-hidden="true" ref={canvas} onPointerDown={launch} />
    <div className="sky-title"><h2 tabIndex={-1} ref={heading}>All three stamps earned!</h2><p>Tap the sky or choose a firework.</p></div>
    <button type="button" className="sky-back" aria-label="Back to quests" onClick={back}><XIcon /></button>
    <div className="sky-pads" role="group" aria-label="Launch a firework">
      {['Star', 'Heart', 'Orbit'].map((name, i) => {
        const Icon = [StarIcon, HeartIcon, PlanetIcon][i];
        return <button type="button" aria-pressed={kind === i} key={name} onClick={() => {
          setKind(i); show.current.launch(i, [.5, .26, .74][i], [.30, .41, .39][i]);
        }}><Icon weight="fill" />{name}</button>;
      })}
    </div>
  </section>;
}

export default function WorkshopQuest({ engine, passport, onPreview, onClose, unavailable, previewing }) {
  const [quest, setQuest] = useState(() => CHALLENGES.find(entry => !passport.data.stamps.includes(entry.id)) || CHALLENGES[0]);
  const [step, setStep] = useState(0), [choice, setChoice] = useState(null);
  const [show, setShow] = useState(false);
  const allEarned = passport.data.stamps.length === CHALLENGES.length;
  const [turn, setTurn] = useState(0);
  const sample = useMemo(() => practiceRun(quest.id, turn), [quest.id, turn]);
  const heading = useRef(null), next = useRef(null), body = useRef(null);
  const task = quest.steps[step], success = choice === task?.answer, won = !task;
  const progress = step + Number(success);
  const nextQuest = CHALLENGES[(CHALLENGES.indexOf(quest) + 1) % CHALLENGES.length];
  const start = item => { setQuest(item); setChoice(null); setStep(0); setTurn(0); };
  const choose = id => {
    if (success) return;
    setChoice(id);
    if (id === task.answer && step === quest.steps.length - 1) passport.record('stamps', quest.id);
  };
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    body.current?.scrollTo(0, 0);
  }, [step, quest, show]);
  useEffect(() => {
    if (success) next.current?.focus({ preventScroll: true });
    if (choice) next.current?.scrollIntoView({ block: 'nearest' });
  }, [choice, success]);
  if (show) return <SkyShow engine={engine} unavailable={unavailable} back={() => setShow(false)} />;
  return <section hidden={previewing} className={'world-quest' + (unavailable ? ' is-flat' : '')} role="dialog" aria-modal="true" aria-label="Cloud quests" style={{ '--quest': quest.color }}>
    <div className="quest-header">
      <div role="group" aria-label="Choose a quest">
        {CHALLENGES.map(entry => {
          const Icon = art[entry.id];
          return <button type="button" key={entry.id} aria-label={entry.title} aria-pressed={quest === entry} onClick={() => { if (quest !== entry) start(entry); }}>
            <Icon weight="duotone" /><span>{entry.title}</span>
            {passport.data.stamps.includes(entry.id) && <StarIcon weight="fill" aria-label="Stamp earned" />}
          </button>;
        })}
      </div>
      {allEarned && <button type="button" className="sky-open" onClick={() => setShow(true)} aria-label="Launch sky show" title="Launch sky show"><ShootingStarIcon weight="fill" /><span>Sky show</span></button>}
      <button type="button" className="quest-close" onClick={onClose} aria-label="Close quests"><XIcon /></button>
    </div>
    <Device quest={quest} engine={engine} progress={progress} sample={sample} unavailable={unavailable} />
    <article ref={body} className="quest-content" tabIndex={0}>
      <div className="quest-kicker"><span>{quest.topic}</span><span><StarIcon weight="fill" /> {passport.data.stamps.length}/{CHALLENGES.length} stamps</span></div>
      <h2 ref={heading} tabIndex={-1}>{won ? 'Stamp earned' : quest.title}</h2>
      {!won && <p>{quest.goal}</p>}
      {task ? <>
        <div className="quest-step-label">Step {step + 1} of {quest.steps.length}</div>
        <h3>{task.prompt}</h3>
        <div className="quest-options">
          {task.choices.map(id => <button key={id} type="button" data-answer={id} disabled={success} data-result={choice === id ? success ? 'right' : 'wrong' : undefined} onClick={() => choose(id)}>
            {icons[id] && <img width="32" height="32" src={icons[id].src} alt="" />}
            <span>{short(id)}</span>{choice === id ? success ? <CheckIcon /> : <XIcon /> : <ArrowRightIcon />}
          </button>)}
        </div>
        <div role="status" className="quest-feedback" data-success={success}>
          {choice && <p ref={success ? undefined : next}><strong>{success ? 'Connected. ' : 'Try again. '}</strong>{success ? task.why : task.hints[task.choices.indexOf(choice)]}</p>}
        </div>
        {success && <button type="button" className="quest-next" ref={next} onClick={() => { setChoice(null); setStep(step + 1); }}>
          {step + 1 === quest.steps.length ? 'See your result' : 'Next step'} <ArrowRightIcon />
        </button>}
        <small>Practice here without an AWS account. No resources are created.</small>
      </> : <>
        <div className="quest-won"><CheckCircleIcon weight="fill" />{quest.title} · {passport.temporary ? 'Session only' : 'Saved in this browser'}</div>
        {allEarned ? <button type="button" className="sky-reward" onClick={() => setShow(true)}>
          <ShootingStarIcon weight="fill" /> All three stamps! Play the sky show <ArrowRightIcon />
        </button> : <small>Earn all three stamps to unlock the carnival sky show.</small>}
        <div className="quest-trial">
          <div role="status" aria-atomic="true">
            <small>Local simulation · Sample data</small>
            <h3>{sample.title}</h3>
            <p>{sample.detail}</p>
          </div>
          <button type="button" onClick={() => setTurn(current => current + 1)}>
            <PlayIcon weight="fill" />{sample.action}
          </button>
        </div>
        <div className="quest-finish">
          <button type="button" className="quest-next" aria-label={`Next quest, ${nextQuest.title}`} onClick={() => start(nextQuest)}>{nextQuest.title} <ArrowRightIcon /></button>
          <button type="button" aria-label="Replay quest" onClick={() => start(quest)}><ArrowClockwiseIcon /> Replay</button>
        </div>
        <h3>Try a related workshop</h3>
        <div className="quest-related">
          {challengeWorkshops(quest, catalog.workshops).map(item => <button type="button" key={item.id} onClick={() => onPreview(item)}>
            <span>{item.title}<small>{workshopBrief(item)}</small></span><ArrowRightIcon />
          </button>)}
        </div>
        <a href={quest.source} target="_blank" rel="noopener noreferrer">Read the AWS guide <ArrowSquareOutIcon /></a>
      </>}
    </article>
  </section>;
}
