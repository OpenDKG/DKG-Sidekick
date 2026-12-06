// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, X } from 'lucide-react';
import { OVERLAY_ENTER } from '../../lib/theme';
import { playClickTick, playSuccessChime } from '../../lib/sound';

const WORLD_CITIES = [
  { label: 'UTC', zone: 'UTC' },
  { label: 'New York', zone: 'America/New_York' },
  { label: 'London', zone: 'Europe/London' },
  { label: 'Berlin', zone: 'Europe/Berlin' },
  { label: 'Tokyo', zone: 'Asia/Tokyo' },
  { label: 'San Francisco', zone: 'America/Los_Angeles' },
] as const;

export interface WorldClockPopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  accentHex: string;
  onClose: () => void;
}

function formatInZone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    return '--:--';
  }
}

export function WorldClockPopover({
  open,
  anchorRef,
  accentHex,
  onClose,
}: WorldClockPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [copiedIso, setCopiedIso] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(id);
  }, [open]);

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
  const top = rect ? Math.min(window.innerHeight - 280, Math.max(12, rect.top - 60)) : 180;
  const left = rect ? Math.min(window.innerWidth - 260, rect.right + 10) : 56;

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
              World Clock
            </span>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onClose();
              }}
              aria-label="Close World Clock"
              className="cursor-pointer rounded-lg p-1 opacity-70 transition hover:opacity-100"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={13} />
            </button>
          </div>

          <div className="mt-2.5 space-y-1.5">
            {WORLD_CITIES.map((c) => (
              <div
                key={c.label}
                className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs"
                style={{ background: 'var(--surface-input)' }}
              >
                <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {c.label}
                </span>
                <span
                  className="font-mono-axiom font-bold tabular-nums"
                  style={{ color: c.label === 'UTC' ? accentHex : 'var(--text-primary)' }}
                >
                  {formatInZone(now, c.zone)}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const iso = new Date().toISOString();
              void navigator.clipboard?.writeText(iso).catch(() => {});
              playSuccessChime();
              setCopiedIso(true);
              window.setTimeout(() => setCopiedIso(false), 1600);
            }}
            className="btn-2030-glass mt-2.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            {copiedIso ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            <span>{copiedIso ? 'Copied UTC Timestamp!' : 'Copy UTC ISO Timestamp'}</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
