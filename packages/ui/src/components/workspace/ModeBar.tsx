// SPDX-License-Identifier: GPL-3.0-or-later
import { useContext, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { WORKSPACE_MODES, type UiCustomization, type WorkspaceMode } from '@dkg-mini/shared';
import { getIconShapeStyle, isLightSurfaceTheme, resolveModeTheme, SPRING_TAB } from '../../lib/theme';
import { UiThemeContext } from '../../lib/customizationContext';
import { playClickTick } from '../../lib/sound';
import { cn } from '../../lib/cn';
import { MODE_ICON_MAP } from '../animated-icons';

interface ModeBarProps {
  activeMode: WorkspaceMode;
  counts: Record<WorkspaceMode, number>;
  customization: UiCustomization;
  hasRunningHandoff?: boolean;
  variant?: 'top' | 'mobile-bottom';
  onSelectMode: (mode: WorkspaceMode) => void;
}

export function ModeBar({
  activeMode,
  counts,
  customization,
  hasRunningHandoff = false,
  variant = 'top',
  onSelectMode,
}: ModeBarProps) {
  const [hoveredMode, setHoveredMode] = useState<WorkspaceMode | null>(null);
  const surfaceTheme = useContext(UiThemeContext);
  const isLightSurface = isLightSurfaceTheme(surfaceTheme);
  const shapeStyle = getIconShapeStyle(customization.iconShape);
  // <MotionConfig> does not stop shared-layout travel, so drop the shared id: the highlight
  // then fades in on the chosen tab instead of sliding to it.
  const reducedMotion = useReducedMotion();

  return (
    <nav
      role="tablist"
      aria-label="Workspace modes"
      aria-orientation="horizontal"
      className={cn(
        'grid grid-cols-7 gap-0.5 rounded-[22px] p-1 cozy-morph',
        variant === 'mobile-bottom' ? 'w-full' : '',
      )}
      style={{
        background: 'var(--surface-dock)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--specular-top), 0 8px 24px -10px rgba(0, 0, 0, 0.25)',
        backdropFilter: 'blur(24px) saturate(180%)',
      }}
    >
      {WORKSPACE_MODES.map((mode) => {
        const theme = resolveModeTheme(mode, customization, isLightSurface);
        const Icon = MODE_ICON_MAP[mode];
        const active = activeMode === mode;
        const hovered = hoveredMode === mode;
        const count = counts[mode] ?? 0;
        const running = mode === 'handoff' && hasRunningHandoff;

        return (
          <button
            key={mode}
            id={`mode-tab-${mode}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              playClickTick();
              onSelectMode(mode);
            }}
            onMouseEnter={() => setHoveredMode(mode)}
            onMouseLeave={() => setHoveredMode((cur) => (cur === mode ? null : cur))}
            className={cn(
              'relative flex cursor-pointer flex-col items-center justify-center gap-1 py-1.5 px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
              active
                ? isLightSurface
                  ? 'text-[var(--text-primary)]'
                  : ''
                : 'text-slate-400 hover:text-slate-100',
            )}
            style={active && !isLightSurface ? { color: 'var(--tab-active-text, #f8fafc)' } : undefined}
            title={`${theme.label} — ${theme.description}`}
          >
            {active && (
              <motion.span
                layoutId={
                  reducedMotion
                    ? undefined
                    : variant === 'top'
                      ? 'mode-bar-active-top'
                      : 'mode-bar-active-mobile'
                }
                initial={reducedMotion ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                transition={reducedMotion ? { duration: 0.12 } : SPRING_TAB}
                className="absolute inset-0"
                style={{
                  ...shapeStyle,
                  background: isLightSurface
                    ? `linear-gradient(160deg, ${theme.accentHex}2e, var(--surface-card-hover) 88%)`
                    : 'var(--tab-active-bg, rgba(255,255,255,0.14))',
                  border: isLightSurface
                    ? `1px solid ${theme.accentHex}70`
                    : '1px solid var(--tab-active-border, rgba(255,255,255,0.26))',
                  boxShadow: isLightSurface
                    ? `var(--specular-top), 0 4px 16px -4px ${theme.glowRgba}`
                    : 'var(--tab-active-shadow, var(--specular-top))',
                }}
              />
            )}

            <span className="relative z-10 flex items-center justify-center">
              <Icon
                active={active}
                hovered={hovered}
                running={running}
                color={
                  isLightSurface
                    ? active || hovered || running
                      ? theme.accentHex
                      : 'currentColor'
                    : active
                      ? surfaceTheme === 'obsidian'
                        ? '#0b0d12'
                        : '#f8fafc'
                      : hovered || running
                        ? theme.accentHex
                        : 'currentColor'
                }
                size={16}
              />
              {count > 0 && (
                <span
                  data-testid={`mode-badge-${mode}`}
                  className="font-mono-axiom absolute -top-1.5 -right-3 flex min-w-[15px] items-center justify-center rounded-full px-1 text-[8.5px] font-bold leading-3.5 shadow-sm"
                  style={
                    isLightSurface
                      ? {
                          backgroundColor: active ? theme.accentHex : '#0f766e',
                          color: '#ffffff',
                          boxShadow: '0 1px 4px rgba(0, 0, 0, 0.22)',
                        }
                      : {
                          backgroundColor: active ? '#10b981' : '#059669',
                          color: '#ffffff',
                          border: '1px solid rgba(255, 255, 255, 0.28)',
                          boxShadow: '0 0 8px rgba(16, 185, 129, 0.55)',
                        }
                  }
                >
                  {count > 99 ? '99' : count}
                </span>
              )}
            </span>

            <span className="relative z-10 text-[10px] font-semibold leading-none tracking-tight">
              {theme.shortLabel}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
