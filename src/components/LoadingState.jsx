export default function LoadingState({ message = 'Loading community…' }) {
  return (
    <div className="community-loading" role="status" aria-live="polite">
      <span className="community-loading__orb" aria-hidden="true" />
      <strong>AWS Community World</strong>
      <span>{message}</span>
    </div>
  );
}
