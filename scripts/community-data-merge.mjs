export function mergeHeroDirectoryFields(hero, previous) {
  return {
    ...hero,
    location: hero.location || previous?.location || '',
  };
}

export function mergeStudentLeaders(currentLeaders = [], previousLeaders = []) {
  if (!currentLeaders.length) return previousLeaders;

  const normalize = (value) => String(value ?? '').trim().toLowerCase();
  const previousByProfileUrl = new Map(
    previousLeaders.filter((leader) => leader.profileUrl)
      .map((leader) => [normalize(leader.profileUrl), leader]),
  );

  return currentLeaders.map((leader) => {
    // A position on the card can change owners. Only reuse metadata for the
    // same profile, or an unambiguous name when a profile URL is missing.
    const sameName = previousLeaders.filter((previous) => (
      normalize(previous.name) === normalize(leader.name)
      && (!leader.profileUrl || !previous.profileUrl)
    ));
    const previous = previousByProfileUrl.get(normalize(leader.profileUrl))
      || (sameName.length === 1 ? sameName[0] : undefined);
    const profileUrl = leader.profileUrl || previous?.profileUrl;
    return {
      ...previous,
      ...leader,
      name: previous?.name || leader.name,
      imageUrl: previous?.imageUrl || leader.imageUrl,
      ...(profileUrl ? { profileUrl } : {}),
    };
  });
}
