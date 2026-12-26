import { getLocationCenter, hasMappedLocation } from './mapCoordinates.js';
import { getMemberCountry } from './memberMarkers.js';

// Keep the globe, directory and cluster searches consistent. Leaders are
// structured records: joining ledBy itself produces "[object Object]".
export function getMemberSearchText(member) {
  const leaderNames = Array.isArray(member.ledBy)
    ? member.ledBy.map((leader) => typeof leader === 'string' ? leader : leader?.name)
    : [];

  return [
    member.name,
    member.title,
    member.authorName,
    member.location,
    member.country,
    member.city,
    member.address,
    member.tag,
    member.tags,
    member.heroType,
    member.hero_type,
    member.builderType,
    member.specialization,
    member.organization,
    member.company,
    member.role,
    member.description,
    member.eventFormat,
    member.offerings,
    member.recognitionStatus,
    ...leaderNames,
  ].flat().filter((value) => typeof value === 'string').join(' ').toLocaleLowerCase();
}

// A country search may match dozens of cities on the far side of the globe.
// Keep unrelated multi-country results at overview.
export function getSearchFocusTarget(members) {
  const first = members[0];
  if (!hasMappedLocation(first)) return null;
  if (members.every(member => member.lat === first.lat && member.lng === first.lng)) {
    return { lat: first.lat, lng: first.lng };
  }
  const country = getMemberCountry(first);
  return country && country !== 'Unknown' && members.every(member => getMemberCountry(member) === country)
    ? getLocationCenter(members)
    : null;
}
