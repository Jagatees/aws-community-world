function readMembers(module) {
  if (!Array.isArray(module?.default) || !module.default.length) throw new TypeError('Invalid directory data');
  return module.default;
}

// A failed summary chunk must not make the directory disappear when the full
// dataset is still available. Keep the second import lazy on healthy visits.
export async function loadDirectoryMapData(loadSummary, loadFull) {
  try {
    return readMembers(await loadSummary());
  } catch {
    return readMembers(await loadFull());
  }
}
