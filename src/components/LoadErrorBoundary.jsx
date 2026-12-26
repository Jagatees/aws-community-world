import { Component, Suspense, useEffect, useState } from 'react';
import { LOAD_TIMEOUT_MS } from '../utils/loadErrors';

function LoadNotice({ label, onClose, closeLabel = 'Close', fallback, slow }) {
  if (fallback !== undefined) return fallback;
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-slate-950/60 p-4 text-white"
      onKeyDown={event => {
        if (onClose && event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}>
      <div role="alert" className="rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-lg">
        <p>{slow ? `Loading ${label} is taking longer than usual.` : `Could not load ${label}.`}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button className="min-h-11 rounded-lg bg-amber-400 px-4 font-semibold text-slate-950"
            type="button" onClick={() => window.location.reload()}>Reload page</button>
          {onClose && <button type="button" autoFocus className="min-h-11 rounded-lg border px-4" onClick={onClose}>{closeLabel}</button>}
        </div>
      </div>
    </div>
  );
}

// Don't reject a pending import. A late success should still replace this
// notice without a reload, even on a very slow connection.
export function DelayedLoadNotice({ children, ...options }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return slow ? <LoadNotice {...options} slow /> : children;
}

export function LoadablePanel({ children, pending = null, ...options }) {
  return (
    <LoadErrorBoundary {...options}>
      <Suspense fallback={<DelayedLoadNotice {...options}>{pending}</DelayedLoadNotice>}>
        {children}
      </Suspense>
    </LoadErrorBoundary>
  );
}

// React.lazy retains rejected module promises. Keep the rest of the page
// available and let the user fetch the current application bundle on reload.
export default class LoadErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous, previousState) {
    if (previousState.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    return this.state.failed ? <LoadNotice {...this.props} /> : this.props.children;
  }
}
