import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './ExperimentalHeroDex.css';
import { getMemberCountry, getMemberCountryFlagUrl, getMemberImage } from '../utils/memberMarkers';
import NewMemberBadge from './NewMemberBadge';

const SOCIAL_LABELS = {
  linkedin: 'LinkedIn',
  github: 'GitHub',
  x: 'X',
  youtube: 'YouTube',
  blog: 'Blog',
  website: 'Website',
  devto: 'DEV',
  facebook: 'Facebook',
  repost: 'Repost',
};

const AWS_HERO_PLACEHOLDER_URL = 'https://d1.awsstatic.com/getting-started-guides/new-heros-nov-2022/AWS-Heroes%20program-community-heroes_logo_dark.efe13e0d50fdf64d8a4524bf876d79a64dd82488.png';
const COMMUNITY_BUILDER_LOGO_URL = 'https://3sky.github.io/awscb-content-catalog/Logo.png';
const STUDENT_BUILDER_LOGO_URL = '/student-builder-group-logo.png';
const AUTO_ORBIT_SPEED = 0.00012;
const SCAN_EXIT_DURATION = 180;
const SCAN_ENTER_DURATION = 360;

function wrapIndex(index, length) {
  if (!length) return 0;
  return ((index % length) + length) % length;
}

function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function recordNumber(hero, members) {
  const index = members.findIndex((member) => member.id === hero?.id);
  return String(Math.max(0, index) + 1).padStart(3, '0');
}

function LeaderAvatar({ leader }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = leader.imageUrl;
  const showImage = imageUrl && !imageUrl.includes('default-avatar') && !failed;

  return showImage ? (
    <img decoding="async"
      className="hero-scan__leader-avatar"
      src={imageUrl}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="hero-scan__leader-avatar hero-scan__leader-avatar--fallback" aria-hidden="true">
      {initials(leader.name)}
    </span>
  );
}

function SocialChannels({ links, compact = false }) {
  const entries = Object.entries(links ?? {}).filter(([, url]) => Boolean(url));
  if (!entries.length) return null;

  return (
    <div className={`hero-scan__channels ${compact ? 'hero-scan__channels--compact' : ''}`}>
      {entries.map(([network, url]) => (
        <a key={network} href={url} target="_blank" rel="noopener noreferrer">
          <span>{SOCIAL_LABELS[network] ?? network}</span><i>↗</i>
        </a>
      ))}
    </div>
  );
}

const CATEGORY_CONFIG = {
  'golden-jackets': {
    eyebrow: 'AWS community // golden jackets', title: 'Golden Jacket archive',
    description: 'A growing directory of publicly documented recipients, including alumni.', singular: 'Golden Jacket recipient', plural: 'golden jacket recipients',
    filterLabel: 'source', filterValue: (member) => member.tag,
  },
  'aws-ambassadors': {
    eyebrow: 'AWS partners // ambassadors', title: 'AWS Ambassador archive',
    description: 'Meet AWS Ambassadors from the global partner community.', singular: 'AWS Ambassador', plural: 'AWS ambassadors',
    filterLabel: 'specialty', filterValue: (member) => member.tag,
  },
  heroes: {
    eyebrow: 'AWS community // heroes', title: 'Hero archive',
    description: 'Rotate the vault. Open a tile to scan a hero record.', singular: 'AWS Hero', plural: 'heroes',
    filterLabel: 'hero type', filterValue: (member) => member.heroType, fallbackLogo: AWS_HERO_PLACEHOLDER_URL,
  },
  'community-builders': {
    eyebrow: 'AWS community // community builders', title: 'Builder archive',
    description: 'Explore Community Builders from around the world.', singular: 'Community Builder', plural: 'community builders',
    filterLabel: 'specialty', filterValue: (member) => member.specialization || member.tag, fallbackLogo: COMMUNITY_BUILDER_LOGO_URL,
  },
  'user-groups': {
    eyebrow: 'AWS community // user groups', title: 'User group archive',
    description: 'Browse AWS User Groups by country and city.', singular: 'AWS User Group', plural: 'user groups',
    filterLabel: '', filterValue: () => '',
  },
  'cloud-clubs': {
    eyebrow: 'AWS community // student builders', title: 'Student Builder archive',
    description: 'Discover student-led AWS communities worldwide.', singular: 'Student Builder Group', plural: 'student builder groups',
    filterLabel: '', filterValue: () => '', fallbackLogo: STUDENT_BUILDER_LOGO_URL,
  },
  'kiro-ambassadors': {
    eyebrow: 'Kiro community // ambassadors', title: 'Kiro Ambassador archive',
    description: 'Meet the Kiro Ambassadors representing the community.', singular: 'Kiro Ambassador', plural: 'Kiro ambassadors',
    filterLabel: '', filterValue: () => '', fallbackLogo: '/kiro-ambassador-icon.svg',
  },
};

function Portrait({ hero, category, config, eager = false }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const [failedFlagUrl, setFailedFlagUrl] = useState(null);
  const [loadedUrl, setLoadedUrl] = useState(null);
  const [placeholderFailed, setPlaceholderFailed] = useState(false);
  const imageUrl = getMemberImage(hero);
  const imageLoaded = loadedUrl === imageUrl;

  if (!imageUrl || failedUrl === imageUrl) {
    const countryFlagUrl = category === 'user-groups'
      ? getMemberCountryFlagUrl(hero)
      : '';
    const showCountryFlag = countryFlagUrl && failedFlagUrl !== countryFlagUrl;

    return (
      <span className="hero-dex__placeholder">
        {showCountryFlag ? (
          <img decoding="async"
            className="hero-dex__flag"
            src={countryFlagUrl}
            alt={`${getMemberCountry(hero)} flag`}
            loading={eager ? 'eager' : 'lazy'}
            draggable="false"
            onError={() => setFailedFlagUrl(countryFlagUrl)}
          />
        ) : placeholderFailed || !config.fallbackLogo ? (
          <span className="hero-dex__initials">{initials(hero?.name)}</span>
        ) : (
          <img decoding="async"
            className="hero-dex__placeholder-logo"
            src={config.fallbackLogo}
            alt=""
            loading="eager"
            draggable="false"
            onError={() => setPlaceholderFailed(true)}
          />
        )}
        {!showCountryFlag && <strong>{config.singular.toUpperCase()}</strong>}
      </span>
    );
  }

  return (
    <span className={`hero-dex__portrait ${imageLoaded ? 'hero-dex__portrait--loaded' : ''}`}>
      <span className="hero-dex__image-loader" aria-hidden="true">
        <span className="hero-dex__image-loader-mark">AWS</span>
      </span>
      <img decoding="async"
        className="hero-dex__portrait-image"
        src={imageUrl}
        alt={`${hero.name} leader`}
        loading={eager ? 'eager' : 'lazy'}
        draggable="false"
        onLoad={() => setLoadedUrl(imageUrl)}
        onError={() => setFailedUrl(imageUrl)}
      />
    </span>
  );
}

export default function IconArchiveScene({ category = 'heroes', members, loading, darkMode }) {
  const [rotation, setRotation] = useState(0);
  const [selectedHero, setSelectedHero] = useState(null);
  const [scanTransition, setScanTransition] = useState(null);
  const [query, setQuery] = useState('');
  const config = CATEGORY_CONFIG[category] ?? CATEGORY_CONFIG.heroes;
  const rotationRef = useRef(0);
  const targetRotationRef = useRef(0);
  const animationFrameRef = useRef(null);
  const wheelSnapTimerRef = useRef(null);
  const autoOrbitFrameRef = useRef(null);
  const autoOrbitLastTimeRef = useRef(null);
  const autoOrbitEnabledRef = useRef(false);
  const carouselHoveredRef = useRef(false);
  const scanTransitionTimerRef = useRef(null);
  const dragStateRef = useRef(null);
  const dragDistance = useRef(0);
  const suppressClickRef = useRef(false);

  const filteredHeroes = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return members.filter((member) => {
      if (!normalizedQuery) return true;
      return [member.name, config.filterValue(member), member.location, member.organization, member.role]
        .filter(Boolean)
        .some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [config, members, query]);
  const columnCount = Math.ceil(filteredHeroes.length / 3);
  const activeColumn = columnCount ? wrapIndex(Math.round(rotation), columnCount) : 0;
  const activeRecordIndex = filteredHeroes.length
    ? Math.min(activeColumn * 3 + 1, filteredHeroes.length - 1)
    : 0;

  const animateRotation = useCallback(() => {
    if (animationFrameRef.current !== null) return;

    const tick = () => {
      const distance = targetRotationRef.current - rotationRef.current;
      const nextRotation = Math.abs(distance) < 0.001
        ? targetRotationRef.current
        : rotationRef.current + distance * 0.14;

      rotationRef.current = nextRotation;
      setRotation(nextRotation);

      if (Math.abs(targetRotationRef.current - nextRotation) > 0.001) {
        animationFrameRef.current = window.requestAnimationFrame(tick);
      } else {
        animationFrameRef.current = null;
      }
    };

    animationFrameRef.current = window.requestAnimationFrame(tick);
  }, []);

  const moveToRotation = useCallback((nextRotation) => {
    targetRotationRef.current = nextRotation;

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
      rotationRef.current = nextRotation;
      setRotation(nextRotation);
      return;
    }

    animateRotation();
  }, [animateRotation]);

  const stopAutoOrbit = useCallback(() => {
    autoOrbitEnabledRef.current = false;
    autoOrbitLastTimeRef.current = null;
    if (autoOrbitFrameRef.current !== null) window.cancelAnimationFrame(autoOrbitFrameRef.current);
    autoOrbitFrameRef.current = null;
  }, []);

  const runAutoOrbit = useCallback(function orbitFrame(timestamp) {
    if (!autoOrbitEnabledRef.current || carouselHoveredRef.current) {
      autoOrbitFrameRef.current = null;
      autoOrbitLastTimeRef.current = null;
      return;
    }

    const previousTime = autoOrbitLastTimeRef.current ?? timestamp;
    const elapsed = Math.min(40, Math.max(0, timestamp - previousTime));
    autoOrbitLastTimeRef.current = timestamp;

    if (animationFrameRef.current === null && dragStateRef.current === null) {
      const nextRotation = rotationRef.current + elapsed * AUTO_ORBIT_SPEED;
      rotationRef.current = nextRotation;
      targetRotationRef.current = nextRotation;
      setRotation(nextRotation);
    }

    autoOrbitFrameRef.current = window.requestAnimationFrame(orbitFrame);
  }, []);

  const startAutoOrbit = useCallback(() => {
    if (
      carouselHoveredRef.current
      || selectedHero
      || !filteredHeroes.length
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) return;

    autoOrbitEnabledRef.current = true;
    autoOrbitLastTimeRef.current = null;
    if (autoOrbitFrameRef.current === null) {
      autoOrbitFrameRef.current = window.requestAnimationFrame(runAutoOrbit);
    }
  }, [filteredHeroes.length, runAutoOrbit, selectedHero]);

  const pauseCarousel = useCallback(() => {
    carouselHoveredRef.current = true;
    stopAutoOrbit();
  }, [stopAutoOrbit]);

  const resumeCarousel = useCallback(() => {
    carouselHoveredRef.current = false;
    startAutoOrbit();
  }, [startAutoOrbit]);

  const rotate = useCallback((direction) => {
    moveToRotation(Math.round(targetRotationRef.current) + direction);
  }, [moveToRotation]);

  const resetRotation = useCallback(() => {
    if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
    if (wheelSnapTimerRef.current !== null) window.clearTimeout(wheelSnapTimerRef.current);
    animationFrameRef.current = null;
    wheelSnapTimerRef.current = null;
    rotationRef.current = 0;
    targetRotationRef.current = 0;
    setRotation(0);
  }, []);

  useEffect(() => () => {
    if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
    if (wheelSnapTimerRef.current !== null) window.clearTimeout(wheelSnapTimerRef.current);
    if (autoOrbitFrameRef.current !== null) window.cancelAnimationFrame(autoOrbitFrameRef.current);
    if (scanTransitionTimerRef.current !== null) window.clearTimeout(scanTransitionTimerRef.current);
  }, []);

  useEffect(() => {
    if (selectedHero || !filteredHeroes.length) stopAutoOrbit();
    else startAutoOrbit();
    return stopAutoOrbit;
  }, [filteredHeroes.length, selectedHero, startAutoOrbit, stopAutoOrbit]);

  const closeHero = useCallback(() => {
    if (scanTransitionTimerRef.current !== null) window.clearTimeout(scanTransitionTimerRef.current);
    scanTransitionTimerRef.current = null;
    setScanTransition(null);
    setSelectedHero(null);
  }, []);

  const stepSelectedHero = useCallback((direction) => {
    if (!filteredHeroes.length || !selectedHero || scanTransition) return;

    const selectedIndex = filteredHeroes.findIndex((hero) => hero.id === selectedHero.id);
    const nextHero = filteredHeroes[wrapIndex(selectedIndex + direction, filteredHeroes.length)];
    const motion = direction > 0 ? 'next' : 'previous';

    setScanTransition(`exit-${motion}`);
    scanTransitionTimerRef.current = window.setTimeout(() => {
      setSelectedHero(nextHero);
      setScanTransition(`enter-${motion}`);
      scanTransitionTimerRef.current = window.setTimeout(() => {
        scanTransitionTimerRef.current = null;
        setScanTransition(null);
      }, SCAN_ENTER_DURATION);
    }, SCAN_EXIT_DURATION);
  }, [filteredHeroes, scanTransition, selectedHero]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && selectedHero) {
        closeHero();
        return;
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (/input|select|textarea/i.test(document.activeElement?.tagName ?? '')) return;

      event.preventDefault();
      const direction = event.key === 'ArrowRight' ? 1 : -1;

      if (selectedHero) {
        stepSelectedHero(direction);
      } else {
        rotate(direction);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeHero, rotate, selectedHero, stepSelectedHero]);

  const handleWheel = (event) => {
    const primaryDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(primaryDelta) < 0.5) return;

    const rotationDelta = Math.max(-1.15, Math.min(1.15, primaryDelta / 145));
    moveToRotation(targetRotationRef.current + rotationDelta);

    if (wheelSnapTimerRef.current !== null) window.clearTimeout(wheelSnapTimerRef.current);
    wheelSnapTimerRef.current = window.setTimeout(() => {
      wheelSnapTimerRef.current = null;
      moveToRotation(Math.round(targetRotationRef.current));
    }, 130);
  };

  const handlePointerDown = (event) => {
    const now = window.performance.now();
    dragStateRef.current = {
      startX: event.clientX,
      startTarget: targetRotationRef.current,
      lastX: event.clientX,
      lastTime: now,
      velocity: 0,
      pointerId: event.pointerId,
      captured: false,
    };
    dragDistance.current = 0;
    suppressClickRef.current = false;
  };

  const handlePointerMove = (event) => {
    const dragState = dragStateRef.current;
    if (!dragState) return;

    const now = window.performance.now();
    const elapsed = Math.max(1, now - dragState.lastTime);
    dragState.velocity = (event.clientX - dragState.lastX) / elapsed;
    dragState.lastX = event.clientX;
    dragState.lastTime = now;
    dragDistance.current = event.clientX - dragState.startX;

    if (Math.abs(dragDistance.current) > 6 && !dragState.captured) {
      event.currentTarget.setPointerCapture?.(dragState.pointerId);
      dragState.captured = true;
      suppressClickRef.current = true;
    }

    moveToRotation(dragState.startTarget - dragDistance.current / 126);
  };

  const finishDrag = () => {
    const dragState = dragStateRef.current;
    if (!dragState) return;

    suppressClickRef.current = Math.abs(dragDistance.current) > 10;
    const inertia = Math.max(-2.4, Math.min(2.4, -dragState.velocity * 0.9));
    dragStateRef.current = null;
    moveToRotation(Math.round(targetRotationRef.current + inertia));
  };

  const openHero = (hero) => {
    if (suppressClickRef.current || Math.abs(dragDistance.current) > 10) {
      suppressClickRef.current = false;
      return;
    }
    stopAutoOrbit();
    setSelectedHero(hero);
  };

  const selectedIndex = selectedHero
    ? filteredHeroes.findIndex((hero) => hero.id === selectedHero.id)
    : -1;

  return (
    <section
      className={`hero-dex ${darkMode ? 'hero-dex--dark' : 'hero-dex--light'}`}
      data-category={category}
      aria-label={`${config.title} icon view`}
    >
      <div className="hero-dex__grid" aria-hidden="true" />
      <div className="hero-dex__scanline" aria-hidden="true" />

      <header className="hero-dex__masthead">
        <div className="hero-dex__identity">
          <span className="hero-dex__eyebrow"><i /> {config.eyebrow}</span>
          <h1>{config.title}</h1>
          <p>{config.description}</p>
        </div>

        <div className="hero-dex__tools">
          <label className="hero-dex__search">
            <span className="sr-only">Search {config.plural}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                resetRotation();
              }}
              placeholder={`Search ${config.plural}`}
            />
          </label>
        </div>
      </header>

      <div
        className="hero-dex__stage"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onMouseEnter={pauseCarousel}
        onMouseLeave={resumeCarousel}
      >
        {loading ? (
          <div className="hero-dex__loading">
            <span className="hero-dex__loader" />
            <p>Indexing {config.plural}</p>
          </div>
        ) : filteredHeroes.length ? (
          <div className="hero-dex__tiles">
            {(() => {
              const visibleColumnCount = Math.min(19, columnCount);
              return [0, 1, 2].flatMap((row) => {
              const rowDirection = row === 1 ? 1 : -1;
              const rowRotation = rotation * rowDirection;
              const centerColumn = Math.round(rowRotation);
              const startColumn = centerColumn - Math.floor((visibleColumnCount - 1) / 2);
              const visibleColumns = Array.from({ length: visibleColumnCount }, (_, index) => startColumn + index);

              return visibleColumns.map((logicalColumn) => {
              const groupIndex = wrapIndex(logicalColumn, columnCount);
              const memberIndex = groupIndex * 3 + row;
              if (memberIndex >= filteredHeroes.length) return null;

              const hero = filteredHeroes[memberIndex];
              const relativeColumn = logicalColumn - rowRotation;
              const distance = Math.abs(relativeColumn);
              const slotDistance = Math.abs(logicalColumn - centerColumn);
              const slotSide = logicalColumn === centerColumn
                ? (row === 0 ? -1 : row === 2 ? 1 : 0)
                : Math.sign(logicalColumn - centerColumn);
              const angleDegrees = relativeColumn * 13.2;
              const angleRadians = angleDegrees * (Math.PI / 180);
              const cosine = Math.cos(angleRadians);
              const depthRatio = (cosine + 1) / 2;
              const scale = 0.64 + depthRatio * 0.36;
              const yBase = row === 0 ? 18 : row === 1 ? 50 : 82;
              const isCenter = logicalColumn === centerColumn && row === 1;

              return (
                <button
                  type="button"
                  key={hero.id}
                  className={`hero-dex__hex ${isCenter ? 'hero-dex__hex--center' : ''}`}
                  data-carousel-row={row === 0 ? 'top' : row === 1 ? 'middle' : 'bottom'}
                  data-idle-direction={row === 1 ? 'left' : 'right'}
                  style={{
                    '--hex-shift-x': `${Math.sin(angleRadians) * 47}vw`,
                    '--hex-y': `${yBase}%`,
                    '--hex-scale': scale,
                    '--hex-turn': `${-angleDegrees * 0.82}deg`,
                    '--hex-opacity': Math.max(0.08, Math.min(1, (cosine + 0.2) / 1.2)),
                    '--hex-layer': Math.round(80 + cosine * 40),
                    '--slot-delay': `${70 + row * 90 + slotDistance * 28}ms`,
                    '--slot-x': `${slotSide * (row === 1 ? 7.5 : 3.8)}rem`,
                    '--slot-y': row === 0 ? '-6rem' : row === 2 ? '6rem' : '0rem',
                    '--slot-flip': `${slotSide * 78}deg`,
                    '--slot-tilt': `${slotSide * -16}deg`,
                  }}
                  onClick={() => openHero(hero)}
                  aria-label={`Open ${hero.name}, ${config.filterValue(hero) || config.singular}`}
                >
                  <span className="hero-dex__hex-frame">
                    <span className="hero-dex__hex-image"><Portrait hero={hero} category={category} config={config} eager={distance < 2} /></span>
                    <span className="hero-dex__hex-sheen" />
                  </span>
                  {hero.isNew && <NewMemberBadge overIcon darkMode={darkMode} style={{ top: '9%', right: '10%' }} />}
                  <span className="hero-dex__tooltip">
                    <strong>{hero.name}</strong>
                    <small>{config.filterValue(hero) || config.singular}</small>
                  </span>
                </button>
              );
              });
              });
            })()}
          </div>
        ) : (
          <div className="hero-dex__empty">
            <span>00</span>
            <h2>No records found</h2>
            <button type="button" onClick={() => { setQuery(''); resetRotation(); }}>Clear search</button>
          </div>
        )}
      </div>

      <footer
        className="hero-dex__controls"
        onMouseEnter={pauseCarousel}
        onMouseLeave={resumeCarousel}
        onFocusCapture={pauseCarousel}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) resumeCarousel();
        }}
      >
        <button type="button" onClick={() => rotate(-1)} disabled={!filteredHeroes.length} aria-label="Rotate left">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
        </button>
        <div className="hero-dex__scrub-bar">
          <span className="hero-dex__scrub-count" aria-hidden="true">
            {filteredHeroes.length
              ? `${String(activeRecordIndex + 1).padStart(3, '0')} / ${String(filteredHeroes.length).padStart(3, '0')}`
              : '000 / 000'}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, columnCount - 1)}
            value={activeColumn}
            onChange={(event) => moveToRotation(Number.parseInt(event.target.value, 10))}
            disabled={!filteredHeroes.length}
            className="hero-dex__scrub-slider"
            aria-label="Move through archive columns"
            aria-valuetext={filteredHeroes.length
              ? `Centered record ${activeRecordIndex + 1} of ${filteredHeroes.length}`
              : 'No archive records'}
          />
        </div>
        <button type="button" onClick={() => rotate(1)} disabled={!filteredHeroes.length} aria-label="Rotate right">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
        </button>
      </footer>

      {selectedHero && (
        <article
          className={`hero-scan ${scanTransition ? `hero-scan--${scanTransition}` : ''}`}
          aria-modal="true"
          role="dialog"
          aria-label={`${selectedHero.name} ${config.singular} record`}
        >
          <div className="hero-scan__backdrop" aria-hidden="true">
            {[-2, -1, 0, 1, 2].map((offset) => {
              const hero = filteredHeroes[wrapIndex(selectedIndex + offset, filteredHeroes.length)];
              return (
                <span key={`${hero.id}:${offset}`} style={{ '--ghost-offset': offset }}>
                  <Portrait hero={hero} category={category} config={config} />
                </span>
              );
            })}
          </div>
          <div className="hero-scan__grid" aria-hidden="true" />
          <div className="hero-scan__sweep" aria-hidden="true" />

          <header className="hero-scan__header">
            <button type="button" className="hero-scan__back" onClick={closeHero}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
              Back to archive
            </button>
            <div className="hero-scan__title">
              <span>#{recordNumber(selectedHero, members)}</span>
              <div><p>{config.singular} record</p><h2>{selectedHero.name}</h2></div>
            </div>
            <div className="hero-scan__header-actions">
              <span className="hero-scan__status"><i /> Record online</span>
              <button type="button" className="hero-scan__close" onClick={closeHero} aria-label="Close hero details">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>
          </header>

          <div className="hero-scan__body">
            <aside className="hero-scan__panel hero-scan__panel--left">
              <p className="hero-scan__panel-label">Profile data</p>
              <dl>
                <div><dt>Classification</dt><dd>{config.filterValue(selectedHero) || config.singular}</dd></div>
                <div><dt>Location</dt><dd>{selectedHero.location || 'Not listed'}</dd></div>
                {['aws-ambassadors', 'golden-jackets'].includes(category) && <>
                  <div><dt>Partner</dt><dd>{selectedHero.organization || 'Not listed'}</dd></div>
                  <div><dt>Role</dt><dd>{selectedHero.role || 'Not listed'}</dd></div>
                  <div><dt>Map precision</dt><dd>{selectedHero.coordinatePrecision ? `Approximate ${selectedHero.coordinatePrecision}` : 'Not mapped'}</dd></div>
                </>}
                {category === 'golden-jackets' && <div><dt>Recognition</dt><dd>{selectedHero.recognitionStatus === 'alumni' ? 'Alumni' : 'Documented recipient'} · current certifications may differ</dd></div>}
                <div>
                  <dt>Coordinates</dt>
                  <dd className="hero-scan__mono">
                    {Number.isFinite(selectedHero.lat) && Number.isFinite(selectedHero.lng) && (selectedHero.lat !== 0 || selectedHero.lng !== 0)
                      ? `${selectedHero.lat.toFixed(2)} / ${selectedHero.lng.toFixed(2)}`
                      : 'Not mapped'}
                  </dd>
                </div>
              </dl>
              <div className="hero-scan__locator" aria-hidden="true">
                <span /><span /><span /><i />
              </div>
            </aside>

            <div className="hero-scan__portrait-wrap">
              <div className="hero-scan__reticle" aria-hidden="true"><span /><span /><span /></div>
              <div className="relative">
                <div className="hero-scan__portrait">
                  <Portrait key={selectedHero.id} hero={selectedHero} category={category} config={config} eager />
                  <div className="hero-scan__portrait-lines" aria-hidden="true" />
                </div>
                {selectedHero.isNew && <NewMemberBadge overIcon darkMode={darkMode} style={{ top: '20%' }} />}
              </div>
              <span className="hero-scan__classification">{config.filterValue(selectedHero) || config.singular}</span>
            </div>

            <aside className="hero-scan__panel hero-scan__panel--right">
              <p className="hero-scan__panel-label">
                {selectedHero.ledBy?.length ? 'Group leaders' : 'Connected channels'}
              </p>
              {selectedHero.ledBy?.length ? (
                <div className="hero-scan__leaders">
                  {selectedHero.ledBy.map((leader) => (
                    <section className="hero-scan__leader-card" key={leader.profileUrl || leader.name}>
                      <div className="hero-scan__leader-header">
                        <LeaderAvatar leader={leader} />
                        <div className="hero-scan__leader-info">
                          <strong className="hero-scan__leader-name">{leader.name || 'Group leader'}</strong>
                          {leader.profileUrl && (
                            <a className="hero-scan__leader-profile" href={leader.profileUrl} target="_blank" rel="noopener noreferrer">
                              Builder profile <span aria-hidden="true">↗</span>
                            </a>
                          )}
                        </div>
                      </div>
                      <SocialChannels links={leader.socialLinks} compact />
                    </section>
                  ))}
                </div>
              ) : (
                <SocialChannels links={selectedHero.socialLinks} />
              )}
              {!selectedHero.ledBy?.length && !Object.keys(selectedHero.socialLinks ?? {}).length && (
                <p className="hero-scan__empty-channels">No public social channels listed.</p>
              )}
              {selectedHero.ledBy?.length > 0 && Object.keys(selectedHero.socialLinks ?? {}).length > 0 && (
                <div className="hero-scan__group-channels">
                  <p className="hero-scan__panel-label">Group channels</p>
                  <SocialChannels links={selectedHero.socialLinks} />
                </div>
              )}
              <div className="hero-scan__signal">
                <span>Profile link</span>
                <div><i /><i /><i /><i /><i /></div>
                <strong>READY</strong>
              </div>
            </aside>
          </div>

          <footer className="hero-scan__footer">
            <button type="button" onClick={() => stepSelectedHero(-1)} disabled={Boolean(scanTransition)} aria-label="Previous hero">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
              Previous
            </button>
            <div className="hero-scan__actions">
              {category === 'golden-jackets' && selectedHero.sourceUrl && <a href={selectedHero.sourceUrl} target="_blank" rel="noopener noreferrer">Recognition source <span>↗</span></a>}
              {selectedHero.profileUrl && (
                <a href={selectedHero.profileUrl} target="_blank" rel="noopener noreferrer">{selectedHero.ctaLabel || 'Open profile'} <span>↗</span></a>
              )}
              {selectedHero.builderProfileUrl && (
                <a className="hero-scan__secondary" href={selectedHero.builderProfileUrl} target="_blank" rel="noopener noreferrer">Builder profile <span>↗</span></a>
              )}
            </div>
            <button type="button" onClick={() => stepSelectedHero(1)} disabled={Boolean(scanTransition)} aria-label="Next hero">
              Next
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </button>
          </footer>
        </article>
      )}
    </section>
  );
}
