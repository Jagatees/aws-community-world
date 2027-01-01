import './RecapButton.css';

export default function RecapButton({ onOpen }) {
  return (
    <button type="button" className="recap-trigger" aria-haspopup="dialog"
      aria-label="AWS Globe Recap 2026" onClick={onOpen}>
      <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
        <path d="M3 10v4m4-9v14m5-17v20m5-15v10m4-7v4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      <span><span className="recap-brand">AWS Globe </span>Recap 2026</span>
    </button>
  );
}
