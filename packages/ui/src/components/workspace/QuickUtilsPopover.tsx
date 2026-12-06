// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, RefreshCw, X } from 'lucide-react';
import { OVERLAY_ENTER } from '../../lib/theme';
import { playClickTick, playSuccessChime } from '../../lib/sound';

const WORDS = [
  'amber', 'aurora', 'beacon', 'cedar', 'cipher', 'cobalt', 'comet', 'coral',
  'delta', 'ember', 'falcon', 'fjord', 'glacier', 'harbor', 'horizon', 'ivory',
  'jasper', 'kepler', 'lantern', 'lumen', 'meadow', 'nebula', 'obsidian', 'orbit',
  'prism', 'quartz', 'river', 'saffron', 'solstice', 'summit', 'timber', 'zephyr',
] as const;

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! % max;
}

function generatePassphrase(): string {
  const picked: string[] = [];
  for (let i = 0; i < 4; i++) {
    picked.push(WORDS[randomIndex(WORDS.length)]!);
  }
  const num = 10 + randomIndex(90);
  return `${picked.join('-')}-${num}`;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = randomIndex(16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface QuickUtilsPopoverProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  accentHex: string;
  onClose: () => void;
}

export function QuickUtilsPopover({
  open,
  anchorRef,
  accentHex,
  onClose,
}: QuickUtilsPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [passphrase, setPassphrase] = useState(() => generatePassphrase());
  const [uuid, setUuid] = useState(() => generateUuid());
  const [copiedKey, setCopiedKey] = useState<'pass' | 'uuid' | null>(null);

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

  const copyValue = (key: 'pass' | 'uuid', val: string) => {
    void navigator.clipboard?.writeText(val).catch(() => {});
    playSuccessChime();
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const rect = anchorRef.current?.getBoundingClientRect();
  const top = rect ? Math.min(window.innerHeight - 250, Math.max(12, rect.top - 50)) : 200;
  const left = rect ? Math.min(window.innerWidth - 275, rect.right + 10) : 56;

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
          className="fixed z-[120] w-68 rounded-2xl p-3.5 shadow-2xl backdrop-blur-2xl"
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
              Quick Crypto Utilities
            </span>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onClose();
              }}
              aria-label="Close Quick Crypto Utilities"
              className="cursor-pointer rounded-lg p-1 opacity-70 transition hover:opacity-100"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={13} />
            </button>
          </div>

          <div className="mt-2.5 space-y-2.5">
            <div>
              <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                <span>E2EE Passphrase</span>
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setPassphrase(generatePassphrase());
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 hover:opacity-100"
                  style={{ color: accentHex }}
                >
                  <RefreshCw size={10} />
                  <span>New</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => copyValue('pass', passphrase)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:opacity-95"
                style={{
                  background: 'var(--surface-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <span className="font-mono-axiom truncate text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {passphrase}
                </span>
                {copiedKey === 'pass' ? (
                  <Check size={12} className="shrink-0 text-emerald-400" />
                ) : (
                  <Copy size={12} className="shrink-0 opacity-60" style={{ color: 'var(--text-secondary)' }} />
                )}
              </button>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                <span>UUID v4</span>
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setUuid(generateUuid());
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 hover:opacity-100"
                  style={{ color: accentHex }}
                >
                  <RefreshCw size={10} />
                  <span>New</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => copyValue('uuid', uuid)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition hover:opacity-95"
                style={{
                  background: 'var(--surface-input)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <span className="font-mono-axiom truncate text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  {uuid}
                </span>
                {copiedKey === 'uuid' ? (
                  <Check size={12} className="shrink-0 text-emerald-400" />
                ) : (
                  <Copy size={12} className="shrink-0 opacity-60" style={{ color: 'var(--text-secondary)' }} />
                )}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
