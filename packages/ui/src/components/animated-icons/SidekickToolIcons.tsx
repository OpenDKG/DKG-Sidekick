// SPDX-License-Identifier: GPL-3.0-or-later
import { motion } from 'motion/react';

export interface SidekickIconProps {
  color?: string;
  size?: number;
  active?: boolean;
  hovered?: boolean;
}

const SPRING = { type: 'spring' as const, stiffness: 440, damping: 18 };

/** Full-screen capture: luminous glass display with shutter flash on hover. */
export function SidekickScreenIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.12 } : { scale: 1 }}
      transition={SPRING}
    >
      <rect x="3" y="4.5" width="18" height="12.5" rx="3.4" fill={color} fillOpacity={active || hovered ? 0.18 : 0.08} stroke={color} strokeWidth="1.75" />
      <path d="M9 20H15M12 17V20" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <motion.circle
        cx="12"
        cy="10.75"
        r="2.2"
        fill={color}
        animate={hovered ? { scale: [1, 1.38, 1], opacity: [0.65, 1, 0.85] } : { scale: 1, opacity: 0.55 }}
        transition={{ duration: 0.35 }}
      />
    </motion.svg>
  );
}

/** Region crop: precision viewfinder brackets that snap smoothly on hover. */
export function SidekickCropIcon({ color = 'currentColor', size = 15, hovered }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.12 } : { scale: 1 }}
      transition={SPRING}
    >
      <motion.path
        d="M4 9V6.5C4 5.1 5.1 4 6.5 4H9M15 4H17.5C18.9 4 20 5.1 20 6.5V9M20 15V17.5C20 18.9 18.9 20 17.5 20H15M9 20H6.5C5.1 20 4 18.9 4 17.5V15"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        animate={hovered ? { scale: 0.91 } : { scale: 1 }}
        style={{ transformOrigin: '12px 12px' }}
        transition={SPRING}
      />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1.8" fill={color} fillOpacity={hovered ? 0.24 : 0.10} stroke={color} strokeWidth="1.4" />
    </motion.svg>
  );
}

/** Video record: beveled lens housing with pulsing record core. */
export function SidekickVideoIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.12 } : { scale: 1 }}
      transition={SPRING}
    >
      <rect x="3" y="6" width="13.5" height="12" rx="3.4" fill={color} fillOpacity={active || hovered ? 0.22 : 0.1} stroke={color} strokeWidth="1.75" />
      <path d="M16.5 10.2L20.5 7.8C21.1 7.45 21.8 7.88 21.8 8.58V15.42C21.8 16.12 21.1 16.55 20.5 16.2L16.5 13.8V10.2Z" fill={color} fillOpacity="0.2" stroke={color} strokeWidth="1.65" strokeLinejoin="round" />
      <motion.circle
        cx="8.5"
        cy="12"
        r="2"
        fill={active ? '#f43f5e' : color}
        animate={active ? { scale: [1, 1.35, 1], opacity: [1, 0.4, 1] } : { scale: 1 }}
        transition={active ? { duration: 1.1, repeat: Infinity } : { duration: 0.2 }}
      />
    </motion.svg>
  );
}

/** Audio wave icon with animated sound arcs. */
export function SidekickAudioIcon({ color = 'currentColor', size = 15, active, hovered }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.12 } : { scale: 1 }}
      transition={SPRING}
    >
      <path d="M5 10H8.5L13.5 5.8V18.2L8.5 14H5C4.2 14 3.5 13.3 3.5 12.5V11.5C3.5 10.7 4.2 10 5 10Z" fill={color} fillOpacity={active ? 0.22 : 0.08} stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      {active ? (
        <>
          <motion.path d="M16.5 9.2C17.6 10.5 17.6 13.5 16.5 14.8" stroke={color} strokeWidth="1.75" strokeLinecap="round" animate={hovered ? { x: [0, 1, 0] } : { x: 0 }} />
          <motion.path d="M19.2 7C21.2 9.7 21.2 14.3 19.2 17" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeOpacity="0.7" animate={hovered ? { x: [0, 1.4, 0] } : { x: 0 }} />
        </>
      ) : (
        <path d="M16.5 9.5L21 14.5M21 9.5L16.5 14.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      )}
    </motion.svg>
  );
}

/** Floating Pill mode icon. */
export function SidekickPipIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.1 } : { scale: 1 }} transition={SPRING}>
      <rect x="3" y="4.5" width="18" height="15" rx="3.5" fill={color} fillOpacity="0.06" stroke={color} strokeWidth="1.7" />
      <motion.rect
        x="11.5"
        y="11"
        width="7.5"
        height="6"
        rx="2"
        fill={color}
        fillOpacity={active || hovered ? 0.35 : 0.2}
        stroke={color}
        strokeWidth="1.6"
        animate={hovered ? { x: -1, y: -1 } : { x: 0, y: 0 }}
        transition={SPRING}
      />
    </motion.svg>
  );
}

/** Captures folder icon with animated front tab. */
export function SidekickFolderIcon({ color = 'currentColor', size = 15, hovered }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12 } : { scale: 1 }} transition={SPRING}>
      <path d="M3.5 7.5C3.5 6.1 4.6 5 6 5H9.6L11.4 7H18C19.4 7 20.5 8.1 20.5 9.5V17C20.5 18.4 19.4 19.5 18 19.5H6C4.6 19.5 3.5 18.4 3.5 17V7.5Z" fill={color} fillOpacity={hovered ? 0.22 : 0.10} stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <motion.path d="M3.5 10.5H20.5" stroke={color} strokeWidth="1.5" strokeOpacity="0.6" animate={hovered ? { y: -0.8 } : { y: 0 }} />
    </motion.svg>
  );
}

/** Mini calculator keypad tile. */
export function SidekickCalcIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12, rotate: [-2, 2, 0] } : { scale: 1, rotate: 0 }} transition={SPRING}>
      <rect x="4.5" y="3" width="15" height="18" rx="3.5" fill={color} fillOpacity={active || hovered ? 0.16 : 0.08} stroke={color} strokeWidth="1.75" />
      <rect x="7.5" y="6" width="9" height="3.2" rx="1" fill={color} fillOpacity="0.28" />
      <circle cx="8.8" cy="13" r="1.1" fill={color} />
      <circle cx="12" cy="13" r="1.1" fill={color} />
      <circle cx="15.2" cy="13" r="1.1" fill={color} />
      <circle cx="8.8" cy="16.8" r="1.1" fill={color} />
      <circle cx="12" cy="16.8" r="1.1" fill={color} />
      <circle cx="15.2" cy="16.8" r="1.15" fill={active ? '#f59e0b' : color} />
    </motion.svg>
  );
}

/** Focus Timer (Pomodoro) circular ring with animated sweeping hand. */
export function SidekickTimerIcon({
  color = 'currentColor',
  size = 15,
  hovered,
  active,
  progress = 0,
}: SidekickIconProps & { progress?: number }) {
  const circumference = 2 * Math.PI * 7.5;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12 } : { scale: 1 }} transition={SPRING}>
      <path d="M9.5 3H14.5M12 3V5.5" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="13" r="7.5" fill={color} fillOpacity={active ? 0.16 : 0.07} stroke={color} strokeOpacity="0.35" strokeWidth="1.75" />
      <circle cx="12" cy="13" r="7.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={active ? dashOffset : 0} transform="rotate(-90 12 13)" />
      <motion.path
        d="M12 13L12 9.2"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        style={{ transformOrigin: '12px 13px' }}
        animate={active ? { rotate: 360 } : hovered ? { rotate: 45 } : { rotate: 0 }}
        transition={active ? { duration: 4, repeat: Infinity, ease: 'linear' } : SPRING}
      />
    </motion.svg>
  );
}

/** World Clock / Timezone globe icon with gentle meridian rotation on hover. */
export function SidekickWorldClockIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12, rotate: 12 } : { scale: 1, rotate: 0 }} transition={SPRING}>
      <circle cx="12" cy="12" r="8.5" fill={color} fillOpacity={active || hovered ? 0.18 : 0.08} stroke={color} strokeWidth="1.75" />
      <ellipse cx="12" cy="12" rx="3.8" ry="8.5" stroke={color} strokeWidth="1.4" strokeOpacity="0.72" />
      <path d="M3.8 12H20.2" stroke={color} strokeWidth="1.4" strokeOpacity="0.72" />
    </motion.svg>
  );
}

/** Quick Security / Passphrase & UUID Generator key-spark icon. */
export function SidekickQuickKeyIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12, rotate: -10 } : { scale: 1, rotate: 0 }} transition={SPRING}>
      <circle cx="8.5" cy="12" r="4" fill={color} fillOpacity={active || hovered ? 0.22 : 0.10} stroke={color} strokeWidth="1.75" />
      <path d="M12.5 12H20.5M17.5 12V15.2M20.2 12V14.4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </motion.svg>
  );
}

/** Quick Command (Ctrl+K) crystal diamond launcher icon. */
export function SidekickCommandIcon({ color = 'currentColor', size = 15, hovered }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14, rotate: 10 } : { scale: 1, rotate: 0 }} transition={SPRING}>
      <path
        d="M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9ZM9 9H15M9 9V15M15 9V6.5A2.5 2.5 0 1 1 17.5 9H15ZM15 9V15M15 15H17.5A2.5 2.5 0 1 1 15 17.5V15ZM15 15H9M9 15H6.5A2.5 2.5 0 1 0 9 17.5V15Z"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </motion.svg>
  );
}

/** Distinct DKG-Wiki Knowledge Constellation layers icon. */
export function SidekickWikiIcon({ color = 'currentColor', size = 15, hovered, active }: SidekickIconProps) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14 } : { scale: 1 }} transition={SPRING}>
      <motion.path
        d="M12 5L19 9L12 13L5 9L12 5Z"
        fill={color}
        fillOpacity={active || hovered ? 0.28 : 0.14}
        stroke={color}
        strokeWidth="1.7"
        strokeLinejoin="round"
        animate={hovered ? { y: -1 } : { y: 0 }}
        transition={SPRING}
      />
      <path d="M5 13L12 17L19 13" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <motion.path
        d="M5 16.8L12 20.5L19 16.8"
        stroke={color}
        strokeWidth="1.7"
        strokeOpacity="0.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        animate={hovered ? { y: 0.8 } : { y: 0 }}
        transition={SPRING}
      />
    </motion.svg>
  );
}

/** Distinct Compact ↔ Full-Height Edge Sidebar morph icon (vertical stretch arrows in frame). */
export function SidekickSidebarMorphIcon({
  color = 'currentColor',
  size = 15,
  expanded,
  hovered,
}: SidekickIconProps & { expanded: boolean }) {
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.12 } : { scale: 1 }} transition={SPRING}>
      <rect x="4" y="3.5" width="16" height="17" rx="3.5" fill={color} fillOpacity={expanded ? 0.16 : 0.06} stroke={color} strokeWidth="1.75" />
      {expanded ? (
        <>
          <motion.path d="M12 6.5V10.5M9.5 8.5L12 11L14.5 8.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <motion.path d="M12 17.5V13.5M9.5 15.5L12 13L14.5 15.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <motion.path d="M12 10.5V6.5M9.5 8.5L12 6L14.5 8.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" animate={hovered ? { y: -0.8 } : { y: 0 }} />
          <motion.path d="M12 13.5V17.5M9.5 15.5L12 18L14.5 15.5" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" animate={hovered ? { y: 0.8 } : { y: 0 }} />
        </>
      )}
    </motion.svg>
  );
}

/** Distinct animated 7-Theme Icon: Warm Paper, Mineral Marble, Brushed Platinum, Fluid Glass, Quiet Obsidian, Smoked Titanium, Warm Espresso. */
export function SidekickThemeIcon({
  theme,
  color = 'currentColor',
  size = 15,
  hovered,
}: SidekickIconProps & {
  theme: 'daylight' | 'stone' | 'platinum' | 'midnight' | 'obsidian' | 'titanium' | 'matte';
}) {
  if (theme === 'daylight') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { rotate: 45, scale: 1.14 } : { rotate: 0, scale: 1 }} transition={SPRING}>
        <circle cx="12" cy="12" r="4.2" fill="#d97706" fillOpacity="0.32" stroke="#b45309" strokeWidth="1.75" />
        <path d="M12 3V5.2M12 18.8V21M3 12H5.2M18.8 12H21M5.6 5.6L7.2 7.2M16.8 16.8L18.4 18.4M18.4 5.6L16.8 7.2M7.2 16.8L5.6 18.4" stroke="#d97706" strokeWidth="1.75" strokeLinecap="round" />
      </motion.svg>
    );
  }
  if (theme === 'stone') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14, y: -0.6 } : { scale: 1, y: 0 }} transition={SPRING}>
        {/* Sculpted faceted mineral marble monolith */}
        <path
          d="M7.5 4.8L16.5 4.8L20.2 10.6L16.8 19.2L7.2 19.2L3.8 10.6Z"
          fill="#64748b"
          fillOpacity="0.24"
          stroke={color}
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M7.5 4.8L10.4 10.4L16.5 4.8M3.8 10.6L10.4 10.4L20.2 10.6M10.4 10.4L16.8 19.2"
          stroke={color}
          strokeOpacity="0.65"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.svg>
    );
  }
  if (theme === 'platinum') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14, rotate: 6 } : { scale: 1, rotate: 0 }} transition={SPRING}>
        {/* Machined brushed-platinum metallic bar with specular sheen */}
        <rect
          x="3.5"
          y="6.2"
          width="17"
          height="11.6"
          rx="3"
          fill="#94a3b8"
          fillOpacity="0.28"
          stroke={color}
          strokeWidth="1.75"
        />
        <path
          d="M6.8 15.2L11.6 8.8M11.8 15.2L15.4 10.4"
          stroke={color}
          strokeOpacity="0.85"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="17.2" cy="9.4" r="1" fill="#38bdf8" />
      </motion.svg>
    );
  }
  if (theme === 'obsidian') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14 } : { scale: 1 }} transition={SPRING}>
        <circle cx="12" cy="12" r="8" fill="#0d0f14" stroke={color} strokeWidth="1.75" />
        <path d="M12 4A8 8 0 0 1 12 20Z" fill={color} fillOpacity="0.82" />
      </motion.svg>
    );
  }
  if (theme === 'titanium') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14, rotate: 6 } : { scale: 1, rotate: 0 }} transition={SPRING}>
        <rect x="4" y="5.5" width="16" height="13" rx="3.2" fill="#252b35" stroke={color} strokeWidth="1.75" />
        <path d="M7 10H17M7 14H14.5" stroke={color} strokeOpacity="0.8" strokeWidth="1.5" strokeLinecap="round" />
      </motion.svg>
    );
  }
  if (theme === 'matte') {
    return (
      <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { scale: 1.14 } : { scale: 1 }} transition={SPRING}>
        {/* Matte carbon textured square with tactile grain stipples */}
        <rect x="4" y="4" width="16" height="16" rx="4" fill="#18191c" fillOpacity="0.65" stroke={color} strokeWidth="1.75" />
        <circle cx="9" cy="9.2" r="1.15" fill={color} fillOpacity="0.9" />
        <circle cx="15" cy="9.2" r="1.15" fill={color} fillOpacity="0.55" />
        <circle cx="12" cy="12.2" r="1.15" fill={color} fillOpacity="0.75" />
        <circle cx="9" cy="15.2" r="1.15" fill={color} fillOpacity="0.55" />
        <circle cx="15" cy="15.2" r="1.15" fill={color} fillOpacity="0.9" />
      </motion.svg>
    );
  }
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" animate={hovered ? { rotate: -14, scale: 1.14 } : { rotate: 0, scale: 1 }} transition={SPRING}>
      <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5A7.5 7.5 0 1 0 19.5 14.5Z" fill="#818cf8" fillOpacity="0.28" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <circle cx="17.5" cy="6.5" r="1.2" fill="#38bdf8" />
    </motion.svg>
  );
}

/** 13. Support / Donate — warm beating heart with gentle spark on hover */
export function SidekickDonateIcon({ color = '#e11d48', size = 13, hovered }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.18 } : { scale: 1 }}
      transition={SPRING}
    >
      <path
        d="M12 20.2C12 20.2 4.2 15.1 4.2 9.4C4.2 6.6 6.4 4.5 9.1 4.5C10.6 4.5 11.5 5.2 12 6.1C12.5 5.2 13.4 4.5 14.9 4.5C17.6 4.5 19.8 6.6 19.8 9.4C19.8 15.1 12 20.2 12 20.2Z"
        fill={color}
        fillOpacity={hovered ? 0.34 : 0.18}
        stroke={color}
        strokeWidth="1.85"
        strokeLinejoin="round"
      />
    </motion.svg>
  );
}

/** 14. Official Website — sleek rotating meridian globe */
export function SidekickWebsiteIcon({ color = 'currentColor', size = 13, hovered }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.16, rotate: 14 } : { scale: 1, rotate: 0 }}
      transition={SPRING}
    >
      <circle cx="12" cy="12" r="8.5" fill={color} fillOpacity={hovered ? 0.14 : 0.05} stroke={color} strokeWidth="1.75" />
      <ellipse cx="12" cy="12" rx="4" ry="8.5" stroke={color} strokeWidth="1.45" />
      <path d="M4.2 9.2H19.8M4.2 14.8H19.8" stroke={color} strokeWidth="1.35" strokeLinecap="round" />
    </motion.svg>
  );
}

/** 15. GitHub Repository — crisp open-source mark */
export function SidekickGitHubIcon({ color = 'currentColor', size = 13, hovered }: SidekickIconProps) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      animate={hovered ? { scale: 1.16, y: -0.6 } : { scale: 1, y: 0 }}
      transition={SPRING}
    >
      <path
        d="M9 19C4.7 20.4 4.7 16.5 3 16M15 21V17.5C15 16.4 14.9 15.9 14.4 15.3C17.2 15 20 13.9 20 9.1C20 7.8 19.5 6.7 18.7 5.8C19 5.1 19 3.7 18.5 3C18.5 3 17.4 2.7 15.1 4.2C13.9 3.9 12.1 3.9 10.9 4.2C8.6 2.7 7.5 3 7.5 3C7 3.7 7 5.1 7.3 5.8C6.5 6.7 6 7.8 6 9.1C6 13.9 8.8 15 11.6 15.3C11.1 15.9 11 16.4 11 17.5V21"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </motion.svg>
  );
}
