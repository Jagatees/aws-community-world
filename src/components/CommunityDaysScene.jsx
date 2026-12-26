import { createElement, useCallback, useMemo } from 'react';
import ListScene from './ListScene';
import { hasMappedLocation } from '../utils/mapCoordinates';
import { isUpcomingEvent } from '../utils/upcomingEvents';

const formatter = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });

function formatDate(event) {
  const start = Date.parse(`${event.date}T12:00:00`);
  const end = Date.parse(`${event.endDate}T12:00:00`);
  if (!Number.isFinite(start)) return 'Date to be announced';
  return end > start ? `${formatter.format(start)} – ${formatter.format(end)}` : formatter.format(start);
}

function countdownTo(date, now) {
  const difference = new Date(`${date}T00:00:00`).getTime() - now.getTime();
  if (!Number.isFinite(difference)) return '';
  if (difference <= 0) return 'Happening today';
  const totalSeconds = Math.floor(difference / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${hours}h ${minutes}m ${seconds}s to go`;
}

export default function CommunityDaysScene({
  darkMode,
  lightweight = false,
  Scene: ActiveScene,
  renderScene = (Scene, props) => createElement(Scene, props),
  allEvents,
  visibleEvents,
  onSelect,
  cardOpen,
  globeDesign,
  globeDesigns,
  globeDesignLabel,
  onDesignChange,
  zoomCommand,
  onZoom,
  onNearMe,
  nearMeLoading,
  flyToTarget,
  selectedRegions = [],
  selectedCountries = [],
  eventStatus = 'all',
  now,
}) {

  const events = useMemo(() => {
    const upcomingByCountry = new Map();
    allEvents
      .filter((event) => typeof event.date === 'string' && isUpcomingEvent(event, now))
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach((event) => {
        if (!upcomingByCountry.has(event.country)) upcomingByCountry.set(event.country, event);
      });

    return visibleEvents.map((event) => {
      if (!Number.isFinite(Date.parse(`${event.date}T12:00:00`))) {
        const eventDate = formatDate(event);
        return { ...event, category: 'community-days', eventDate, eventDateLabel: eventDate, countdownLabel: '', countdownAt: '' };
      }
      const eventEnded = !isUpcomingEvent(event, now);
      const nextLocalEvent = upcomingByCountry.get(event.country);
      const countdownLabel = eventEnded
        ? nextLocalEvent
          ? `Next in ${event.country}: ${countdownTo(nextLocalEvent.date, now)}`
          : `Ended · stay tuned for the next ${event.country} Community Day`
        : countdownTo(event.date, now);
      const countdownEvent = eventEnded ? nextLocalEvent : event;

      const eventDate = formatDate(event);
      return {
        ...event,
        category: 'community-days',
        eventStatus: eventEnded ? 'past' : 'upcoming',
        eventDateLabel: eventDate,
        eventDate,
        tag: eventEnded ? 'Ended' : 'Upcoming',
        countdownLabel,
        countdownAt: countdownEvent ? `${countdownEvent.date}T00:00:00` : '',
        countdownPrefix: eventEnded && nextLocalEvent ? `Next in ${event.country}: ` : '',
        avatarUrl: '',
      };
    });
  }, [now, allEvents, visibleEvents]);
  const mappedEvents = useMemo(() => events.filter(hasMappedLocation), [events]);

  const openOfficialSite = useCallback((payload) => {
    const event = Array.isArray(payload) ? payload[0] : payload;
    if (!event?.profileUrl || (Array.isArray(payload) && payload.length > 1)) {
      onSelect(payload);
      return;
    }
    window.open(event.profileUrl, '_blank', 'noopener,noreferrer');
  }, [onSelect]);

  const panelBackground = darkMode ? 'rgba(8, 16, 24, 0.84)' : 'rgba(255, 255, 255, 0.9)';
  const panelBorder = darkMode ? 'rgba(92, 120, 145, 0.46)' : 'rgba(150, 179, 205, 0.72)';
  const heading = darkMode ? '#FFFFFF' : '#0F1923';
  const muted = darkMode ? '#A7BDCF' : '#537190';
  const controlBackground = darkMode ? 'rgba(8, 16, 24, 0.86)' : 'rgba(255, 255, 255, 0.92)';
  const controlText = darkMode ? '#DCE7F0' : '#17324B';
  const isListView = globeDesign === 'list';
  const isGeoLibreView = globeDesign === 'geolibre';

  return (
    <section className="relative h-full min-h-0 overflow-hidden" aria-label="AWS Community Days globe">
      {isListView ? (
        <ListScene
          category="community-days"
          members={events}
          emptyMessage="No events match these filters."
          darkMode={darkMode}
          onItemClick={openOfficialSite}
        />
      ) : (
        renderScene(ActiveScene, {
          category: 'community-days',
          members: mappedEvents,
          onMarkerClick: openOfficialSite,
          cardOpen,
          darkMode,
          lightweight,
          zoomCommand,
          flyToTarget,
        }, `community-days-${globeDesign}`)
      )}

      {!isListView && <div
        className="pointer-events-none absolute left-4 top-4 z-20 min-w-[110px] rounded-xl px-3.5 py-2.5"
        style={{ background: panelBackground, border: `1px solid ${panelBorder}`, backdropFilter: 'blur(14px)' }}
      >
        <div className="mb-1.5 flex items-center gap-2">
          <span className="relative inline-flex h-2.5 w-2.5 shrink-0 items-center justify-center">
            <span className="absolute h-2.5 w-2.5 rounded-full bg-[#FF9900] [animation:live-ring_2s_ease-out_infinite]" />
            <span className="relative block h-2 w-2 rounded-full bg-[#FF9900]" />
          </span>
          <span className="text-[0.7rem] font-bold uppercase tracking-[0.08em]" style={{ color: darkMode ? '#A7BDCF' : '#537190' }}>
            Community Days
          </span>
        </div>
        <div className="text-[1.55rem] font-black leading-none tracking-[-0.02em] tabular-nums" style={{ color: heading }}>
          {events.length.toLocaleString()}
        </div>
        <div className="mt-1 text-[0.68rem] font-medium" style={{ color: muted }}>
          {eventStatus === 'all' ? 'All events' : eventStatus === 'today' ? 'Today’s events' : eventStatus === 'ended' ? 'Ended events' : 'Upcoming events'}
          {selectedRegions.length || selectedCountries.length || events.length !== allEvents.length && eventStatus === 'all' ? ' · filtered' : ' worldwide'}
        </div>
      </div>}

      {!isListView && events.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center" role="status">
          <p className="rounded-xl px-5 py-4 text-sm" style={{ background: panelBackground, color: heading }}>
            No {eventStatus === 'all' ? '' : eventStatus} events match these filters.
          </p>
        </div>
      )}

      <div className="community-days-controls absolute bottom-3 left-1/2 z-30 -translate-x-1/2 sm:bottom-5">
        <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-stretch sm:gap-3">
          <div
            className="flex items-center rounded-full p-1"
            style={{ background: controlBackground, border: `1px solid ${panelBorder}`, backdropFilter: 'blur(14px)' }}
            aria-label="Community Days view switcher"
            role="group"
          >
            {globeDesigns.map((view) => {
              const active = globeDesign === view;
              return (
                <button
                  key={view}
                  type="button"
                  onClick={() => onDesignChange(view)}
                  className="rounded-full px-3 py-1 text-xs font-semibold transition-colors"
                  style={{
                    minWidth: '52px',
                    minHeight: '44px',
                    color: active ? '#0F1923' : controlText,
                    background: active ? '#FF9900' : 'transparent',
                    cursor: 'pointer',
                  }}
                  aria-pressed={active}
                >
                  {globeDesignLabel(view)}
                </button>
              );
            })}
          </div>

          {!isListView && !isGeoLibreView && (
            <>
              <div
                className="flex items-center rounded-full p-1"
                style={{ background: controlBackground, border: `1px solid ${panelBorder}`, backdropFilter: 'blur(14px)' }}
                aria-label="Zoom controls"
              >
                <button type="button" onClick={() => onZoom('out')} aria-label="Zoom out" className="min-h-11 min-w-11 rounded-full text-sm font-bold" style={{ color: controlText }}>−</button>
                <button type="button" onClick={() => onZoom('in')} aria-label="Zoom in" className="min-h-11 min-w-11 rounded-full text-sm font-bold" style={{ color: controlText }}>+</button>
              </div>
              <button
                type="button"
                onClick={onNearMe}
                disabled={nearMeLoading}
                className="min-h-11 rounded-full px-4 text-xs font-bold transition-colors"
                style={{ background: controlBackground, border: `1px solid ${panelBorder}`, color: controlText, cursor: nearMeLoading ? 'wait' : 'pointer' }}
              >
                {nearMeLoading ? 'Locating…' : 'Near Me'}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
