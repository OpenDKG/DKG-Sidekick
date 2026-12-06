// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';
import { Bot, ShieldCheck, StickyNote, UserCheck, X } from 'lucide-react';
import { SidekickOrb2030 } from '../edge-pill/SidekickOrb2030';

const DISMISSED_KEY = 'dkg-sidekick-quickstart-dismissed-v1';

export interface QuickStartBannerProps {
  accentHex: string;
  hasHandle: boolean;
  relayLabel?: string;
  onWriteNote: () => void;
  onConnectAi: () => void;
  onClaimHandle: () => void;
}

/**
 * 2030 Spatial Glass welcome card for general users.
 * Explains zero-setup E2EE sync & Safety Shield in plain human language,
 * with tactile luminous quick-start actions.
 */
export function QuickStartBanner({
  accentHex,
  hasHandle,
  relayLabel = 'Protected · E2EE Synced',
  onWriteNote,
  onConnectAi,
  onClaimHandle,
}: QuickStartBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  };

  return (
    <section
      aria-label="Quick start"
      data-testid="quickstart-banner"
      className="card-2030 sidekick-sheen relative mb-3 overflow-hidden rounded-[24px] p-3.5"
      style={{
        borderColor: `${accentHex}44`,
      }}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2.5">
          <SidekickOrb2030
            size={38}
            accentHex={accentHex}
            secondaryHex="#38bdf8"
            className="mt-0.5 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold tracking-tight text-white whitespace-nowrap">
              <span>DKG Sidekick</span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-200">
                <ShieldCheck size={10} />
                <span>{relayLabel}</span>
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-slate-300/90">
              Notes, encrypted chats &amp; AI assistants — ready instantly via OpenDKG Relay with zero local setup.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss welcome guide"
          className="cursor-pointer rounded-xl p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onWriteNote}
          className="btn-2030-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-950"
          style={{
            background: `linear-gradient(135deg, ${accentHex}, #38bdf8)`,
          }}
        >
          <StickyNote size={12} />
          <span>Write a note</span>
        </button>
        <button
          type="button"
          onClick={onConnectAi}
          className="btn-2030-glass inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-white"
        >
          <Bot size={12} style={{ color: accentHex }} />
          <span>Connect AI tool</span>
        </button>
        {!hasHandle && (
          <button
            type="button"
            onClick={onClaimHandle}
            className="btn-2030-glass inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-white"
          >
            <UserCheck size={12} style={{ color: accentHex }} />
            <span>Claim @handle</span>
          </button>
        )}
      </div>
    </section>
  );
}
