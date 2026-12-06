// SPDX-License-Identifier: GPL-3.0-or-later
import { useId } from 'react';

export interface SidekickOrb2030Props {
  size?: number;
  accentHex?: string;
  secondaryHex?: string;
  className?: string;
}

/**
 * Procedural 2030 spatial-computing glass orb emblem:
 * brushed titanium outer bezel, luminous crystalline core, specular caustic arc,
 * and orbital light ring. Infinite resolution, zero network bytes.
 */
export function SidekickOrb2030({
  size = 36,
  accentHex = '#2dd4bf',
  secondaryHex = '#38bdf8',
  className,
}: SidekickOrb2030Props) {
  const uid = useId().replace(/:/g, '');
  const coreId = `orb-core-${uid}`;
  const bezelId = `orb-bezel-${uid}`;
  const sheenId = `orb-sheen-${uid}`;
  const haloId = `orb-halo-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={accentHex} stopOpacity="0.45" />
          <stop offset="65%" stopColor={secondaryHex} stopOpacity="0.14" />
          <stop offset="100%" stopColor={secondaryHex} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={bezelId} x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="35%" stopColor={accentHex} stopOpacity="0.7" />
          <stop offset="70%" stopColor={secondaryHex} stopOpacity="0.5" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.9" />
        </linearGradient>
        <radialGradient id={coreId} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#f0fdfa" stopOpacity="0.95" />
          <stop offset="28%" stopColor={accentHex} stopOpacity="0.9" />
          <stop offset="68%" stopColor={secondaryHex} stopOpacity="0.65" />
          <stop offset="100%" stopColor="#050814" stopOpacity="0.96" />
        </radialGradient>
        <linearGradient id={sheenId} x1="18" y1="12" x2="46" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Ambient holographic aura */}
      <circle cx="32" cy="32" r="30" fill={`url(#${haloId})`} />

      {/* Brushed titanium outer ring */}
      <circle
        cx="32"
        cy="32"
        r="22.5"
        fill="#070b14"
        stroke={`url(#${bezelId})`}
        strokeWidth="2.2"
      />

      {/* Luminous glass sphere core */}
      <circle cx="32" cy="32" r="18.2" fill={`url(#${coreId})`} />

      {/* Subtle orbital ring (spatial 2030 accent) */}
      <g className="sidekick-orb-orbit">
        <ellipse
          cx="32"
          cy="32"
          rx="25"
          ry="9.5"
          transform="rotate(-24 32 32)"
          stroke={accentHex}
          strokeOpacity="0.62"
          strokeWidth="1.3"
        />
        <circle cx="53" cy="23" r="1.8" fill="#ffffff" fillOpacity="0.95" />
      </g>

      {/* Specular glass reflection */}
      <path
        d="M19 25C21.5 18 28.5 14.8 36 16.2C31.5 19 25 22.8 21.2 29.2C19.6 28.1 18.6 26.5 19 25Z"
        fill={`url(#${sheenId})`}
      />

      {/* Crisp inner star-spark */}
      <circle cx="26.5" cy="24.5" r="2.2" fill="#ffffff" fillOpacity="0.92" />
      <circle cx="40.5" cy="38.5" r="1.3" fill={accentHex} fillOpacity="0.85" />
    </svg>
  );
}
