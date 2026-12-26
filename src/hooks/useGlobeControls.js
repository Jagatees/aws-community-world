import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { isValidCoordinate } from '../utils/mapCoordinates';

const ARROW_DELTAS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

export function globeKeyboardControls(label) {
  return {
    role: 'group',
    tabIndex: 0,
    'data-map-surface': '',
    'aria-label': label,
    'aria-description': 'Use arrow keys to move, plus and minus to zoom, and Home to recenter.',
  };
}

export function handleGlobeKey(event, { pan, zoom, reset }) {
  if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
  const delta = ARROW_DELTAS[event.key];
  if (delta) pan(...delta);
  else if (event.key === '+' || event.key === '=') zoom('in');
  else if (event.key === '-') zoom('out');
  else if (event.key === 'Home') reset();
  else return;
  event.preventDefault();
}

// Follow changes in the actual destination. Refreshing an event timer or
// rebuilding a member array must not take the camera away from a user drag.
export function useGlobeFocus(category, target, onFocus, ready = true) {
  const focus = useEffectEvent(onFocus);
  const previous = useRef({ category, focused: false });
  const { lat, lng, nonce } = target ?? {};
  useLayoutEffect(() => {
    if (!ready) return;
    const focused = isValidCoordinate({ lat, lng });
    if (focused) focus({ lat, lng });
    else if (previous.current.focused || previous.current.category !== category) focus(null);
    previous.current = { category, focused };
  }, [category, lat, lng, nonce, ready]);
}

// A zoom command is a button press. A newly mounted renderer (including a
// fallback or a retry) must not replay the last press from the previous view.
export function useGlobeZoom(command, onZoom, ready = true) {
  const previous = useRef(command);
  const zoom = useEffectEvent(onZoom);
  useEffect(() => {
    if (!ready || !command?.direction || previous.current === command) return;
    previous.current = command;
    zoom(command.direction);
  }, [command, ready]);
}

// React's delegated wheel listener is passive. Cancel browser scrolling only
// over the interactive surface, including when the pointer is over a label.
export function useGlobeWheel(ref, onWheel) {
  const handleWheel = useEffectEvent(onWheel);
  useEffect(() => {
    const surface = ref.current;
    if (!surface) return undefined;
    const wheel = event => {
      if (event.cancelable) event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1;
      handleWheel(event.deltaY * unit, event.deltaX * unit);
    };
    surface.addEventListener('wheel', wheel, { passive: false });
    return () => surface.removeEventListener('wheel', wheel);
  }, [ref]);
}
