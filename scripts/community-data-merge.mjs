export function mergeHeroDirectoryFields(hero, previous) {
  return {
    ...hero,
    location: hero.location || previous?.location || '',
  };
}

export function mergeStudentLeaders(currentLeaders = [], previousLeaders = []) {
  // AWS sometimes renders a missing leader as a linked em dash (/@%E2%80%94).
  const listed = currentLeaders.filter((leader) => !/^[—–-]$/.test(leader.name?.trim()));
  if (!listed.length) return previousLeaders;

  const normalize = (value) => String(value ?? '').trim().toLowerCase();
  const previousByProfileUrl = new Map(
    previousLeaders.filter((leader) => leader.profileUrl)
      .map((leader) => [normalize(leader.profileUrl), leader]),
  );

  return listed.map((leader) => {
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
      imageUrl: previous?.imageUrl || (leader.imageUrl?.startsWith('/assets/default-avatar-') ? '' : leader.imageUrl),
      ...(profileUrl ? { profileUrl } : {}),
    };
  });
}

export function enrichStudentLeader(leader, basicInfo) {
  // The directory card may only list an alias. Keep curated names and portraits.
  const alias = basicInfo?.alias;
  if (!alias || leader.profileUrl !== `https://builder.aws.com/community/@${alias}`) return leader;
  const updated = { ...leader };
  if (leader.name === alias && basicInfo.name?.trim()) updated.name = basicInfo.name.trim();
  if ((!leader.imageUrl || leader.imageUrl.startsWith('/assets/default-avatar-'))
    && basicInfo.avatar?.startsWith('https://avatars.builderprofile.aws.dev/')) {
    updated.imageUrl = basicInfo.avatar;
  }
  return updated;
}
