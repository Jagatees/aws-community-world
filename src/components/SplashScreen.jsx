import RecapButton from './RecapButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import MobileHomeGlobe from './MobileHomeGlobe';
import HomeSectionCycle from './HomeSectionCycle';
import HomeSectionPreview from './HomeSectionPreview';
import './SplashScreen.css';
import { kiroEvents, builderEvents } from 'virtual:home-event-summary';
import communityCounts from 'virtual:home-community-counts';
import { isUpcomingEvent } from '../utils/upcomingEvents';
import { hasMappedLocation } from '../utils/mapCoordinates';

const MOBILE_HOME_QUERY = '(max-width: 767px), (pointer: coarse) and (max-width: 1023px), (max-height: 480px) and (max-width: 900px)';

const COMMUNITY_STATS = [
  { key: 'heroes', label: 'Heroes', count: communityCounts.heroes, color: '#FF9900' },
  { key: 'builders', label: 'Community Builders', count: communityCounts['community-builders'], color: '#1A9C3E' },
  { key: 'groups', label: 'User Groups', count: communityCounts['user-groups'], color: '#00A1C9' },
  { key: 'students', label: 'Student Builder Groups', count: communityCounts['cloud-clubs'], color: '#BF0816' },
  { key: 'kiro', label: 'Kiro Ambassadors', count: communityCounts['kiro-ambassadors'], color: '#8B5CF6' },
  { key: 'golden-jackets', label: 'Golden Jackets', count: communityCounts['golden-jackets'], color: '#D4AF37' },
  { key: 'aws-ambassadors', label: 'AWS Ambassadors', count: communityCounts['aws-ambassadors'], color: '#2D72D2' },
];

function getEventMarkers() {
  return [...kiroEvents, ...builderEvents].filter(event => isUpcomingEvent(event) && hasMappedLocation(event))
    .map(event => ({ location: [event.lat, event.lng], size: 0.05 }));
}

function getEventStats() {
  const now = new Date();
  return [
    { key: 'builder-events', label: 'Builder Center Events', count: builderEvents.filter(event => isUpcomingEvent(event, now)).length, color: '#32C9D3' },
    { key: 'kiro', label: 'Kiro Events', count: kiroEvents.filter(event => isUpcomingEvent(event, now)).length, color: '#8B5CF6' },
    { key: 'builder-lofts', label: 'Builder Lofts', count: communityCounts['builder-lofts'], color: '#FFB454', detail: 'Open & announced locations', excludeFromTotal: true },
    { key: 'news', label: 'News', count: communityCounts.news, color: '#FF9900', detail: 'Latest & trending articles', excludeFromTotal: true },
  ];
}

const SECTION_PREVIEWS = {
  workshops: {
    description: 'Choose an AWS service. Build something hands-on.',
    action: 'Explore Workshops',
    features: [
      ['Find your service', 'Browse workshops by the AWS services you want to learn.'],
      ['Learn by doing', 'Follow guided labs and try things for yourself.'],
      ['Build your path', 'Plan your next steps, from first project to deeper skills.'],
    ],
    source: 'Hands-on learning from AWS Builder Center',
  },
  scrapbook: {
    description: 'Your community memories, one page at a time.',
    action: 'Open Scrapbook',
    features: [
      ['Make it yours', 'Arrange stickers, photos and notes on your pages.'],
      ['Collect little moments', 'Celebrate the people and places in your AWS journey.'],
      ['Keep creating', 'Return to your book and add your next memory.'],
    ],
    source: 'A personal scrapbook for your AWS community journey',
  },
  insights: {
    description: 'See how the AWS community grows around the world.',
    action: 'Explore Insights',
    features: [
      ['Explore global reach', 'Discover where community programs are represented.'],
      ['Compare programs', 'Look across people, groups and locations.'],
      ['Follow community growth', 'Explore changes through the available snapshots.'],
    ],
    source: 'Insights from AWS and community directory snapshots',
  },
  experimental: {
    description: 'A playground for new ways to explore the community.',
    action: 'Enter Experimental',
    features: [
      ['Country Mosaic', 'Discover the community through an interactive country view.'],
      ['Hero Orbit & Event Reveal', 'Meet familiar faces and explore community events.'],
      ['Global Infrastructure', 'Explore another side of the AWS world.'],
    ],
    source: 'Try the experiments and discover something unexpected',
  },
};

function HomeSectionHighlights({ section, compact = false }) {
  return (
    <ul className={`home-section-features${compact ? ' home-section-features--compact' : ''}`}>
      {SECTION_PREVIEWS[section].features.map(([title, description]) => (
        <li key={title}>
          <span className="home-section-feature-dot" aria-hidden="true" />
          <div><strong>{title}</strong>{!compact && <p>{description}</p>}</div>
        </li>
      ))}
    </ul>
  );
}


function AnimatedNumber({ target, duration = 1800, delay = 0 }) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotionQuery.matches) {
      const reducedMotionFrame = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(reducedMotionFrame);
    }

    let raf;
    const timeoutId = setTimeout(() => {
      let startTime = null;
      function tick(now) {
        if (!startTime) startTime = now;
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        setValue(Math.round(eased * target));
        if (progress < 1) raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
    }, delay);

    return () => {
      clearTimeout(timeoutId);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [target, duration, delay]);

  return <span>{value.toLocaleString()}</span>;
}

function CommunityGuideLinks() {
  return (
    <nav className="splash-guides" aria-label="AWS community guides">
      <a href="/aws-community-builders/">Community Builders</a>
      <a href="/aws-user-groups/">User Groups</a>
      <a href="/aws-community-events/">Community Events</a>
    </nav>
  );
}

function AwardBadge({ mobile = false }) {
  return (
    <p className={`home-award-badge${mobile ? ' home-award-badge--mobile' : ''}`}>
      <span className="home-award-badge__icon" aria-hidden="true">🏆</span>
      <span>
        <strong>Winner</strong> · AWS APJC Community Leaders Awards 2026: "Invent &amp; Simplify"
      </span>
    </p>
  );
}

function MobileSplashHome({ onRecap, onStart, exiting, activeSection, onSectionChange }) {
  const pose = useRef(null);
  const [tilt, setTilt] = useState('off');
  const [motion, setMotion] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => { setMotion(!query.matches); setTilt('off'); };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  async function toggleTilt() {
    if (tilt === 'on') return setTilt('off');
    try {
      const sensor = window.DeviceOrientationEvent;
      const allowed = !sensor.requestPermission || await sensor.requestPermission() === 'granted';
      setTilt(allowed ? 'on' : 'denied');
    } catch { setTilt('denied'); }
  }
  function enter() {
    const rect = pose.current?.element.getBoundingClientRect();
    const start = rect && pose.current && motion ? {
      phi: pose.current.phi, theta: pose.current.theta, radius: pose.current.radius,
      centerX: rect.left + rect.width / 2, centerY: rect.top + pose.current.centerY,
    } : null;
    onStart(start);
  }
  const isEvents = activeSection === 'events';
  const eventMarkers = useMemo(() => isEvents ? getEventMarkers() : [], [isEvents]);
  const content = SECTION_PREVIEWS[activeSection];
  const isGlobe = !content;
  const stats = isEvents ? getEventStats() : COMMUNITY_STATS;
  const total = stats.reduce((sum, stat) => sum + (stat.excludeFromTotal ? 0 : stat.count), 0);

  return (
    <section
      className={`mobile-home${content ? ' mobile-home--section' : ''}${exiting ? ' mobile-home--exiting' : ''}`}
      aria-labelledby="mobile-home-title"
      data-home-section={activeSection}
    >
      <div className="mobile-home__ambient" aria-hidden="true" />

      <main className="mobile-home__main">
        {isGlobe && <div className="mobile-home__globe-stage">
          <MobileHomeGlobe isEvents={isEvents} eventMarkers={eventMarkers} poseRef={pose} tiltEnabled={motion && tilt === 'on'} />
        </div>}

        <div className="mobile-home__copy">
          <AwardBadge mobile />
          <div className="mobile-recap-row">
            <span className="mobile-home__eyebrow">AWS</span>
            <RecapButton onOpen={onRecap} />
          </div>
          <h1 id="mobile-home-title">
            <HomeSectionCycle mobile activeSection={activeSection} onChange={onSectionChange} />
            <span> Globe</span>
          </h1>
          <p aria-live="polite">{content ? content.description : isEvents
            ? 'Events, Builder Lofts and community news — all around the world.'
            : 'People, groups and events — all around the world.'}</p>
          {activeSection === 'community' && <CommunityGuideLinks />}
        </div>

        {content && <div className="mobile-home__section-art">
          <HomeSectionPreview key={activeSection} section={activeSection} compact stats={COMMUNITY_STATS} />
        </div>}

        {isGlobe && motion && window.isSecureContext && window.DeviceOrientationEvent && (
          <button type="button" className="mobile-home__tilt" aria-pressed={tilt === 'on'} onClick={toggleTilt}>
            {tilt === 'denied' ? 'Tilt unavailable' : tilt === 'on' ? 'Tilt on' : 'Enable tilt'}
          </button>
        )}
        <button type="button" className="mobile-home__enter" onClick={enter}>
          {content ? content.action : 'Enter the Globe'}
          <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9h11M10 5l4 4-4 4" /></svg>
        </button>

        {content ? <HomeSectionHighlights section={activeSection} compact /> : <section
          className={`mobile-home__stats${isEvents ? ' mobile-home__stats--events' : ''}`}
          aria-label={isEvents ? 'Events, spaces and news' : 'Community totals'}
        >
          <div className="mobile-home__stats-total">
            <strong><AnimatedNumber key={`${activeSection}-total`} target={total} duration={1600} /></strong>
            <p>{isEvents ? 'Upcoming event listings worldwide' : 'Community directory entries'}</p>
          </div>
          <dl className="mobile-home__stats-breakdown">
            {stats.map((stat, index) => (
              <div
                key={stat.key}
                className={`mobile-home__stat mobile-home__stat--${stat.key}`}
                aria-label={`${stat.count.toLocaleString()} ${stat.label}${stat.detail ? `: ${stat.detail}` : ''}`}
              >
                <dt>
                  <strong>
                    <AnimatedNumber
                      key={`${activeSection}-${stat.key}`}
                      target={stat.count}
                      duration={1350}
                      delay={180 + index * 80}
                    />
                  </strong>
                </dt>
                <dd>{stat.label}{stat.detail && <small>{stat.detail}</small>}</dd>
              </div>
            ))}
          </dl>
        </section>}
      </main>
    </section>
  );
}

export default function SplashScreen({ onRecap, onStart, exiting, activeSection = 'community', onSectionChange }) {
  const [previewSection, setPreviewSection] = useState(activeSection);
  const [showGlobe, setShowGlobe] = useState(false);
  const [useMobileHome, setUseMobileHome] = useState(() => window.matchMedia(MOBILE_HOME_QUERY).matches);
  const isEvents = previewSection === 'events';
  const eventMarkers = useMemo(() => isEvents ? getEventMarkers() : [], [isEvents]);
  const content = SECTION_PREVIEWS[previewSection];
  const stats = isEvents ? getEventStats() : COMMUNITY_STATS;
  const total = stats.reduce((sum, stat) => sum + (stat.excludeFromTotal ? 0 : stat.count), 0);

  function enterSelectedSection(pose) {
    onSectionChange?.(previewSection);
    onStart(useMobileHome ? pose : null);
  }

  useEffect(() => {
    const media = window.matchMedia(MOBILE_HOME_QUERY);
    const update = () => setUseMobileHome(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (exiting || useMobileHome) return undefined;

    let cancelled = false;
    let timeoutId = 0;
    const show = () => {
      if (!cancelled) setShowGlobe(true);
    };

    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(show, { timeout: 1200 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }

    timeoutId = window.setTimeout(show, 650);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [useMobileHome, exiting]);

  if (useMobileHome) {
    return (
      <MobileSplashHome
        onRecap={onRecap}
        onStart={enterSelectedSection}
        exiting={exiting}
        activeSection={previewSection}
        onSectionChange={setPreviewSection}
      />
    );
  }

  return (
    <div
      className="splash-home absolute inset-0 z-50 flex overflow-hidden aws-shell-bg-dark"
      data-home-section={previewSection}
      style={{
        transition: 'opacity 180ms ease-out',
        opacity: exiting ? 0 : 1,
        pointerEvents: exiting ? 'none' : 'auto',
      }}
    >
      <div className="aws-shell-pattern" />

      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse 60% 80% at 75% 50%, rgba(0, 161, 201, 0.1) 0%, transparent 70%)',
        }}
      />

      <RecapButton onOpen={onRecap} />
      {/* Left panel */}
      <div
        className="splash-summary relative z-10 flex flex-col px-10 lg:px-16 xl:px-20"
        style={{
          width: '48%',
          minWidth: '300px',
          flexShrink: 0,
          transition: 'opacity 150ms ease-out, transform 180ms ease-out',
          opacity: exiting ? 0 : 1,
          transform: exiting ? 'translateX(-50px)' : 'translateX(0)',
        }}
      >
        <AwardBadge />
        <div
          style={{
            color: '#FF9900',
            fontSize: '0.78rem',
            fontWeight: 700,
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            marginBottom: '0.6rem',
          }}
        >
          AWS
        </div>

        <h1
          style={{
            color: '#FFFFFF',
            fontSize: 'clamp(1.9rem, 3.5vw, 3rem)',
            fontWeight: 800,
            lineHeight: 1.1,
            margin: 0,
            marginBottom: '1rem',
          }}
        >
          <HomeSectionCycle activeSection={previewSection} onChange={setPreviewSection} />
          <span> Globe</span>
        </h1>

        <div
          style={{
            width: '2.8rem',
            height: '3px',
            backgroundColor: '#FF9900',
            borderRadius: '2px',
            marginBottom: 'var(--home-section-gap, 2rem)',
          }}
        />

        {content ? <div className="home-section-intro" aria-live="polite">
          <p>{content.description}</p>
          <HomeSectionHighlights section={previewSection} />
        </div> : <>
        <div style={{ marginBottom: 'var(--home-section-gap, 1.75rem)' }}>
          <div
            style={{
              color: '#FFFFFF',
              fontSize: 'clamp(3rem, 5.5vw, 4.8rem)',
              fontWeight: 900,
              lineHeight: 1,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '-0.02em',
            }}
          >
            <AnimatedNumber key={previewSection} target={total} duration={1600} />
          </div>
          <div
            style={{
              color: '#8B9BAA',
              fontSize: '0.95rem',
              fontWeight: 500,
              marginTop: '0.4rem',
            }}
          >
            {isEvents ? 'Upcoming event listings worldwide' : 'Community directory entries'}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--home-stat-gap, 0.65rem)', marginBottom: 'var(--home-section-gap, 2.5rem)' }}>
          {stats.map((stat, i) => (
            <div key={stat.label} className={stat.key === 'builder-lofts' ? 'splash-stat--extra' : undefined} style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
              <div
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: stat.color,
                  flexShrink: 0,
                  boxShadow: `0 0 6px ${stat.color}80`,
                }}
              />
              <span
                style={{
                  color: stat.color,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  minWidth: '3.5rem',
                  fontSize: '0.95rem',
                }}
              >
                {stat.countLabel ?? <AnimatedNumber target={stat.count} duration={1400} delay={200 + i * 80} />}
              </span>
              <span style={{ color: '#8B9BAA', fontSize: '0.88rem' }}>
                {stat.label}
                {stat.detail && <small className="splash-stat-detail">{stat.detail}</small>}
              </span>
            </div>
          ))}
        </div>

        </>}

        <button
          type="button"
          onClick={enterSelectedSection}
          style={{
            backgroundColor: '#FF9900',
            color: '#0F1923',
            fontWeight: 700,
            fontSize: '0.95rem',
            padding: '0.8rem 1.8rem',
            borderRadius: '9999px',
            border: 'none',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            width: 'fit-content',
            boxShadow: '0 4px 22px rgba(255, 153, 0, 0.38)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px)';
            e.currentTarget.style.boxShadow = '0 8px 32px rgba(255, 153, 0, 0.55)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = '';
            e.currentTarget.style.boxShadow = '0 4px 22px rgba(255, 153, 0, 0.38)';
          }}
        >
          {content ? content.action : `Explore the ${isEvents ? 'Event' : 'Community'} Globe`}
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
            <path d="M2.5 7.5h10M8.5 3.5l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <div className="splash-source">
          {content ? content.source : isEvents ? 'Data from Kiro and AWS Builder Center' : 'Data from AWS and community directories'}
          {previewSection === 'community' && <span>People may appear in more than one program.</span>}
        </div>
        <CommunityGuideLinks />
      </div>

      {/* Lightweight section previews; the selected destination loads on entry. */}
      <div
        className="home-section-visual relative flex-1"
        style={{
          minWidth: 0,
          transition: 'transform 180ms ease-out',
          transform: exiting ? 'scale(1.06)' : 'scale(1)',
        }}
      >
        {content ? <HomeSectionPreview key={previewSection} section={previewSection} stats={COMMUNITY_STATS} /> : showGlobe && !exiting ? <MobileHomeGlobe centered isEvents={isEvents} eventMarkers={eventMarkers} /> : (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: '12%',
              borderRadius: '50%',
              background: 'radial-gradient(circle at 38% 30%, rgba(74, 144, 217, 0.38), rgba(8, 18, 30, 0.96) 58%, rgba(2, 6, 12, 1) 72%)',
              boxShadow: 'inset -42px -30px 80px rgba(0, 0, 0, 0.68), 0 0 70px rgba(74, 144, 217, 0.2)',
              opacity: 0.82,
            }}
          />
        )}
      </div>
    </div>
  );
}
