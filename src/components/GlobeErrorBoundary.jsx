import { Component } from 'react';
import { isModuleLoadError } from '../utils/loadErrors';

export default class GlobeErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError(error) {
    return { hasError: true, reload: isModuleLoadError(error) };
  }

  componentDidUpdate(previousProps, previousState) {
    // Only reset an existing failure. A renderer can fail on the very update
    // that changed the key, and immediately retrying it would cause a loop.
    if (previousState.hasError && this.state.hasError && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, reload: false });
    }
  }

  componentDidCatch(error) {
    console.warn('Globe renderer failed, using fallback map.', error);
  }

  handleFailure = (error) => {
    this.setState({ hasError: true, reload: isModuleLoadError(error) });
  };

  // Context loss is a native, non-bubbling event. React error boundaries
  // alone cannot catch it (or rejected map startup promises).
  watchCanvas = (host) => {
    host.addEventListener('webglcontextlost', this.handleFailure, true);
    return () => host.removeEventListener('webglcontextlost', this.handleFailure, true);
  };

  render() {
    const { hasError, reload } = this.state;
    // Keep experiments mounted when only the graphics backend changes.
    // The selected event and running tour belong to the experiment.
    return (
      <div className={hasError ? 'globe-backup relative h-full w-full' : 'contents'}
        ref={hasError || this.props.watchContext === false ? null : this.watchCanvas}>
        <div className={hasError ? 'relative min-h-0 h-full' : 'contents'}>
          {hasError ? this.props.fallback : this.props.children(this.handleFailure)}
        </div>
        {hasError && (
          <div className="globe-recovery absolute right-3 top-3 z-30 rounded-xl bg-slate-950/90 px-3 text-xs text-white shadow" role="status">
            <span className="hidden sm:inline">3D globe unavailable. </span>
            <button type="button" className="min-h-11 cursor-pointer font-semibold text-amber-400 underline"
              onClick={() => reload ? window.location.reload() : this.setState({ hasError: false })}>
              {reload ? 'Reload page' : 'Retry globe'}
            </button>
          </div>
        )}
      </div>
    );
  }
}
