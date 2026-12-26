import { useMemo, useState } from 'react';
import { useCategory } from '../hooks/useCategory';
import { builderLocationKey, hasMappedLocation } from '../utils/mapCoordinates';
import ProfileCard from './ProfileCard';

function Details({ member, onClose, darkMode, onRetry, category = 'cloud-clubs' }) {
  const { members, loading, error, requiresReload } = useCategory(category, true);
  const builders = category === 'community-builders';
  const hydrated = useMemo(() => {
    if (builders) {
      const keys = new Set((Array.isArray(member) ? member : [member]).map(builderLocationKey));
      const people = members.filter(person => hasMappedLocation(person) && keys.has(builderLocationKey(person)));
      return people.length === 1 ? people[0] : people;
    }
    const byId = new Map(members.map(group => [group.id, group]));
    // Keep the spotlight's verified campus coordinates, while restoring all
    // leader profiles and links from the original dataset.
    const resolve = group => ({ ...group, ...byId.get(group.id), lat: group.lat, lng: group.lng });
    return Array.isArray(member) ? member.map(resolve) : resolve(member);
  }, [member, members, builders]);

  const unavailable = error || (!loading && Array.isArray(hydrated) && !hydrated.length);
  const subject = builders ? 'Builder profiles' : 'group details';
  if (loading || unavailable) return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      if (event.key === 'Tab') {
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const index = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    }}>
      <div role="dialog" aria-modal="true" aria-label={builders ? subject : 'Student group details'} className="rounded-2xl p-6 shadow-xl" style={{ background: darkMode ? '#0F1923' : '#FFFFFF', color: darkMode ? '#FFFFFF' : '#0F1923' }}>
        <p role={unavailable ? 'alert' : 'status'}>{loading && error ? error : unavailable ? `Could not load ${subject}. Please try again.` : `Loading ${subject}…`}</p>
        <div className="mt-4 flex gap-4">
          {unavailable && <button type="button" onClick={requiresReload || !error ? () => window.location.reload() : onRetry}
            className="rounded-lg bg-orange-500 px-4 py-2 text-slate-950">{requiresReload || !error ? 'Reload page' : 'Try again'}</button>}
          <button type="button" autoFocus onClick={onClose} className="rounded-lg border px-4 py-2">Close</button>
        </div>
      </div>
    </div>
  );
  return <ProfileCard member={hydrated} onClose={onClose} darkMode={darkMode} />;
}

export default function SummaryProfileCard(props) {
  const [attempt, setAttempt] = useState(0);
  return <Details key={attempt} {...props} onRetry={() => setAttempt(value => value + 1)} />;
}
