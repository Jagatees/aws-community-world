// A tap can land on several exact locations even at maximum zoom. Keep
// their original pins and let the existing selection list resolve the tap.
// Area pins and summary pins have their own zoom / drill-down behavior.
const locations = new WeakMap();

function selectable(location) {
  return location && !location.exiting && !location.isApproximate && !location.forceSeparateMarker
    && !location.members.some(member => member.clusterOnly || member.forceSeparateMarker);
}

export function registerLocation(element, location) {
  if (element) locations.set(element, location);
}

export function markerSelection(primary, hits = []) {
  const members = primary.members;
  if (hits.length && selectable(primary)) {
    const selection = new Set(members);
    for (const hit of hits) {
      if (hit !== primary && selectable(hit) && hit.members[0]?.category === members[0]?.category) {
        for (const member of hit.members) selection.add(member);
      }
    }
    if (selection.size > members.length) return [...selection];
  }
  return members.length === 1 ? members[0] : members;
}

export function markerClickSelection(primary, event) {
  // Keyboard and assistive technology activation identify a specific pin.
  if (!event?.detail) return markerSelection(primary);
  const hits = document.elementsFromPoint(event.clientX, event.clientY)
    .map(element => locations.get(element)).filter(Boolean);
  return markerSelection(primary, hits);
}
