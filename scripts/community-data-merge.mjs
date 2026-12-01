export function mergeHeroDirectoryFields(hero, previous) {
  return {
    ...hero,
    location: hero.location || previous?.location || '',
  };
}
