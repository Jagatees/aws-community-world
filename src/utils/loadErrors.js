// Offer recovery if a renderer, data file or panel never finishes loading.
export const LOAD_TIMEOUT_MS = 20_000;

// Chromium, Firefox, Safari and Vite use different messages for failed imports.
export function isModuleLoadError(error) {
  return error?.name === 'ChunkLoadError'
    || /dynamically imported module|importing a module script failed|loading chunk|unable to preload css/i.test(error?.message);
}
