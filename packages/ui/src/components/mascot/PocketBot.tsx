// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { MODE_THEMES, type BotMood, type WorkspaceMode } from '@dkg-mini/shared';
import type { DockSide } from '../../lib/tauri';
import { cn } from '../../lib/cn';
import { useMotionPaused } from '../../lib/visibility';

interface PocketBotProps {
  mood: BotMood;
  mode: WorkspaceMode;
  size?: 'sm' | 'md' | 'lg';
  dockSide?: DockSide;
  focusDnd?: boolean;
  accentHex?: string;
  secondaryHex?: string;
  glowRgba?: string;
  className?: string;
}

/*
 * Movement is plain CSS (see `pb-*` in index.css): idle plays gentle cycles and rests, and every
 * mood change is an expressive gesture. The head shell, floating crystal antenna, and ambient aura
 * live on separate compositor layers so animations stay fluid with zero per-frame JS overhead.
 */
const SIZE_MAP = {
  sm: 36,
  md: 46,
  lg: 64,
};

export function PocketBot({
  mood,
  mode,
  size = 'md',
  dockSide = 'right',
  focusDnd = false,
  accentHex,
  secondaryHex,
  glowRgba,
  className,
}: PocketBotProps) {
  const uid = useId().replace(/:/g, '');
  const [blinking, setBlinking] = useState(false);
  const [idleGlance, setIdleGlance] = useState(0);
  const baseTheme = MODE_THEMES[mode];
  const accent = accentHex ?? baseTheme.accentHex;
  const secondary = secondaryHex ?? baseTheme.secondaryHex;
  const glow = glowRgba ?? baseTheme.glowRgba;
  const px = SIZE_MAP[size];
  const paused = useMotionPaused();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (paused || reducedMotion) return;
    if (mood !== 'idle' && mood !== 'listening' && mood !== 'peeking') return;
    let timeoutId: ReturnType<typeof setTimeout>;
    let reopenId: ReturnType<typeof setTimeout>;
    const scheduleBlink = () => {
      const delay = 4800 + Math.random() * 4200;
      timeoutId = setTimeout(() => {
        setBlinking(true);
        reopenId = setTimeout(() => setBlinking(false), 135);
        scheduleBlink();
      }, delay);
    };
    scheduleBlink();
    return () => {
      clearTimeout(timeoutId);
      clearTimeout(reopenId);
      setBlinking(false);
    };
  }, [mood, paused, reducedMotion]);

  // Subtle curious micro-glance during idle so the robot head feels genuinely alive.
  useEffect(() => {
    if (paused || reducedMotion || mood !== 'idle') {
      setIdleGlance(0);
      return;
    }
    let timeoutId: ReturnType<typeof setTimeout>;
    let resetId: ReturnType<typeof setTimeout>;
    const scheduleGlance = () => {
      const delay = 7500 + Math.random() * 6500;
      timeoutId = setTimeout(() => {
        setIdleGlance(Math.random() > 0.5 ? 1.35 : -1.35);
        resetId = setTimeout(() => setIdleGlance(0), 1150);
        scheduleGlance();
      }, delay);
    };
    scheduleGlance();
    return () => {
      clearTimeout(timeoutId);
      clearTimeout(resetId);
      setIdleGlance(0);
    };
  }, [mood, paused, reducedMotion]);

  // Peeking leans and looks toward the screen, away from the docked edge.
  const peekSign = dockSide === 'right' ? -1 : 1;
  const gazeX = mood === 'peeking' ? peekSign * 2.4 : mood === 'idle' ? idleGlance : 0;
  const eyeRx = mood === 'listening' ? 3.2 : 2.9;
  const eyeRy = blinking ? 0.55 : mood === 'listening' ? 4.1 : mood === 'alert' ? 3.6 : 3.7;
  const antennaTip = mood === 'error' ? '#fb7185' : mood === 'alert' ? '#fbbf24' : accent;

  const eyeColor =
    mood === 'error'
      ? '#fb7185'
      : mood === 'alert'
        ? '#fbbf24'
        : accent;

  const visorStroke =
    mood === 'error'
      ? '#fb7185'
      : mood === 'alert'
        ? '#fbbf24'
        : accent;

  const shellGradId = `pb-shell-${uid}`;
  const crownGradId = `pb-crown-${uid}`;
  const visorGradId = `pb-visor-${uid}`;
  const glassSheenId = `pb-sheen-${uid}`;
  const scanGradId = `pb-scan-${uid}`;
  const earGradId = `pb-ear-${uid}`;

  return (
    <div
      className={cn('relative inline-flex items-center justify-center select-none', className)}
      style={{ width: px, height: px }}
      aria-label={`PocketBot mood: ${mood}${focusDnd ? ' (Focus DND)' : ''}`}
      data-mood={mood}
    >
      {/* Ambient mode aura behind sculpted robot head */}
      <div
        aria-hidden="true"
        className={cn('pointer-events-none absolute inset-0 rounded-full blur-md pb-aura', `pb-aura--${mood}`)}
        style={{ background: glow }}
      />

      <div
        className={cn('relative z-10 pb-body', `pb-body--${mood}`)}
        style={{ width: px, height: px, ['--pb-side' as string]: peekSign }}
      >
        {/* Floating crystal telemetry antenna on its own compositor layer */}
        <div
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-0 pb-antenna', `pb-antenna--${mood}`)}
        >
          <svg width={px} height={px} viewBox="0 0 64 64" fill="none" className="overflow-visible">
            {/* Tapered titanium stem + collar */}
            <path
              d="M28.5 18.5C29.5 16.5 34.5 16.5 35.5 18.5"
              stroke="#94a3b8"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <line
              x1="32"
              y1="17.2"
              x2="32"
              y2="10.2"
              stroke="#cbd5e1"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            {/* Outer holographic beacon halo */}
            <circle cx="32" cy="7.8" r="6.2" fill={antennaTip} fillOpacity="0.24" />
            {/* Faceted diamond crystal node */}
            <path
              d="M32 3.8L35.4 7.8L32 11.4L28.6 7.8Z"
              fill={antennaTip}
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="0.7"
            />
            <circle cx="31.3" cy="6.9" r="0.9" fill="#ffffff" fillOpacity="0.92" />
          </svg>
        </div>

        <svg
          width={px}
          height={px}
          viewBox="0 0 64 64"
          fill="none"
          className="relative overflow-visible"
        >
          <defs>
            {/* Ceramic-titanium brushed helmet shell */}
            <linearGradient id={shellGradId} x1="14" y1="16" x2="50" y2="55" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#434d72" />
              <stop offset="38%" stopColor="#262e4b" />
              <stop offset="100%" stopColor="#12172a" />
            </linearGradient>
            {/* Top specular dome highlight */}
            <linearGradient id={crownGradId} x1="20" y1="17" x2="44" y2="27" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.48" />
              <stop offset="55%" stopColor="#cbd5e1" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            {/* Deep curved obsidian panoramic visor */}
            <linearGradient id={visorGradId} x1="16" y1="24" x2="48" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#050814" />
              <stop offset="55%" stopColor="#0b1124" />
              <stop offset="100%" stopColor="#141d38" />
            </linearGradient>
            {/* Curved diagonal glass sheen on visor */}
            <linearGradient id={glassSheenId} x1="16" y1="25" x2="34" y2="38" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            {/* Thinking visor scanner light */}
            <linearGradient id={scanGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={accent} stopOpacity="0" />
              <stop offset="50%" stopColor={accent} stopOpacity="0.42" />
              <stop offset="100%" stopColor={accent} stopOpacity="0" />
            </linearGradient>
            {/* Metallic ear-pod gradient */}
            <linearGradient id={earGradId} x1="0" y1="28" x2="0" y2="44" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#64748b" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
          </defs>

          {/* Subtle precision corner reticle ticks when thinking or listening */}
          <path
            d="M8.5 17.5V11.5H14.5M55.5 17.5V11.5H49.5M8.5 48.5V54.5H14.5M55.5 48.5V54.5H49.5"
            stroke={accent}
            strokeWidth="1.4"
            strokeLinecap="round"
            className={cn('pb-reticle', `pb-reticle--${mood}`)}
            opacity={mood === 'thinking' || mood === 'listening' ? 0.92 : 0.28}
          />

          {/* Listening pose: animated acoustic wave arcs on both sides */}
          {mood === 'listening' && (
            <g className="pb-arcs" stroke={accent} strokeLinecap="round" fill="none">
              <path d="M5.5 29C3.2 33 3.2 39 5.5 43" strokeWidth="2.1" />
              <path d="M1.6 26C-2 32 -2 40 1.6 46" strokeWidth="1.7" strokeOpacity="0.6" />
              <path d="M58.5 29C60.8 33 60.8 39 58.5 43" strokeWidth="2.1" />
              <path d="M62.4 26C66 32 66 40 62.4 46" strokeWidth="1.7" strokeOpacity="0.6" />
            </g>
          )}

          {/* Sculpted metallic acoustic ear-pods with luminous status light bars */}
          <rect
            x="7.2"
            y="29.5"
            width="5.2"
            height="13"
            rx="2.6"
            fill={`url(#${earGradId})`}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.9"
          />
          <line
            x1="9.2"
            y1="32.5"
            x2="9.2"
            y2="39.5"
            stroke={visorStroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <rect
            x="51.6"
            y="29.5"
            width="5.2"
            height="13"
            rx="2.6"
            fill={`url(#${earGradId})`}
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="0.9"
          />
          <line
            x1="54.8"
            y1="32.5"
            x2="54.8"
            y2="39.5"
            stroke={visorStroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          {/* Sculpted 2030 Sidekick Robot Helmet (aerodynamic dome + contoured jaw) */}
          <path
            d="M32 17.2C45.5 17.2 52.8 23.2 52.8 35.2C52.8 46.8 46.2 53.2 32 53.2C17.8 53.2 11.2 46.8 11.2 35.2C11.2 23.2 18.5 17.2 32 17.2Z"
            fill={`url(#${shellGradId})`}
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="1.5"
          />

          {/* Crown dome specular gloss */}
          <path
            d="M19.5 22.8C23 19.6 27.4 18.6 32 18.6C36.6 18.6 41 19.6 44.5 22.8"
            stroke={`url(#${crownGradId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Subtle chin speaker vent micro-bar */}
          <line
            x1="28"
            y1="50.2"
            x2="36"
            y2="50.2"
            stroke={accent}
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeLinecap="round"
          />

          {/* Focus / DND Over-Ear Glowing Headphones */}
          <AnimatePresence initial={false}>
            {focusDnd && (
              <motion.g
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                style={{ transformOrigin: '32px 34px' }}
              >
                <path
                  d="M9.8 34.5C9.8 19.2 19.2 12.2 32 12.2C44.8 12.2 54.2 19.2 54.2 34.5"
                  stroke="#e2e8f0"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M10.4 34C10.4 20 19.5 13 32 13C44.5 13 53.6 20 53.6 34"
                  stroke={accent}
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  strokeOpacity="0.92"
                />
                <rect
                  x="4.8"
                  y="27"
                  width="7.8"
                  height="17"
                  rx="3.9"
                  fill="#0f172a"
                  stroke={accent}
                  strokeWidth="1.8"
                />
                <rect
                  x="51.4"
                  y="27"
                  width="7.8"
                  height="17"
                  rx="3.9"
                  fill="#0f172a"
                  stroke={accent}
                  strokeWidth="1.8"
                />
                <line x1="7.8" y1="31.2" x2="7.8" y2="39.8" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
                <line x1="56.2" y1="31.2" x2="56.2" y2="39.8" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
              </motion.g>
            )}
          </AnimatePresence>

          {/* Curved Panoramic Obsidian Visor */}
          <path
            d="M32 24.8C42.2 24.8 48.2 27.6 48.2 35.6C48.2 42.8 43.2 46.6 32 46.6C20.8 46.6 15.8 42.8 15.8 35.6C15.8 27.6 21.8 24.8 32 24.8Z"
            fill={`url(#${visorGradId})`}
            stroke={visorStroke}
            strokeOpacity="0.82"
            strokeWidth="1.35"
          />

          {/* Diagonal optical glass reflection across upper visor */}
          <path
            d="M18.2 32.8C18.6 28.4 22.8 26.2 29.8 26C25.2 27.8 21.2 30.2 18.8 34.4C18.4 33.9 18.2 33.4 18.2 32.8Z"
            fill={`url(#${glassSheenId})`}
          />

          {/* Soft holographic cheek warmth */}
          <ellipse
            cx="20.2"
            cy="40.4"
            rx="2.3"
            ry="1.3"
            fill="#f472b6"
            fillOpacity={mood === 'happy' ? 0.72 : mood === 'error' ? 0.15 : 0.34}
          />
          <ellipse
            cx="43.8"
            cy="40.4"
            rx="2.3"
            ry="1.3"
            fill="#f472b6"
            fillOpacity={mood === 'happy' ? 0.72 : mood === 'error' ? 0.15 : 0.34}
          />

          {/* Expressive Holographic Visor Face by Mood */}
          {mood === 'thinking' ? (
            <g>
              {/* Sweeping neural scan light */}
              <rect
                x="19"
                y="27"
                width="10"
                height="17"
                rx="4"
                fill={`url(#${scanGradId})`}
                className="pb-scan"
              />
              {[0, 1, 2].map((idx) => (
                <circle
                  key={idx}
                  cx={24.5 + idx * 7.5}
                  cy={35.8}
                  r="2.35"
                  fill={accent}
                  className="pb-dot"
                  style={{ animationDelay: `${idx * 140}ms` }}
                />
              ))}
            </g>
          ) : mood === 'happy' ? (
            <g>
              <path
                d="M21.8 35.8C23.2 32.2 26.8 32.2 28.2 35.8"
                stroke={accent}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M35.8 35.8C37.2 32.2 40.8 32.2 42.2 35.8"
                stroke={accent}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M27.8 39.8C30.1 42.6 33.9 42.6 36.2 39.8"
                stroke="#34d399"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </g>
          ) : mood === 'sending' ? (
            <g>
              {/* Energized forward launch eyes */}
              <path
                d="M22.2 32.2L27.4 35L22.2 37.8"
                stroke={accent}
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M41.8 32.2L36.6 35L41.8 37.8"
                stroke={accent}
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M28.4 40.2C30.6 42.1 33.4 42.1 35.6 40.2"
                stroke="#34d399"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </g>
          ) : mood === 'alert' ? (
            <g>
              {/* Sharp amber diamond-focus eyes */}
              <path d="M25 31L28.2 35L25 39L21.8 35Z" fill="#fbbf24" />
              <path d="M39 31L42.2 35L39 39L35.8 35Z" fill="#fbbf24" />
              <circle cx="25" cy="34.2" r="0.9" fill="#ffffff" />
              <circle cx="39" cy="34.2" r="0.9" fill="#ffffff" />
              <ellipse cx="32" cy="41.2" rx="2.3" ry="1.8" stroke="#fbbf24" strokeWidth="1.7" />
            </g>
          ) : mood === 'error' ? (
            <g>
              {/* Expressive crimson X + dizzy ring + wavy oops mouth */}
              <path d="M22.5 32L27.5 37M27.5 32L22.5 37" stroke="#fb7185" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="39" cy="34.5" r="2.9" stroke="#fb7185" strokeWidth="1.9" />
              <circle cx="39" cy="34.5" r="0.95" fill="#fb7185" />
              <path
                d="M27.2 41.2C28.8 39.4 30.4 39.4 32 41.2C33.6 43 35.2 43 36.8 41.2"
                stroke="#fb7185"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </g>
          ) : (
            <g>
              {/* Sculpted luminous holographic eyes (idle / listening / peeking) */}
              <ellipse data-eye="left" cx={25 + gazeX} cy={34.8} rx={eyeRx} ry={eyeRy} fill={eyeColor} />
              <ellipse cx={39 + gazeX} cy={34.8} rx={eyeRx} ry={eyeRy} fill={eyeColor} />
              {!blinking && (
                <>
                  {/* Bright inner ocular sparkle */}
                  <circle cx={25.9 + gazeX * 1.25} cy={33.3} r="1.15" fill="#ffffff" />
                  <circle cx={39.9 + gazeX * 1.25} cy={33.3} r="1.15" fill="#ffffff" />
                  <circle cx={24.1 + gazeX} cy={36.4} r="0.55" fill="#ffffff" fillOpacity="0.65" />
                  <circle cx={38.1 + gazeX} cy={36.4} r="0.55" fill="#ffffff" fillOpacity="0.65" />
                </>
              )}
              {mood === 'peeking' && (
                <path
                  d={peekSign < 0 ? 'M19.8 29.8C21.6 28 24.4 27.6 26.4 28.6' : 'M37.6 28.6C39.6 27.6 42.4 28 44.2 29.8'}
                  stroke={accent}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
              {mood === 'listening' ? (
                <ellipse cx="32" cy="41.4" rx="2.1" ry="1.9" stroke={secondary} strokeWidth="1.7" />
              ) : (
                <path
                  d="M28.6 40.2C30.6 42 33.4 42 35.4 40.2"
                  stroke={secondary}
                  strokeWidth="1.85"
                  strokeLinecap="round"
                />
              )}
            </g>
          )}

          {/* Happy celebration sparkles */}
          <AnimatePresence>
            {mood === 'happy' && (
              <motion.g
                initial={{ opacity: 0, scale: 0.4 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.4 }}
              >
                <path
                  d="M8.5 17.5L9.7 14.5L10.9 17.5L13.9 18.7L10.9 19.9L9.7 22.9L8.5 19.9L5.5 18.7Z"
                  fill="#facc15"
                  className="pb-spark"
                />
                <path
                  d="M53.5 13.5L54.5 11L55.5 13.5L58 14.5L55.5 15.5L54.5 18L53.5 15.5L51 14.5Z"
                  fill={accent}
                  className="pb-spark"
                  style={{ animationDelay: '120ms' }}
                />
              </motion.g>
            )}
          </AnimatePresence>

          {/* Sending launch packet spark */}
          {mood === 'sending' && (
            <g className="pb-plane">
              <path d="M44 20L55 14.5L49.5 25L47 21L44 20Z" fill={accent} stroke="#ffffff" strokeWidth="0.85" />
            </g>
          )}

          {/* Alert ringing golden bell beside head */}
          <AnimatePresence>
            {mood === 'alert' && (
              <motion.g
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                style={{ transformOrigin: '54px 16px' }}
              >
                <g className="pb-bell">
                  <path
                    d="M50 18C50 15.2 51.8 13.5 54 13.5C56.2 13.5 58 15.2 58 18V20.5L59.5 22H48.5L50 20.5V18Z"
                    fill="#fbbf24"
                    stroke="#fff7ed"
                    strokeWidth="0.9"
                  />
                  <circle cx="54" cy="23.2" r="1.2" fill="#f97316" />
                </g>
              </motion.g>
            )}
          </AnimatePresence>
        </svg>
      </div>
    </div>
  );
}
