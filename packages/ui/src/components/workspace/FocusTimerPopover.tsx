// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { OVERLAY_ENTER } from '../../lib/theme';
import { playClickTick, playSuccessChime } from '../../lib/sound';

const PRESETS = [
  { label: '5m', seconds: 5 * 60 },
  { label: '15m', seconds: 15 * 60 },
  { label: '25m', seconds: 25 * 60 },
  { label: '45m', seconds: 45 * 60 },
] as const;

export interface FocusTimerPopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  accentHex: string;
  totalSec: number;
  remainingSec: number;
  running: boolean;
  onSelectPreset: (seconds: number) => void;
  onToggleRunning: () => void;
  onReset: () => void;
  onClose: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FocusTimerPopover({
  open,
  anchorRef,
  accentHex,
  totalSec,
  remainingSec,
  running,
  onSelectPreset,
  onToggleRunning,
  onReset,
  onClose,
}: FocusTimerPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        (!anchorRef.current || !anchorRef.current.contains(target))
      ) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open, anchorRef, onClose]);

  const rect = anchorRef.current?.getBoundingClientRect();
  const top = rect ? Math.min(window.innerHeight - 250, Math.max(12, rect.top - 40)) : 180;
  const left = rect ? Math.min(window.innerWidth - 260, rect.right + 10) : 56;
  const progress = totalSec > 0 ? 1 - remainingSec / totalSec : 0;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          initial={{ opacity: 0, x: -8, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -6, scale: 0.96 }}
          transition={OVERLAY_ENTER}
          className="fixed z-[120] w-60 rounded-2xl p-3.5 shadow-2xl backdrop-blur-2xl"
          style={{
            top,
            left,
            background: 'var(--surface-popover)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--panel-shadow)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
              Focus Timer
            </span>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onClose();
              }}
              aria-label="Close Focus Timer"
              className="cursor-pointer rounded-lg p-1 opacity-70 transition hover:opacity-100"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={13} />
            </button>
          </div>

          {/* Crisp Apple-style circular clock display */}
          <div className="my-3 flex flex-col items-center">
            <div className="relative flex h-24 w-24 items-center justify-center">
              <svg width="96" height="96" viewBox="0 0 96 96" className="-rotate-90">
                <circle
                  cx="48"
                  cy="48"
                  r="41"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="5"
                />
                <circle
                  cx="48"
                  cy="48"
                  r="41"
                  fill="none"
                  stroke={accentHex}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 41}
                  strokeDashoffset={2 * Math.PI * 41 * (1 - progress)}
                  style={{ transition: 'stroke-dashoffset 350ms ease' }}
                />
              </svg>
              <span
                className="font-mono-axiom absolute text-xl font-bold tabular-nums"
                style={{ color: 'var(--text-primary)' }}
              >
                {formatClock(remainingSec)}
              </span>
            </div>
          </div>

          {/* Preset pills */}
          <div className="grid grid-cols-4 gap-1">
            {PRESETS.map((p) => {
              const selected = totalSec === p.seconds;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onSelectPreset(p.seconds);
                  }}
                  className="cursor-pointer rounded-xl py-1 text-[11px] font-semibold transition"
                  style={{
                    background: selected ? `${accentHex}26` : 'var(--surface-input)',
                    border: `1px solid ${selected ? `${accentHex}70` : 'var(--border-subtle)'}`,
                    color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* Controls */}
          <div className="mt-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (!running && remainingSec === 0) {
                  playSuccessChime();
                } else {
                  playClickTick();
                }
                onToggleRunning();
              }}
              className="btn-2030-primary inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold text-slate-950"
              style={{ background: `linear-gradient(135deg, ${accentHex}, #38bdf8)` }}
            >
              {running ? <Pause size={13} /> : <Play size={13} />}
              <span>{running ? 'Pause' : 'Start Focus'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onReset();
              }}
              aria-label="Reset focus timer"
              title="Reset"
              className="btn-2030-glass flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
