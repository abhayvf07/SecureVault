import authPattern from '../assets/backgrounds/auth-storage-pattern.svg';
import dashboardPattern from '../assets/backgrounds/dashboard-file-pattern.svg';
import sharingPattern from '../assets/backgrounds/secure-sharing-pattern.svg';
import activityPattern from '../assets/backgrounds/activity-network-pattern.svg';

const PATTERN_MAP = {
  auth: authPattern,
  dashboard: dashboardPattern,
  sharing: sharingPattern,
  activity: activityPattern,
};

/**
 * BackgroundPattern
 * Renders subtle, non-interactive, decorative local SVG background artwork.
 * Marked aria-hidden so screen readers never announce decorative graphics.
 */
const BackgroundPattern = ({ variant = 'dashboard', edgeOnly = false, className = '' }) => {
  const src = PATTERN_MAP[variant] || dashboardPattern;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-0 overflow-hidden z-0 ${className}`}
    >
      <img
        src={src}
        alt=""
        decoding="async"
        className={`w-full h-full object-cover opacity-[0.065] dark:opacity-[0.06] ${
          edgeOnly ? 'bg-pattern-edge-mask' : 'bg-pattern-mask'
        }`}
      />
    </div>
  );
};

export default BackgroundPattern;
