// Semi-transparent wireframe globe anchored in the bottom-right corner.

export default function WireGlobeButton({ onClick }) {
  return (
    <button
      type="button"
      className="wire-globe-btn"
      onClick={onClick}
      aria-label="Open clinic demand map"
      title="Open market demand map"
    >
      <svg viewBox="0 0 180 180" className="wire-globe-svg" aria-hidden="true">
        <defs>
          <clipPath id="wire-globe-clip">
            <circle cx="90" cy="90" r="80" />
          </clipPath>
        </defs>
        <circle cx="90" cy="90" r="80" className="wire-globe-rim" />
        <g clipPath="url(#wire-globe-clip)" className="wire-globe-grid">
          {/* Latitude parallels */}
          <line x1="10" y1="90" x2="170" y2="90" />
          <line x1="18" y1="62" x2="162" y2="62" />
          <line x1="18" y1="118" x2="162" y2="118" />
          <line x1="36" y1="36" x2="144" y2="36" />
          <line x1="36" y1="144" x2="144" y2="144" />
          {/* Rotating meridians */}
          <g className="wire-globe-meridians">
            <line x1="90" y1="10" x2="90" y2="170" />
            <ellipse cx="90" cy="90" rx="28" ry="80" />
            <ellipse cx="90" cy="90" rx="56" ry="80" />
            <ellipse cx="90" cy="90" rx="74" ry="80" />
          </g>
        </g>
      </svg>
      <span className="wire-globe-hint">MAP</span>
    </button>
  );
}
