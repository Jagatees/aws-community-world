/**
 * Groups records only when their source coordinates are identical.
 *
 * Nearby records remain separate so every marker is placed at the latitude
 * and longitude supplied by its source JSON entry.
 *
 * @param {import('../types').Member[]} members
 * @returns {{ lat: number, lng: number, members: import('../types').Member[], forceSeparateMarker?: boolean }[]}
 */
export function clusterMembersByCoordinates(members) {
  const clusters = [];
  const clustersByCoordinates = new Map();

  for (const member of members) {
    if (!isValidCoordinate(member)) continue;
    if (member.forceSeparateMarker) {
      clusters.push({
        lat: member.lat,
        lng: member.lng,
        members: [member],
        forceSeparateMarker: true,
      });
      continue;
    }

    const coordinateKey = `${member.lat}:${member.lng}`;
    const existing = clustersByCoordinates.get(coordinateKey);

    if (existing) {
      existing.members.push(member);
      continue;
    }

    const cluster = {
      lat: member.lat,
      lng: member.lng,
      members: [member],
    };
    clustersByCoordinates.set(coordinateKey, cluster);
    clusters.push(cluster);
  }

  return clusters;
}

export function isValidCoordinate(point) {
  return Number.isFinite(point?.lat) && Math.abs(point.lat) <= 90
    && Number.isFinite(point.lng) && Math.abs(point.lng) <= 180;
}

// Use the same precision and location name when generating a Builder
// summary and when resolving it back to the profiles behind the marker.
export function builderLocationKey(builder) {
  return `${builder.location || 'Unknown'}|${builder.lat.toFixed(4)}|${builder.lng.toFixed(4)}`;
}

// The directory uses 0,0 for unknown locations. The equator and prime
// meridian are individually valid, as is 0,0 for an explicit camera target.
export function hasMappedLocation(member) {
  return isValidCoordinate(member) && (member.lat !== 0 || member.lng !== 0);
}

export function getLocationCenter(members) {
  let lat = 0;
  let sin = 0;
  let cos = 0;
  let count = 0;
  let first;
  for (const member of members) {
    if (!hasMappedLocation(member)) continue;
    first ??= member;
    lat += member.lat;
    const radians = member.lng * Math.PI / 180;
    sin += Math.sin(radians);
    cos += Math.cos(radians);
    count++;
  }
  if (!count) return null;
  // E.g. 179 E and 179 W are neighbours, not a selection near Greenwich.
  const lng = Math.hypot(sin, cos) < 1e-8 ? first.lng : Math.atan2(sin, cos) * 180 / Math.PI;
  return { lat: lat / count, lng };
}
