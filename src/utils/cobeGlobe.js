import createGlobe from 'cobe';

// React owns the host. Cobe owns the canvas and its positioning wrapper.
// All dimensions, including offsets, are in drawing-buffer pixels so the
// marker canvas can use exactly the same projection at fractional DPRs.
export function mountCobeGlobe(host, options) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  canvas.setAttribute('aria-hidden', 'true');
  const globe = createGlobe(canvas, { ...options, devicePixelRatio: 1 });
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  // Cobe returns a no-op renderer if the context or shader setup fails.
  if (!gl?.getParameter(gl.CURRENT_PROGRAM)) {
    globe.destroy();
    throw new Error('Unable to initialize the globe renderer.');
  }
  host.append(canvas.parentElement ?? canvas);
  return {
    update({ width, height, ...state }) {
      // Assigning the canvas dimensions resets WebGL even at the same size.
      if (canvas.width !== width || canvas.height !== height) {
        state.width = width;
        state.height = height;
      }
      globe.update(state);
    },
    destroy() {
      host.replaceChildren();
      globe.destroy();
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
